// The "Reference documents" part of every agent's instructions: the user's imported PRDs and briefs, in full while
// they fit, and as a summary (with a pointer to get_reference_doc) when they do not.
import type { ReferenceDoc } from "../../shared/types.ts";

/** Characters of reference text sent whole in one agent job, about twelve A4 pages. */
export const FULL_TEXT_BUDGET = 30_000;
/** get_reference_doc hands out a long document in parts of this many characters. */
export const PART_CHARS = 20_000;

export interface SectionOptions {
  projectId: string;
  /** pictures too (the Website agent, later BWADesain); the other agents get documents only */
  images: boolean;
}

const documentsOf = (refs: ReferenceDoc[]) => refs.filter((r) => r.kind === "text");

/**
 * Which documents go in whole: oldest first, each one that still fits in what is left of the budget. A long document
 * does not push out the short ones after it; it is the one that gets summarised.
 */
function inFull(refs: ReferenceDoc[]): Set<string> {
  const whole = new Set<string>();
  let left = FULL_TEXT_BUDGET;
  for (const ref of documentsOf(refs)) {
    if (ref.chars <= left) {
      whole.add(ref.id);
      left -= ref.chars;
    }
  }
  return whole;
}

/** The documents that do not fit whole and have no summary yet: each needs one summary job, once. */
export function summariesNeeded(refs: ReferenceDoc[]): ReferenceDoc[] {
  const whole = inFull(refs);
  return documentsOf(refs).filter((r) => !whole.has(r.id) && !r.summary);
}

const count = (n: number) => n.toLocaleString("id-ID");

/** What stands in for a summary that could not be made: the opening of the document. */
const EXCERPT_CHARS = 3_000;

/** The pictures, for the agents that design: each with its id, the user's description and how to look at it. */
function pictureList(pictures: ReferenceDoc[], projectId: string): string {
  return [
    "Reference pictures (the user's examples of the look they want). Look at each one with get_reference_image " +
      `(project_id "${projectId}", ref_id as listed). If you cannot see pictures, go by the descriptions.`,
    ...pictures.map((p) => `- ${p.name} [${p.id}]: ${p.caption ? p.caption : "(no description yet)"}`),
  ].join("\n");
}

export function referenceSection(refs: ReferenceDoc[], textOf: (ref: ReferenceDoc) => string, opts: SectionOptions): string {
  const docs = documentsOf(refs);
  const pictures = opts.images ? refs.filter((r) => r.kind === "image") : [];
  if (!docs.length && !pictures.length) return "";
  const whole = inFull(refs);
  const parts = docs.length
    ? [
        "Reference documents (the user imported these for this project). Use their facts, wishes and details, " +
          "but where they differ from the brief or the choices the user made in BWA, the brief and those choices win.",
      ]
    : [];
  for (const ref of docs) {
    if (whole.has(ref.id)) {
      parts.push(`--- ${ref.name} [${ref.id}] · full text ---\n${textOf(ref)}`);
      continue;
    }
    const body = ref.summary ?? `(No summary yet. Its first ${count(EXCERPT_CHARS)} characters:)\n${textOf(ref).slice(0, EXCERPT_CHARS)}`;
    parts.push(
      `--- ${ref.name} [${ref.id}] · ${ref.summary ? "summary" : "opening"} of a ${count(ref.chars)}-character document ---\n` +
        `When you need its details, read the full text with get_reference_doc (project_id "${opts.projectId}", ref_id "${ref.id}").\n` +
        body,
    );
  }
  if (pictures.length) parts.push(pictureList(pictures, opts.projectId));
  return parts.join("\n\n");
}
