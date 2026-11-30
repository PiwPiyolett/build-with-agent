// The website's history: a copy of the folder before each change, kept in BWA's data folder
// (DATA_DIR/websites/<id>), so it never ends up in an export. Batalkan steps back one copy at a time.
import fs from "node:fs";
import path from "node:path";
import type { WebsiteVersion } from "../../shared/types.ts";
import { writeFileAtomic } from "../store.ts";
import { HttpError, nowIso } from "../util.ts";
import { listFiles, sitePath } from "./files.ts";

interface VersionIndex {
  next: number;
  versions: WebsiteVersion[];
}

const indexFile = (dataDir: string) => path.join(dataDir, "versions.json");
const copyDir = (dataDir: string, n: number) => path.join(dataDir, "versions", String(n));

function readIndex(dataDir: string): VersionIndex {
  try {
    const raw = JSON.parse(fs.readFileSync(indexFile(dataDir), "utf8"));
    if (Array.isArray(raw?.versions) && Number.isInteger(raw?.next)) return raw;
  } catch {
    /* no history yet */
  }
  return { next: 1, versions: [] };
}

function writeIndex(dataDir: string, index: VersionIndex) {
  writeFileAtomic(indexFile(dataDir), JSON.stringify(index, null, 2));
}

export function listVersions(dataDir: string): WebsiteVersion[] {
  return readIndex(dataDir).versions;
}

export const MAX_VERSIONS = 20;

/**
 * Whether a change starts a new step in the history. The AI writes one file per call and people edit one text at a
 * time, so changes close together by the same author belong to one stretch of work and share one copy. A change by
 * someone else always starts a new step, so one Batalkan never mixes the AI's work with the user's.
 * at = null: nothing changed since the last copy or undo.
 */
export function startsNewChange(last: { at: string | null; by: string | null }, by: string, now: number, quietMs: number): boolean {
  return !last.at || last.by !== by || now - Date.parse(last.at) > quietMs;
}

/** Drops the oldest copies beyond MAX_VERSIONS, from the index and from disk. */
function pruned(dataDir: string, index: VersionIndex): VersionIndex {
  const extra = Math.max(0, index.versions.length - MAX_VERSIONS);
  for (const old of index.versions.slice(0, extra)) fs.rmSync(copyDir(dataDir, old.n), { recursive: true, force: true });
  return { ...index, versions: index.versions.slice(extra) };
}

/** Copies every managed file of the website into a new version and returns it. The user's other files are not copied. */
export function snapshot(siteDir: string, dataDir: string, label: string): WebsiteVersion {
  const { index, version } = takeCopy(siteDir, dataDir, label);
  writeIndex(dataDir, pruned(dataDir, index));
  return version;
}

/** The copy itself, and the index that would list it. Not saved yet, so a caller can finish its work before pruning. */
function takeCopy(siteDir: string, dataDir: string, label: string): { index: VersionIndex; version: WebsiteVersion } {
  const index = readIndex(dataDir);
  const n = index.next;
  const dest = copyDir(dataDir, n);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const files = listFiles(siteDir);
  for (const file of files) {
    const to = path.join(dest, ...file.path.split("/"));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(sitePath(siteDir, file.path), to);
  }
  const version: WebsiteVersion = { n, at: nowIso(), label, fileCount: files.length };
  return { index: { next: n + 1, versions: [...index.versions, version] }, version };
}

/**
 * Makes the website's managed files exactly those of version n: changed ones are copied back, ones added since are
 * removed. Files BWA does not manage are left alone.
 * Every destination is checked before anything is touched: a junction made since the copy was taken stops the
 * whole restore, instead of leaving the site half old and half new.
 */
function bringBack(siteDir: string, dataDir: string, n: number) {
  const source = copyDir(dataDir, n);
  const wanted = listFiles(source);
  const keep = new Set(wanted.map((f) => f.path));
  const extra = listFiles(siteDir)
    .filter((f) => !keep.has(f.path))
    .map((f) => sitePath(siteDir, f.path));
  const copies = wanted.map((f) => ({ from: path.join(source, ...f.path.split("/")), to: sitePath(siteDir, f.path) }));
  for (const file of extra) fs.rmSync(file);
  for (const { from, to } of copies) {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

/**
 * Riwayat > Pulihkan: the website becomes version n again. What it was just before is kept as a new version, so this
 * can be undone. Pruning waits until n has been copied back, or restoring the oldest copy of a full history would
 * delete it first.
 */
export function restoreVersion(siteDir: string, dataDir: string, n: number): WebsiteVersion {
  if (!readIndex(dataDir).versions.some((v) => v.n === n)) {
    throw new HttpError(404, `Versi ${n} tidak ada di riwayat. Hanya ${MAX_VERSIONS} versi terakhir yang disimpan.`);
  }
  const { index, version } = takeCopy(siteDir, dataDir, `Sebelum memulihkan versi ${n}`);
  bringBack(siteDir, dataDir, n);
  writeIndex(dataDir, pruned(dataDir, index));
  return version;
}

/** Batalkan: the website goes back to the newest copy, and that copy leaves the history (like Ctrl+Z, no redo). */
export function undo(siteDir: string, dataDir: string): WebsiteVersion {
  const index = readIndex(dataDir);
  const last = index.versions.at(-1);
  if (!last) throw new HttpError(409, "Belum ada perubahan yang bisa dibatalkan.");
  bringBack(siteDir, dataDir, last.n);
  writeIndex(dataDir, { ...index, versions: index.versions.slice(0, -1) });
  fs.rmSync(copyDir(dataDir, last.n), { recursive: true, force: true });
  return last;
}
