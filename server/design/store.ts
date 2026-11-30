// A project's BWADesain design, held by the part of BWA behind the window (on this computer), so the canvas and the
// AI change one document through the same commands and never overwrite each other. The document is saved to
// desain.json a moment after the last change (and before a version, an export, or BWA closing).
import fs from "node:fs";
import path from "node:path";
import { createDocument, createHistory, DesignError, runCommand, validateDocument, type Command, type DesignDocument, type History } from "../../shared/design/index.ts";
import { screenList, type ScreenInfo } from "../../shared/design/describe.ts";
import type { DesignKind, DesignState, DesignView, Project } from "../../shared/types.ts";
import { websiteRoot } from "../settings.ts";
import { bus, createProject, DATA_DIR, getProject, mutateProject, pushActivity, writeFileAtomic } from "../store.ts";
import { HttpError, nowIso } from "../util.ts";
import { imageTypeOf } from "../website/files.ts";
import { createSiteFolder } from "../website/folder.ts";
import { createWebsite } from "../website/site.ts";
import { packDesign, unpackDesign } from "./bundle.ts";
import { restoreDesignVersion, snapshotDesign } from "./versions.ts";

/** How long the design waits after the last change before it is written. Shorter in tests. */
const SAVE_MS = Number(process.env.BWA_DESIGN_SAVE_MS) || 1000;
const KINDS: DesignKind[] = ["website", "app", "solo"];

interface Live {
  doc: DesignDocument;
  /** the user's own commands; the AI's work is undone through versions instead */
  history: History;
  timer: ReturnType<typeof setTimeout> | null;
  folder: string;
}
const live = new Map<string, Live>();


const dataDirOf = (id: string) => path.join(DATA_DIR, "designs", id);
const displayName = (p: Project) => p.brief?.name || p.idea?.title || p.name;
const docFile = (folder: string) => path.join(folder, "desain.json");

function requireDesign(project: Project): DesignState {
  if (!project.design) throw new HttpError(404, "Proyek ini belum punya desain.");
  return project.design;
}

/** The design in memory, read from desain.json the first time (after BWA starts, say). */
function load(id: string): Live {
  const design = requireDesign(getProject(id));
  const cached = live.get(id);
  if (cached && cached.folder === design.folder) return cached;
  let doc: DesignDocument;
  try {
    doc = validateDocument(JSON.parse(fs.readFileSync(docFile(design.folder), "utf8")));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      throw new HttpError(409, `Berkas desain ${docFile(design.folder)} tidak ditemukan. Mungkin foldernya sudah dipindah atau dihapus.`);
    }
    throw new HttpError(409, `Berkas desain tidak bisa dibaca: ${(err as Error).message}`);
  }
  const entry: Live = { doc, history: createHistory(doc), timer: null, folder: design.folder };
  live.set(id, entry);
  return entry;
}

/** Writes the design now, if a save is waiting. */
export function flushDesign(id: string) {
  const entry = live.get(id);
  if (!entry?.timer) return;
  clearTimeout(entry.timer);
  entry.timer = null;
  writeFileAtomic(docFile(entry.folder), JSON.stringify(entry.doc));
}

/** Before BWA closes: every waiting save is written (synchronously, so it finishes before the process ends). */
export function flushAllDesigns() {
  for (const id of live.keys()) flushDesign(id);
}
process.on("exit", flushAllDesigns);

function changed(id: string, entry: Live, doc: DesignDocument) {
  entry.doc = doc;
  if (entry.timer) clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    entry.timer = null;
    try {
      writeFileAtomic(docFile(entry.folder), JSON.stringify(entry.doc));
    } catch (err) {
      console.error(`[desain] ${id} tidak tersimpan:`, err);
    }
  }, SAVE_MS);
}

export function designView(id: string): DesignView {
  const entry = load(id);
  const design = requireDesign(getProject(id));
  return {
    design,
    doc: entry.doc,
    canUndo: entry.history.canUndo,
    canRedo: entry.history.canRedo,
    undoLabel: entry.history.undoLabel,
    redoLabel: entry.history.redoLabel,
  };
}

/** Where a new design goes: inside the website folder, the app path's own folder, or Documents\BWA\Desain. */
function newFolder(project: Project, kind: DesignKind): string {
  if (kind === "website") {
    if (!project.website) throw new HttpError(409, "Buat websitenya dulu; desain jalur Website disimpan di dalam folder website.");
    return path.join(project.website.folder, "desain");
  }
  const root = kind === "solo" ? path.join(websiteRoot(), "Desain") : websiteRoot();
  return path.join(createSiteFolder(root, displayName(project)), "desain");
}

