// The rules behind importing PRDs, briefs and pictures on the screens: what the Idea screen does by itself, what a
// paste becomes, and which files can be sent. Pure logic, tested in scripts/ui-logic-test.mjs.
import {
  IMAGE_TYPES,
  importType,
  MAX_REFERENCE_BYTES,
  TEXT_TYPES,
  TYPE_ALIASES,
  tooLargeMessage,
  unsupportedMessage,
} from "../../shared/importFiles";
import type { ChecklistKey, Project, StartPoint } from "../../shared/types";

export const CHECKLIST_LABEL: Record<ChecklistKey, string> = {
  problem: "Masalah",
  users: "Pengguna",
  features: "Fitur",
  screens: "Layar",
  tech: "Teknologi",
  constraints: "Batasan",
};

/** The three start points as the dialog offers them, in BWA's order. */
export const START_OPTIONS: { point: StartPoint; label: string; hint: string }[] = [
  { point: "idea", label: "Mulai dari Ide", hint: "Agent 1 mengembangkan idenya menjadi pilihan, dengan dokumenmu sebagai acuan." },
  { point: "topology", label: "Mulai dari Peta fitur", hint: "Agent 1 menyusun brief dari dokumenmu. Berikutnya kamu memetakan fitur." },
  { point: "path", label: "Langsung pilih jalur", hint: "Brief dan peta fitur disusun dari dokumenmu, lalu kamu memilih cara membangunnya." },
];

/** For <input type="file" accept>: every extension the server reads, aliases included. */
export const ACCEPT_ATTRIBUTE = [...TEXT_TYPES, ...IMAGE_TYPES, ...Object.keys(TYPE_ALIASES)].join(",");

/** Why a file cannot be imported, checked before it is sent, or null when it can be. Same words as the server's. */
export function checkImportFile(file: { name: string; size: number }): string | null {
  if (!importType(file.name)) return unsupportedMessage(file.name);
  if (file.size > MAX_REFERENCE_BYTES) return tooLargeMessage(file.name, file.size);
  return null;
}

/** Pastes longer than this become an attachment: the idea box keeps 4,000 characters, a brief is often more. */
export const PASTE_AS_FILE_CHARS = 1_000;

/** A long paste as an attachment named "Teks tempelan.txt" (or "(2)", …), or null when it stays in the idea box. */
export function pasteAsAttachment(text: string, takenNames: string[]): { name: string; text: string } | null {
  if (text.trim().length <= PASTE_AS_FILE_CHARS) return null;
  let name = "Teks tempelan.txt";
  for (let n = 2; takenNames.includes(name); n++) name = `Teks tempelan (${n}).txt`;
  return { name, text };
}

/** The new project's prompt: what the user typed, or else the first file's name without its extension. */
export function projectPromptFor(typed: string, files: { name: string }[]): string {
  const text = typed.trim();
  if (text || !files.length) return text;
  return files[0].name.replace(/\.[a-z0-9]+$/i, "").trim();
}

/**
 * What the Idea screen shows or starts, from the project alone, so the flow is right after a reload too:
 * - "assess": imported documents not assessed yet, so assess them (instead of exploring the bare idea)
 * - "choose": assessed, no start point picked yet, so show the checklist dialog
 * - "brief": a brief written from the documents and no explored idea, so show it with "Petakan fitur"
 * - "explore": nothing to assess (or Ide was picked), so develop the idea as usual
 * - "ideas": the idea is explored, so show its options as usual
 */
export type IdeaStep = "assess" | "choose" | "brief" | "explore" | "ideas";

export function ideaStep(project: Pick<Project, "idea" | "brief" | "references" | "assessment">): IdeaStep {
  if (project.idea) return "ideas";
  if (project.brief) return "brief";
  const hasDocuments = project.references.some((r) => r.kind === "text");
  if (hasDocuments && !project.assessment) return "assess";
  if (project.assessment && project.assessment.chosen === null) return "choose";
  return "explore";
}
