// Sending one file (or a long paste) to a project's references, shared by the home page and the references panel.
import type { ReferenceDoc } from "../../shared/types";
import { api, ApiError } from "./api";
import { toBase64 } from "./format";

/** A file waiting to be imported: a real file, or text pasted into the idea box. */
export interface PendingFile {
  name: string;
  size: number;
  file?: File;
  text?: string;
}

export const pendingFromFile = (file: File): PendingFile => ({ name: file.name, size: file.size, file });
export const pendingFromText = (name: string, text: string): PendingFile => ({
  name,
  size: new TextEncoder().encode(text).length,
  text,
});

/** What to do when the name is taken: replace the old one, keep both, or (null) cancel this file. */
export type ConflictChoice = "replace" | "keep" | null;

/**
 * Sends one file. When its name is taken, `onConflict` decides (the panel asks the user; the home page keeps both),
 * and the file is sent again with that choice. Resolves to null when the user cancelled.
 */
export async function uploadReference(
  projectId: string,
  item: PendingFile,
  onConflict: (existing: ReferenceDoc) => Promise<ConflictChoice>,
): Promise<ReferenceDoc | null> {
  const data = await toBase64(item.file ?? new Blob([item.text ?? ""], { type: "text/plain" }));
  try {
    return await api.addReference(projectId, { name: item.name, data });
  } catch (err) {
    if (!(err instanceof ApiError) || err.data?.code !== "name-taken") throw err;
    const choice = await onConflict(err.data.existing as ReferenceDoc);
    if (!choice) return null;
    return api.addReference(projectId, { name: item.name, data, conflict: choice });
  }
}