/**
 * A design for the project, or the one it already has. An existing valid desain.json in that folder is kept. The
 * project moves to the Desain step, so opening it again lands on the canvas.
 */
export function createDesign(id: string, kind: unknown, source: string, start?: { doc: DesignDocument; images: Record<string, Uint8Array> }): DesignView {
  let project = getProject(id);
  if (project.design) return designView(id);
  if (!KINDS.includes(kind as DesignKind)) throw new HttpError(400, "Jenis desain harus website, app, atau solo.");
  // "Desain dulu" on the Website path keeps the design inside the website folder, so that folder comes first: the
  // quick path from Ide has none yet.
  if (kind === "website" && !project.website) {
    createWebsite(id, source);
    project = getProject(id);
  }
  const folder = newFolder(project, kind as DesignKind);
  fs.mkdirSync(path.join(folder, "gambar"), { recursive: true });
  if (start) {
    for (const [name, bytes] of Object.entries(start.images)) fs.writeFileSync(path.join(folder, "gambar", name), bytes);
    writeFileAtomic(docFile(folder), JSON.stringify(start.doc));
  } else if (!fs.existsSync(docFile(folder))) {
    writeFileAtomic(docFile(folder), JSON.stringify(createDocument(displayName(project))));
  }
  mutateProject(id, source, (p) => {
    p.design = { folder, kind: kind as DesignKind, createdAt: nowIso(), versions: [] };
    p.stage = "design";
    pushActivity(p, "pengguna", "membuat desain BWADesain");
  });
  return designView(id);
}

/**
 * The design's screens for Agent 3 and the coding agent's project context; none when the project has no design, or
 * when its folder cannot be read (planning goes on without it).
 */
export function designScreens(id: string): ScreenInfo[] {
  if (!getProject(id).design) return [];
  try {
    return screenList(load(id).doc);
  } catch {
    return [];
  }
}

/** Mulai dari desain (the home page): a project that is only a design, made in one step and ready for the canvas. */
export function startDesign(body: Record<string, unknown>, source: string): Project {
  const name = (typeof body.name === "string" ? body.name.trim().slice(0, 80) : "") || "Desain baru";
  const project = createProject(name, source);
  createDesign(project.id, "solo", source);
  return getProject(project.id);
}

const asCommands = (raw: unknown): Command[] => {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, "Kirim daftar perintah: { commands: [...] }.");
  return raw as Command[];
};

/**
 * Commands from the canvas or the palette. One request is one step for Ctrl+Z (several commands, e.g. moving a
 * selection, go as one batch), and a refused request changes nothing.
 */
export function userCommands(id: string, raw: unknown): DesignView {
  const entry = load(id);
  const commands = asCommands(raw);
  try {
    entry.history.run(commands.length === 1 ? commands[0] : { name: "batch", params: { commands } });
  } catch (err) {
    if (err instanceof DesignError) throw new HttpError(422, err.message);
    throw err;
  }
  changed(id, entry, entry.history.doc);
  return designView(id);
}

export function undoDesign(id: string, redo = false): DesignView {
  const entry = load(id);
  try {
    if (redo ? entry.history.redo() : entry.history.undo()) changed(id, entry, entry.history.doc);
  } catch (err) {
    // The design changed under that step (it cannot happen through the AI, which starts the history over).
    entry.history = createHistory(entry.doc);
    throw new HttpError(409, `Langkah itu tidak bisa ${redo ? "diulang" : "dibatalkan"} lagi: ${(err as Error).message}`);
  }
  return designView(id);
}

/**
 * The AI's commands (design_run_command): applied as one, and the user's Ctrl+Z history starts over, because undoing
 * an old step of the user's could touch objects the AI has just changed. The AI's work is undone through versions.
 */
export function agentCommands(id: string, raw: unknown): DesignView {
  const entry = load(id);
  const commands = asCommands(raw);
  let doc = entry.doc;
  try {
    doc = runCommand(doc, commands.length === 1 ? commands[0] : { name: "batch", params: { commands } }).doc;
  } catch (err) {
    if (err instanceof DesignError) throw new HttpError(422, err.message);
    throw err;
  }
  entry.history = createHistory(doc);
  changed(id, entry, doc);
  announce(id);
  return designView(id);
}

/** Tells every open design screen of this project to load the design again (the AI changed it, or a version came back). */
function announce(id: string) {
  bus.emit("design", { id, updatedAt: nowIso() });
}

export function saveDesignVersion(id: string, label: unknown, source: string): DesignView {
  const entry = load(id);
  flushDesign(id);
  const text = typeof label === "string" && label.trim() ? label.trim().slice(0, 80) : "Versi tersimpan";
  const versions = snapshotDesign(entry.folder, dataDirOf(id), text);
  mutateProject(id, source, (p) => {
    if (p.design) p.design.versions = versions;
  });
  return designView(id);
}

