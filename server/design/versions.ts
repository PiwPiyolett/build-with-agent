// Copies of a design (desain.json and gambar/) in BWA's data folder, DATA_DIR/designs/<id>/versions/<n>, so they
// never end up in the user's folder or an export. At most 20; restoring keeps what was there as a new copy first.
import fs from "node:fs";
import path from "node:path";
import type { DesignVersion } from "../../shared/types.ts";
import { writeFileAtomic } from "../store.ts";
import { nowIso } from "../util.ts";

export const MAX_DESIGN_VERSIONS = 20;

interface Index {
  next: number;
  versions: DesignVersion[];
}

const indexFile = (dataDir: string) => path.join(dataDir, "versions.json");
const copyDir = (dataDir: string, n: number) => path.join(dataDir, "versions", String(n));

function readIndex(dataDir: string): Index {
  try {
    const raw = JSON.parse(fs.readFileSync(indexFile(dataDir), "utf8"));
    if (Number.isInteger(raw?.next) && Array.isArray(raw?.versions)) return raw;
  } catch {
    /* none yet */
  }
  return { next: 1, versions: [] };
}

/** The design's own files only: desain.json and the regular files in gambar/. Links and other files are skipped. */
function copyDesign(from: string, to: string) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.join(to, "gambar"), { recursive: true });
  const doc = path.join(from, "desain.json");
  if (fs.lstatSync(doc, { throwIfNoEntry: false })?.isFile()) fs.copyFileSync(doc, path.join(to, "desain.json"));
  const pictures = path.join(from, "gambar");
  if (!fs.lstatSync(pictures, { throwIfNoEntry: false })?.isDirectory()) return;
  for (const entry of fs.readdirSync(pictures, { withFileTypes: true })) {
    if (entry.isFile() && !entry.name.startsWith(".")) fs.copyFileSync(path.join(pictures, entry.name), path.join(to, "gambar", entry.name));
  }
}

/**
 * Back into the user's own folder: desain.json is replaced and the version's pictures are copied in, but nothing is
 * deleted there. Extra pictures are harmless, and the user's folder is never emptied by BWA.
 */
function restoreInto(from: string, folder: string) {
  fs.mkdirSync(path.join(folder, "gambar"), { recursive: true });
  writeFileAtomic(path.join(folder, "desain.json"), fs.readFileSync(path.join(from, "desain.json"), "utf8"));
  for (const entry of fs.readdirSync(path.join(from, "gambar"), { withFileTypes: true })) {
    if (entry.isFile()) fs.copyFileSync(path.join(from, "gambar", entry.name), path.join(folder, "gambar", entry.name));
  }
}

export function listDesignVersions(dataDir: string): DesignVersion[] {
  return readIndex(dataDir).versions;
}

export function snapshotDesign(folder: string, dataDir: string, label: string): DesignVersion[] {
  const index = readIndex(dataDir);
  const version: DesignVersion = { n: index.next, at: nowIso(), label };
  copyDesign(folder, copyDir(dataDir, version.n));
  const versions = [...index.versions, version];
  for (const old of versions.splice(0, Math.max(0, versions.length - MAX_DESIGN_VERSIONS))) {
    fs.rmSync(copyDir(dataDir, old.n), { recursive: true, force: true });
  }
  writeFileAtomic(indexFile(dataDir), JSON.stringify({ next: version.n + 1, versions }, null, 2));
  return versions;
}

/** The design becomes version n again. What it was just before is kept as a new version first, so this can be undone. */
export function restoreDesignVersion(folder: string, dataDir: string, n: number): DesignVersion[] {
  if (!readIndex(dataDir).versions.some((v) => v.n === n)) throw new Error(`Versi ${n} tidak ada.`);
  const staged = path.join(dataDir, "restoring");
  copyDesign(copyDir(dataDir, n), staged);
  const versions = snapshotDesign(folder, dataDir, "Sebelum dipulihkan");
  restoreInto(staged, folder);
  fs.rmSync(staged, { recursive: true, force: true });
  return versions;
}
