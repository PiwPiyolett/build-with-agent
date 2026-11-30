// The import assessor: how complete the user's imported PRD or brief is, as a fixed checklist, and where in BWA's
// steps the project can start (Ide, Topologi, or straight to the choice of path).
import type { Brief, ChecklistItem, ChecklistKey, ImportAssessment, Project, StartPoint } from "../../shared/types.ts";
import { chatJson, type ChatOptions } from "../llm.ts";
import { referencesFor } from "../references/context.ts";
import { asArray, isRecord, str } from "../util.ts";
import { BRIEF_JSON, normalizeBrief } from "./idea.ts";

type RunOpts = Pick<ChatOptions, "signal" | "onProgress" | "onStatus">;

export const CHECKLIST_KEYS: ChecklistKey[] = ["problem", "users", "features", "screens", "tech", "constraints"];
const START_POINTS: StartPoint[] = ["idea", "topology", "path"];

const YES = new Set(["true", "yes", "ya", "ada", "present", "lengkap", "complete"]);

/** A status as a model may write it: true, "yes", "ada", "present"… Anything else counts as missing. */
function isPresent(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  return typeof value === "string" && YES.has(value.trim().toLowerCase());
}

/** One checklist entry, from an object ({present|status, note}) or a bare status ("ada", false). */
function entry(value: unknown): { present: boolean; note: string } {
  if (!isRecord(value)) return { present: isPresent(value), note: "" };
  return { present: isPresent(value.present ?? value.status), note: str(value.note ?? value.detail, 200) };
}

export function normalizeAssessment(raw: unknown): Omit<ImportAssessment, "at" | "chosen"> {
  const r = isRecord(raw) ? raw : {};
  // Models answer with a list of {key, …} or with an object keyed by item; both are read.
  const list = asArray(r.checklist).filter(isRecord);
  const keyed = isRecord(r.checklist) ? r.checklist : {};
  const checklist: ChecklistItem[] = CHECKLIST_KEYS.map((key) => ({
    key,
    ...entry(list.find((i) => i.key === key) ?? keyed[key]),
  }));
  const proposed = START_POINTS.includes(r.start as StartPoint) ? (r.start as StartPoint) : "idea";
  const start = furthestAllowed(proposed, checklist);
  const reason = str(r.reason, 300);
  if (start === proposed) return { checklist, start, reason };
  const lacking = NEEDS[proposed].filter((key) => !checklist.find((i) => i.key === key)!.present).map((key) => LABELS[key]);
  const note = `Dimulai dari ${START_LABELS[start]} karena dokumennya belum menjelaskan ${lacking.join(", ")}.`;
  return { checklist, start, reason: [reason, note].filter(Boolean).join(" ") };
}

/** What each start point needs the documents to say: skipping a step is only safe when its output is in them. */
const NEEDS: Record<StartPoint, ChecklistKey[]> = {
  idea: [],
  topology: ["problem", "users", "features"],
  path: ["problem", "users", "features", "screens"],
};
const LABELS: Record<ChecklistKey, string> = {
  problem: "masalah",
  users: "pengguna",
  features: "fitur",
  screens: "layar",
  tech: "teknologi",
  constraints: "batasan",
};
const START_LABELS: Record<StartPoint, string> = { idea: "Ide", topology: "Peta fitur", path: "pilihan jalur" };

/** The proposal, or the furthest start before it that the checklist supports. */
function furthestAllowed(proposed: StartPoint, checklist: ChecklistItem[]): StartPoint {
  const has = (key: ChecklistKey) => checklist.find((i) => i.key === key)!.present;
  for (const point of START_POINTS.slice(0, START_POINTS.indexOf(proposed) + 1).reverse()) {
    if (NEEDS[point].every(has)) return point;
  }
  return "idea";
}

// ---------- the jobs ----------

const ASSESS_SYSTEM = `BWA agent: import.assess
You are BWA's import assessor. The user imported a PRD, brief or notes for a software or website project. Judge how complete they are, so BWA can skip the steps the documents already cover.
Checklist, one entry for each key:
- problem: the problem the project solves, and its goal
- users: who will use it
- features: the features or capabilities
- screens: the screens or pages
- tech: technology, platform or integrations
- constraints: budget, deadline, rules or other limits
present is true only when the documents say enough to build from, not for a passing mention.
Start point:
- "idea" when the problem, the users or the features are still unclear: BWA's Idea step develops them, with the documents as reference.
- "topology" when the problem, users and features are clear: BWA writes the brief from the documents, and the next step maps the features.
- "path" when the screens are clear too: BWA writes the brief and the feature map, and the user chooses how to build it.
Rules:
- Notes and reason in the documents' language (Indonesian if unclear). Each note is one short phrase.
- Output ONLY compact JSON:
{"checklist":[{"key":"problem","present":true,"note":"..."},{"key":"users",...},{"key":"features",...},{"key":"screens",...},{"key":"tech",...},{"key":"constraints",...}],"start":"idea|topology|path","reason":"one sentence"}`;

/** The checklist and the proposed start point for a project's imported documents. */
export async function assess(project: Project, run: RunOpts): Promise<Omit<ImportAssessment, "at" | "chosen">> {
  const refs = await referencesFor(project, "idea", run);
  const user = [`What the user typed when importing:\n"""\n${project.prompt}\n"""`, refs.text].join("\n\n");
  run.onStatus?.("Menilai kelengkapan dokumenmu…");
  const raw = await chatJson({ agent: "idea", system: ASSESS_SYSTEM, user, temperature: 0.2, ...run, ...refs.chat });
  return normalizeAssessment(raw);
}

const BRIEF_SYSTEM = `BWA agent: import.brief
You are Agent 1, the Idea Developer in BWA. The user imported documents (a PRD, brief or notes) that already describe their project. Turn them into BWA's project brief, which a product team and AI coding agents will build from.
Rules:
- Write every human-readable string in the same language as the documents. If unclear, use Indonesian.
- Take what the documents say, and keep their names, numbers and decisions. Where they say nothing, pick the most sensible option and keep it modest.
- Tech stack must be concrete (framework, database, hosting), consistent with the platform.
- Output ONLY compact JSON:
${BRIEF_JSON}`;

/** A brief written from the imported documents, for a project that skips BWA's Idea step. */
export async function briefFromDocuments(project: Project, run: RunOpts): Promise<Brief> {
  const refs = await referencesFor(project, "idea", run);
  const user = [`What the user typed when importing:\n"""\n${project.prompt}\n"""`, refs.text].join("\n\n");
  run.onStatus?.("Menyusun brief proyek dari dokumenmu…");
  const raw = await chatJson({ agent: "idea", system: BRIEF_SYSTEM, user, temperature: 0.3, ...run, ...refs.chat });
  return normalizeBrief(raw, project.name);
}