export function restoreDesign(id: string, n: number, source: string): DesignView {
  const entry = load(id);
  flushDesign(id);
  let versions;
  try {
    versions = restoreDesignVersion(entry.folder, dataDirOf(id), n);
  } catch (err) {
    throw new HttpError(404, (err as Error).message);
  }
  live.delete(id);
  mutateProject(id, source, (p) => {
    if (!p.design) return;
    p.design.versions = versions;
    // Back to just before the AI's last job (Batalkan): the whole job is undone, the assistant's steps included, and
    // marked so, so no screen offers to undo it again.
    const job = p.design.lastJob;
    if (job && job.beforeVersion === n && !job.undone) {
      p.design.lastJob = { ...job, undone: true };
      if (job.stepsBefore) {
        p.design.system = job.stepsBefore.system;
        p.design.proposal = job.stepsBefore.proposal;
      }
    }
    pushActivity(p, "pengguna", `memulihkan desain ke versi ${n}`);
  });
  announce(id);
  return designView(id);
}

const MAX_PICTURE_BYTES = 20 * 1024 * 1024;
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

/**
 * A picture dropped or picked on the canvas, as base64 in JSON: checked by its first bytes, saved in gambar/ under a
 * safe name that does not replace an existing picture, and returned as the src an image node uses.
 */
export function addDesignImage(id: string, body: Record<string, unknown>): { src: string } {
  const entry = load(id);
  const bytes = typeof body.data === "string" ? Buffer.from(body.data, "base64") : Buffer.alloc(0);
  if (bytes.length > MAX_PICTURE_BYTES) throw new HttpError(413, "Gambarnya lebih dari 20 MB. Perkecil dulu.");
  const ext = imageTypeOf(bytes);
  if (!ext) throw new HttpError(415, "Berkas itu bukan gambar PNG, JPG, WebP, atau GIF.");
  const stem =
    String(body.name ?? "")
      .replace(/\.[a-z0-9]+$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "gambar";
  const dir = path.join(entry.folder, "gambar");
  fs.mkdirSync(dir, { recursive: true });
  let name = `${stem}${ext}`;
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${stem}-${n}${ext}`;
  fs.writeFileSync(path.join(dir, name), bytes);
  return { src: `gambar/${name}` };
}

/** A picture of the design for the canvas. Only plain names inside gambar/, so nothing else of the folder is served. */
export function readDesignImage(id: string, name: string): { bytes: Buffer; type: string } {
  const entry = load(id);
  if (!/^[\w][\w .-]*\.(png|jpe?g|webp|gif)$/i.test(name)) throw new HttpError(404, "Gambar tidak ditemukan.");
  const file = path.join(entry.folder, "gambar", name);
  if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) throw new HttpError(404, "Gambar tidak ditemukan.");
  const bytes = fs.readFileSync(file);
  const ext = imageTypeOf(bytes);
  if (!ext) throw new HttpError(404, "Gambar tidak ditemukan.");
  return { bytes, type: MIME[ext] };
}

/** The pictures in gambar/ that are real pictures, for an export. */
function pictures(folder: string): Record<string, Uint8Array> {
  const dir = path.join(folder, "gambar");
  const out: Record<string, Uint8Array> = {};
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const bytes = fs.readFileSync(path.join(dir, entry.name));
    if (imageTypeOf(bytes)) out[entry.name] = bytes;
  }
  return out;
}

export function exportDesign(id: string): { name: string; bytes: Uint8Array } {
  const entry = load(id);
  flushDesign(id);
  const name = path.basename(path.dirname(entry.folder)) || "desain";
  return { name: `${name}.bwadesain`, bytes: packDesign(entry.doc, pictures(entry.folder)) };
}

/** A .bwadesain from someone else becomes a new design-only project, after everything in it is checked. */
export function importDesign(body: Record<string, unknown>, source: string): Project {
  const data = typeof body.data === "string" ? Buffer.from(body.data, "base64") : Buffer.alloc(0);
  const bundle = unpackDesign(data);
  const name = String(body.name ?? "").replace(/\.bwadesain$/i, "").trim().slice(0, 80) || bundle.doc.name || "Desain impor";
  const project = createProject(name, source);
  createDesign(project.id, "solo", source, bundle);
  return getProject(project.id);
}

/** When the project is deleted: BWA's own copies go. The design folder is the user's and stays, as with websites. */
export function removeDesignData(id: string) {
  const entry = live.get(id);
  if (entry?.timer) clearTimeout(entry.timer);
  live.delete(id);
  fs.rmSync(dataDirOf(id), { recursive: true, force: true });
}
