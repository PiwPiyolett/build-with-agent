// Where a project's website lives on disk: Documents\BWA\<project name>, or the folder chosen in Settings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HttpError } from "../util.ts";
import { DEVICE_NAME } from "./files.ts";

const MAX_NAME = 60;

/**
 * Documents\BWA. The desktop app passes Electron's documents path in BWA_DOCUMENTS_DIR, because on Windows that
 * folder is often moved into OneDrive and ~/Documents is then the wrong place.
 */
export function defaultWebsiteRoot(env: Record<string, string | undefined> = process.env): string {
  return path.join(env.BWA_DOCUMENTS_DIR || path.join(os.homedir(), "Documents"), "BWA");
}

/** A readable folder name from the project name: what Windows forbids becomes a space, and the result is never hidden. */
export function folderName(projectName: string): string {
  const cleaned = String(projectName ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  // Array.from counts emoji as one letter, so cutting never splits one in half.
  const name = Array.from(cleaned).slice(0, MAX_NAME).join("").replace(/[.\s]+$/, "");
  if (!name) return "Website";
  return DEVICE_NAME.test(name) ? `${name.replace(/\./g, " ")} (website)` : name;
}

/**
 * Creates a new, empty folder for the website and returns its path. mkdir without `recursive` fails when the name
 * is taken (by a folder or a file), which claims the name in one step, so two projects never share a folder.
 */
export function createSiteFolder(root: string, projectName: string): string {
  fs.mkdirSync(root, { recursive: true });
  const base = folderName(projectName);
  for (let n = 1; n <= 999; n++) {
    const dir = path.join(root, n === 1 ? base : `${base} (${n})`);
    try {
      fs.mkdirSync(dir);
      return dir;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
  throw new HttpError(409, `Sudah ada terlalu banyak folder bernama "${base}" di ${root}.`);
}
