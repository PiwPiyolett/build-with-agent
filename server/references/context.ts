// What every agent adds to its job about the user's reference documents: the section of prompt.ts, after making
// the summaries it still lacks (one brain job per long document, the first time a job needs it).
import type { AgentKey, Project } from "../../shared/types.ts";
import { chat, LlmError, type ChatOptions } from "../llm.ts";
import { getProject } from "../store.ts";
import { PART_CHARS, referenceSection, summariesNeeded } from "./prompt.ts";
import { referenceText, saveSummary } from "./store.ts";

type RunOpts = Pick<ChatOptions, "signal" | "onProgress" | "onStatus">;

export interface AgentReferences {
  /** the section for the job's INPUT; "" when the project has no references for this agent */
  text: string;
  /** spread into the chat call, so a brain job may read the references with their tools */
  chat: Pick<ChatOptions, "references">;
}

/** As much of a long document as one summary job reads; the rest stays reachable with get_reference_doc. */
const SUMMARY_INPUT_CHARS = 5 * PART_CHARS;
const MAX_SUMMARY_CHARS = 4_000;

const SUMMARY_SYSTEM = `BWA agent: reference.summary
You summarise a reference document the user imported for their software or website project, so BWA's other agents can work from your summary instead of the whole document.
Rules:
- Write in the document's own language. Plain text, at most about 2,500 characters. No markdown fences, no preamble.
- Cover what the document says about: the problem and goal; the users; the features (as a list); the screens or pages; technology and integrations; constraints such as budget, deadline or rules; anything else that changes how the project should be built.
- Keep names, numbers and specific wishes exactly as written. Leave out what the document does not say; never invent.`;

async function summarise(project: Project, refId: string, agent: AgentKey, run: RunOpts): Promise<string | null> {
  const ref = project.references.find((r) => r.id === refId)!;
  const text = referenceText(project.id, ref);
  const rest = text.length - SUMMARY_INPUT_CHARS;
  const user = [
    `Document: ${ref.name}`,
    text.slice(0, SUMMARY_INPUT_CHARS),
    rest > 0
      ? `(The document continues for ${rest} more characters. If you can, read them with get_reference_doc ` +
        `(project_id "${project.id}", ref_id "${ref.id}", part ${SUMMARY_INPUT_CHARS / PART_CHARS + 1} onward); otherwise summarise what is here.)`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  run.onStatus?.(`Meringkas ${ref.name}…`);
  try {
    const answer = await chat({ agent, system: SUMMARY_SYSTEM, user, temperature: 0.2, ...run, references: { projectId: project.id } });
    const summary = answer.text
      .trim()
      .replace(/^```[a-z]*\n?|```$/g, "")
      .trim()
      .slice(0, MAX_SUMMARY_CHARS);
    return summary || null;
  } catch (err) {
    if (err instanceof LlmError && err.code === "aborted") throw err;
    // Not fatal: the agent gets the document's opening instead, and the next job tries the summary again.
    run.onStatus?.(`Ringkasan ${ref.name} belum bisa dibuat, memakai bagian awalnya.`);
    return null;
  }
}

/**
 * The references part of an agent's job. `images` is for the agents that design (Website, later BWADesain); the
 * others see documents only.
 */
export async function referencesFor(
  project: Project,
  agent: AgentKey,
  run: RunOpts,
  opts: { images?: boolean } = {},
): Promise<AgentReferences> {
  for (const ref of summariesNeeded(project.references)) {
    const summary = await summarise(project, ref.id, agent, run);
    if (summary) saveSummary(project.id, ref.id, summary, "agent");
  }
  const current = getProject(project.id);
  const text = referenceSection(current.references, (ref) => referenceText(project.id, ref), {
    projectId: project.id,
    images: opts.images === true,
  });
  return { text, chat: text ? { references: { projectId: project.id } } : {} };
}
