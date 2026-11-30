// A project's website as the API sees it: making its folder, and the file operations BWA's MCP tools call.
// The routes in server/app.ts stay thin and call these.
import fs from "node:fs";
import path from "node:path";
import type { Project, WebsiteElement, WebsiteJobKind, WebsiteRevision, WebsiteState, WebsiteVersion, WebsiteView } from "../../shared/types.ts";
import { buildJob, reviseJob, type WebsiteJob } from "../agents/website.ts";
import { chat, LlmError } from "../llm.ts";
import { getSettings, websiteRoot } from "../settings.ts";
import { DATA_DIR, getProject, mutateProject, pushActivity } from "../store.ts";
import { HttpError, newId, nowIso } from "../util.ts";
import {
  assetName,
  checkAsset,
  checkDelete,
  checkWrite,
  cleanPath,
  deleteFile,
  freeAssetPath,
  listFiles,
  readFile,
  writeAsset,
  writeFile,
  type SiteFile,
} from "./files.ts";
import { createSiteFolder } from "./folder.ts";
import { editText } from "./markup.ts";
import { previewUrl } from "./preview.ts";
import { applyCredits } from "./credits.ts";
import { exportZip } from "./export.ts";
import { referencesFor } from "../references/context.ts";
import { designGuide, loadDesignData } from "./design.ts";
import { prepareFont } from "./fonts.ts";
import { downloadPhoto, searchPhotos, type Photo } from "./photos.ts";
import { listVersions, restoreVersion, snapshot, startsNewChange, undo } from "./versions.ts";

/** Writes closer together than this are one stretch of work, so one Batalkan undoes all of them. */
const QUIET_MS = Number(process.env.BWA_WEBSITE_QUIET_MS) || 2 * 60_000;

/** BWA's own copies of a website, outside the website folder so they never end up in an export. */
const dataDirOf = (id: string) => path.join(DATA_DIR, "websites", id);

const displayName = (p: Project) => p.brief?.name || p.idea?.title || p.name;

function requireWebsite(project: Project): WebsiteState {
  if (!project.website) {
    throw new HttpError(
      409,
      "Proyek ini belum punya website.",
      "Minta pengguna membuka tahap Website di BWA supaya foldernya dibuat dulu.",
    );
  }
  return project.website;
}

// ---------- AI jobs in progress ----------

interface ActiveJob {
  kind: WebsiteJobKind;
  since: string;
  /** a line for the job's progress window, e.g. "Menulis index.html (3,2 KB)" */
  report: (message: string) => void;
}

/** In memory only: a restart forgets a job, so a website is never left locked by one that died with the app. */
const activeJobs = new Map<string, ActiveJob>();

/** A whole website takes much longer than one planning answer. Counted from when the assistant picks the job up. */
const WEBSITE_JOB_SEC = 15 * 60;

/** While the AI works on the site, the user's own changes wait, so they never end up in the AI's version. */
function requireIdle(id: string) {
  if (activeJobs.has(id)) {
    throw new HttpError(409, "Asisten AI sedang mengerjakan website ini.", "Tunggu sampai pekerjaannya selesai, lalu coba lagi.");
  }
}

export function websiteView(id: string): WebsiteView {
  const website = getProject(id).website;
  const active = activeJobs.get(id);
  const job = active ? { kind: active.kind, since: active.since } : null;
  if (!website) return { website: null, files: [], folderMissing: false, previewUrl: null, job };
  if (!fs.existsSync(website.folder)) return { website, files: [], folderMissing: true, previewUrl: null, job };
  return { website, files: listFiles(website.folder), folderMissing: false, previewUrl: previewUrl(id), job };
}

/**
 * Opens the Website path: makes the project's folder the first time, and moves the project to the Website stage,
 * as writing a PRD moves it to the PRD stage. Calling it again keeps the folder it already has.
 */
export function createWebsite(id: string, source: string): WebsiteView {
  const project = getProject(id);
  const folder = project.website ? null : createSiteFolder(websiteRoot(), displayName(project));
  mutateProject(id, source, (p) => {
    if (folder) {
      p.website = { folder, createdAt: nowIso(), versions: [], lastChangeAt: null, lastChangeBy: null, lastJob: null, revisions: [], credits: [] };
    }
    p.stage = "website";
  });
  return websiteView(id);
}

/** The website folder, for Buka folder. A 409 when there is none or it was moved, instead of opening something else. */
export function websiteFolder(id: string): string {
  const { folder } = requireWebsite(getProject(id));
  if (!fs.existsSync(folder)) throw new HttpError(409, `Folder website ${folder} tidak ditemukan. Mungkin sudah dipindah atau dihapus.`);
  return folder;
}

const NO_CHANGE = { at: null, by: null };

/** Copies the history from disk into the project, so the screen updates through the usual project events. */
function syncHistory(id: string, source: string, last: { at: string | null; by: string | null }) {
  mutateProject(id, source, (p) => {
    if (!p.website) return;
    p.website.versions = listVersions(dataDirOf(id));
    p.website.lastChangeAt = last.at;
    p.website.lastChangeBy = last.by;
  });
}

/**
 * Takes a copy first when this change starts a new stretch of work, then makes the change. Callers check the change
 * before calling, so a refused write never leaves an empty step in the history.
 */
function recordChange<T>(id: string, by: string, source: string, change: () => T): T {
  const website = requireWebsite(getProject(id));
  // A job took its copy when it started; everything it writes belongs to that one version.
  const inJob = activeJobs.has(id);
  if (!inJob && startsNewChange({ at: website.lastChangeAt, by: website.lastChangeBy }, by, Date.now(), QUIET_MS)) {
    snapshot(website.folder, dataDirOf(id), `Sebelum perubahan oleh ${by}`);
  }
  const result = change();
  syncHistory(id, source, { at: nowIso(), by });
  return result;
}

/** Batalkan. The next change starts a new step right away, without waiting for the quiet gap. */
export function undoWebsite(id: string, source: string): WebsiteView & { undone: WebsiteVersion } {
  requireIdle(id);
  const { folder } = requireWebsite(getProject(id));
  const undone = undo(folder, dataDirOf(id));
  syncHistory(id, source, NO_CHANGE);
  return { ...websiteView(id), undone };
}

export function restoreWebsite(id: string, n: number, source: string): WebsiteView & { saved: WebsiteVersion } {
  requireIdle(id);
  const { folder } = requireWebsite(getProject(id));
  const saved = restoreVersion(folder, dataDirOf(id), n);
  syncHistory(id, source, NO_CHANGE);
  return { ...websiteView(id), saved };
}

/** The author name for the user's own edits in the history. */
export const USER = "pengguna";

/**
 * Double-click in the preview: one text, written straight into the page's file. The picker sends the element's
 * number and the text it showed; markup.editText refuses when the file changed since, instead of editing the
 * wrong element.
 */
export function userEditText(id: string, body: Record<string, unknown>, source: string): WebsiteView {
  requireIdle(id);
  const { folder } = requireWebsite(getProject(id));
  const rel = cleanPath(body.file);
  if (path.extname(rel).toLowerCase() !== ".html") throw new HttpError(400, "Edit teks langsung hanya untuk halaman HTML.");
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0) throw new HttpError(400, "Nomor elemen tidak valid.");
  const before = typeof body.before === "string" ? body.before : "";
  const text = typeof body.text === "string" ? body.text.slice(0, 5000) : "";
  const next = editText(readFile(folder, rel).content ?? "", { index, before, text });
  checkWrite(folder, rel, next);
  recordChange(id, USER, source, () => writeFile(folder, rel, next));
  return websiteView(id);
}

// ---------- building and revising with the AI ----------

/** What runJob needs from the streaming route: the cancel signal and the progress lines. */
export interface JobRun {
  signal: AbortSignal;
  onStatus: (message: string) => void;
}

/** 9router only answers with text, so it cannot write files. Only an assistant connected over MCP can. */
function requireBrain() {
  if (getSettings().provider !== "mcp") {
    throw new LlmError(
      "Membangun website butuh asisten AI (Claude atau Codex) yang terhubung ke BWA.",
      "website_needs_mcp",
      "Buka Pengaturan, lalu pilih asisten AI sebagai otak BWA.",
    );
  }
}

/**
 * One AI job on the website: a copy first (so one Batalkan undoes the whole job), then the job itself, then how it
 * ended. A failed job leaves its files as they are; lastJob.beforeVersion lets the screen offer to undo it.
 */
async function runJob(
  id: string,
  kind: WebsiteJobKind,
  label: string,
  /** the job, or (Jadikan website) what writes BWA's own files into the folder first and then gives the job */
  job: WebsiteJob | ((folder: string) => WebsiteJob),
  run: JobRun,
  source: string,
  onDone?: (p: Project) => void,
): Promise<Project> {
  requireIdle(id);
  const { folder } = requireWebsite(getProject(id));
  const before = snapshot(folder, dataDirOf(id), label);
  activeJobs.set(id, { kind, since: nowIso(), report: run.onStatus });
  syncHistory(id, source, NO_CHANGE);
  const ended = (p: Project, result: Omit<NonNullable<WebsiteState["lastJob"]>, "kind" | "at" | "beforeVersion">) => {
    if (!p.website) return;
    p.website.lastJob = { kind, at: nowIso(), beforeVersion: before.n, ...result };
    // The next change, by anyone, starts a new step in the history.
    p.website.lastChangeAt = null;
    p.website.lastChangeBy = null;
    p.website.versions = listVersions(dataDirOf(id));
  };
  try {
    // Inside the version: BWA's own files and the AI's changes are undone together.
    const task = typeof job === "function" ? job(folder) : job;
    const answer = await chat({
      agent: "tasks",
      system: task.system,
      user: task.user,
      timeoutSec: WEBSITE_JOB_SEC,
      signal: run.signal,
      onStatus: run.onStatus,
      website: { projectId: id },
      ...(task.references ? { references: { projectId: id } } : {}),
    });
    const summary = answer.text.trim().slice(0, 600);
    const by = answer.model.replace(/^mcp:/, "");
    return mutateProject(id, source, (p) => {
      ended(p, { status: "done", summary });
      onDone?.(p);
      pushActivity(p, by, `${kind === "build" ? "membangun" : "merevisi"} website: ${summary}`);
      return p;
    });
  } catch (err) {
    mutateProject(id, source, (p) => ended(p, { status: "failed", error: (err as Error).message }));
    throw err;
  } finally {
    activeJobs.delete(id);
  }
}

/** Bangun website or Bangun ulang. Makes the folder first when the project has none (the quick path from Ide). */
export async function runBuild(id: string, opts: { wishes: string; rebuild: boolean }, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  requireIdle(id);
  createWebsite(id, source);
  const project = getProject(id);
  const files = listFiles(requireWebsite(project).folder);
  const refs = await referencesFor(project, "tasks", run, { images: true });
  const job = buildJob(getProject(id), { wishes: opts.wishes, files, rebuild: opts.rebuild, references: refs.text });
  return runJob(id, "build", opts.rebuild ? "Sebelum dibangun ulang" : "Sebelum dibangun", job, run, source);
}

/**
 * Jadikan website from a BWADesain design: makes the folder when the project has none, then one job in one version.
 * `prepare` writes the pages BWA made from the design into the folder and returns the AI's job (behaviour only).
 */
export async function runWebsiteFromDesign(id: string, prepare: (folder: string) => WebsiteJob, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  requireIdle(id);
  createWebsite(id, source);
  return runJob(id, "build", "Sebelum dibuat dari desain", prepare, run, source);
}

// ---------- the revision list ----------

/**
 * The element the screen sends with a request. It comes from a page the AI wrote, so every field is checked and cut
 * to size before it is stored or put in front of the AI.
 */
function readElement(raw: unknown): WebsiteElement | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const index = Number.isInteger(r.index) && (r.index as number) >= 0 ? (r.index as number) : null;
  const file = text(r.file, 300);
  const tag = text(r.tag, 40);
  if (!file || !tag) return null;
  return { file, index, selector: text(r.selector, 400), tag, html: text(r.html, 1500), text: text(r.text, 400) };
}

function readRequest(raw: unknown): string {
  const request = typeof raw === "string" ? raw.trim().slice(0, 2000) : "";
  if (!request) throw new HttpError(400, "Tulis dulu perubahan yang kamu mau.");
  return request;
}

/** Tambah ke daftar. Allowed while a job runs: it touches no file, and it waits for the next Kirim semua. */
export function addRevision(id: string, body: Record<string, unknown>, source: string): WebsiteView {
  const request = readRequest(body.request);
  requireWebsite(getProject(id));
  mutateProject(id, source, (p) => {
    p.website?.revisions.push({ id: newId("r", 4), request, element: readElement(body.element), createdAt: nowIso() });
  });
  return websiteView(id);
}

export function removeRevision(id: string, revisionId: string, source: string): WebsiteView {
  requireWebsite(getProject(id));
  mutateProject(id, source, (p) => {
    if (p.website) p.website.revisions = p.website.revisions.filter((r) => r.id !== revisionId);
  });
  return websiteView(id);
}

export interface RevisionPick {
  revisions: WebsiteRevision[];
  /** Kirim semua: the sent ones leave the list once the job succeeds */
  fromList: boolean;
}

/** Kirim sekarang ({ request, element }) or Kirim semua ({ queue: true }). Checked before the job's stream starts. */
export function pickRevisions(id: string, body: Record<string, unknown>): RevisionPick {
  const website = requireWebsite(getProject(id));
  if (body.queue === true) {
    if (!website.revisions.length) throw new HttpError(400, "Daftar revisi masih kosong.");
    return { revisions: [...website.revisions], fromList: true };
  }
  const request = readRequest(body.request);
  return { revisions: [{ id: newId("r", 4), request, element: readElement(body.element), createdAt: nowIso() }], fromList: false };
}

export async function runRevise(id: string, pick: RevisionPick, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const project = getProject(id);
  const files = listFiles(requireWebsite(project).folder);
  const sent = new Set(pick.revisions.map((r) => r.id));
  const refs = await referencesFor(project, "tasks", run, { images: true });
  return runJob(id, "revise", "Sebelum revisi", reviseJob(getProject(id), pick.revisions, files, refs.text), run, source, (p) => {
    // Only what this job carried leaves the list: requests added while it ran wait for the next one.
    if (pick.fromList && p.website) p.website.revisions = p.website.revisions.filter((r) => !sent.has(r.id));
  });
}

// ---------- the user's own pictures ----------

/**
 * A picture dropped on the Website screen, sent as base64 in JSON (BWA's API only takes JSON, which keeps other
 * sites from posting forms to it). It lands in gambar/ under a tidy name that never replaces another picture.
 */
export function userAddAsset(id: string, body: Record<string, unknown>, source: string): WebsiteView & { file: SiteFile } {
  requireIdle(id);
  const { folder } = requireWebsite(getProject(id));
  const name = assetName(typeof body.name === "string" ? body.name : "");
  if (!name) throw new HttpError(415, "Jenis gambar ini tidak didukung. Pakai PNG, JPG, WebP, GIF, ICO, atau font WOFF2.");
  const bytes = typeof body.data === "string" ? Buffer.from(body.data, "base64") : Buffer.alloc(0);
  if (!bytes.length) throw new HttpError(400, "Gambarnya kosong.");
  const rel = freeAssetPath(folder, name);
  checkAsset(folder, rel, bytes);
  const file = recordChange(id, USER, source, () => writeAsset(folder, rel, bytes));
  // A photo that once had this name may have been undone away: its credit must not stick to the user's picture.
  forgetCredit(id, rel, source);
  return { ...websiteView(id), file };
}

// ---------- Openverse photos and their credits ----------

/**
 * Search results by photo id, so website_use_photo needs no second request: the daily limit is shared by a school.
 * In memory, and only the newest few hundred.
 */
const photoCache = new Map<string, Photo>();

function remember(photos: Photo[]) {
  for (const photo of photos) {
    photoCache.delete(photo.id);
    photoCache.set(photo.id, photo);
  }
  while (photoCache.size > 300) photoCache.delete(photoCache.keys().next().value as string);
}

/** The text of the stylesheets a page links, so a photo used as a CSS background counts as shown on that page. */
function linkedCss(folder: string, pagePath: string, html: string): string {
  const dir = path.posix.dirname(pagePath);
  let css = "";
  for (const m of html.matchAll(/<link\b[^>]*\bhref\s*=\s*["']([^"'?#]+\.css)[^"']*["'][^>]*>/gi)) {
    const href = m[1];
    if (/^[a-z]+:|^\/\//i.test(href)) continue;
    try {
      css += readFile(folder, path.posix.normalize(href.startsWith("/") ? href.slice(1) : path.posix.join(dir, href))).content ?? "";
    } catch {
      /* a missing stylesheet credits nothing */
    }
  }
  return css;
}

/**
 * Puts every page's credit block right: run after each change the AI makes, so whatever a page now shows is credited
 * and nothing else. Only pages whose block actually changes are written.
 */
function refreshCredits(id: string) {
  const website = getProject(id).website;
  if (!website || !fs.existsSync(website.folder)) return;
  for (const file of listFiles(website.folder)) {
    if (!file.path.endsWith(".html")) continue;
    try {
      const page = readFile(website.folder, file.path).content ?? "";
      const next = applyCredits(page, website.credits, linkedCss(website.folder, file.path, page));
      if (next !== page) writeFile(website.folder, file.path, next);
    } catch {
      /* a page too large to rewrite keeps what it has */
    }
  }
}

function forgetCredit(id: string, file: string, source: string) {
  if (!getProject(id).website?.credits.some((c) => c.file === file)) return;
  mutateProject(id, source, (p) => {
    if (p.website) p.website.credits = p.website.credits.filter((c) => c.file !== file);
  });
}

export async function agentSearchPhotos(id: string, query: string, count: number): Promise<Photo[]> {
  requireWebsite(getProject(id));
  activeJobs.get(id)?.report(`Mencari foto: ${query}`);
  const photos = await searchPhotos(query, { count });
  remember(photos);
  return photos;
}

/** Downloads a photo from the last searches into gambar/, records who to credit, and credits it on the pages. */
export async function agentUsePhoto(id: string, agent: string, photoId: string, name: string): Promise<SiteFile> {
  const photo = photoCache.get(photoId);
  if (!photo) {
    throw new HttpError(404, `Foto ${photoId || "itu"} tidak ada di hasil pencarian terakhir. Cari dulu dengan website_search_photos, lalu pakai id dari hasilnya.`);
  }
  const { folder } = requireWebsite(getProject(id));
  activeJobs.get(id)?.report(`Mengunduh foto “${photo.title}”`);
  const { bytes, ext } = await downloadPhoto(photo);
  const rel = freeAssetPath(folder, assetName(`${name || photo.title}${ext}`) ?? `foto${ext}`);
  checkAsset(folder, rel, bytes);
  const file = recordChange(id, agent, `agent:${agent}`, () => writeAsset(folder, rel, bytes));
  const { title, creator, creatorUrl, license, licenseUrl, sourceUrl } = photo;
  mutateProject(id, `agent:${agent}`, (p) => {
    if (p.website) p.website.credits = [...p.website.credits.filter((c) => c.file !== rel), { file: rel, title, creator, creatorUrl, license, licenseUrl, sourceUrl }];
  });
  refreshCredits(id);
  return file;
}

const orientation = (w: number, h: number) => (!w || !h ? "" : w > h * 1.15 ? " melebar" : h > w * 1.15 ? " tegak" : " persegi");

export function photosMarkdown(query: string, photos: Photo[]): string {
  if (!photos.length) {
    return `Tidak ada foto untuk "${query}". Coba kata kunci bahasa Inggris yang lain, atau pakai gambar milik pengguna atau pengganti CSS.`;
  }
  return [
    `${photos.length} foto dari Openverse untuk "${query}":`,
    ...photos.map(
      (p) =>
        `- ${p.id} · “${p.title}” oleh ${p.creator} · ${p.license}` +
        `${p.width && p.height ? ` · ${p.width}×${p.height}${orientation(p.width, p.height)}` : ""}${p.tags.length ? ` · tag: ${p.tags.join(", ")}` : ""}`,
    ),
    "Simpan foto yang dipilih dengan website_use_photo (photo_id). BWA menulis kreditnya sendiri di footer halaman yang memakainya.",
  ].join("\n");
}

export const usedPhotoMarkdown = (file: SiteFile) =>
  `✓ Foto disimpan di ${file.path} (${sizeLabel(file.size)}). Pakai dengan <img src="${file.path}" alt="…"> ` +
  `(dari halaman di subfolder: ../${file.path}). Kreditnya ditulis BWA sendiri di footer halaman yang memakainya.`;

// ---------- design references and fonts (the website's design skill) ----------

const TOPICS = new Set(["rekomendasi", "gaya", "warna", "huruf", "halaman", "ux"]);

/** website_design_guide: references from the ui-ux-pro-max data BWA keeps. Read-only, so it never makes a version. */
export function agentDesignGuide(id: string, topic: string, query: string): string {
  requireWebsite(getProject(id));
  if (!query.trim()) throw new HttpError(400, 'Tulis kata kunci bahasa Inggris yang pendek, misalnya "coffee cafe".');
  activeJobs.get(id)?.report(`Membaca referensi desain: ${query}`);
  return designGuide(loadDesignData(), TOPICS.has(topic) ? topic : topic || "rekomendasi", query);
}

/** Fallbacks after a downloaded font, by its kind, for the moment before it loads and for old browsers. */
const FONT_FALLBACK: Record<string, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  monospace: 'ui-monospace, "Cascadia Mono", Consolas, monospace',
};
const fallbackFor = (category: string) => FONT_FALLBACK[category] ?? 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * website_use_font: the font's .woff2 files, its @font-face file and its license, written into fonts/ as one change,
 * so one Batalkan removes the whole font.
 */
export async function agentUseFont(id: string, agent: string, family: string, weights: number[], italic: boolean): Promise<string> {
  const { folder } = requireWebsite(getProject(id));
  activeJobs.get(id)?.report(`Memasang huruf ${family}`);
  const font = await prepareFont(family, weights, italic);
  const files = font.files.map((f) => ({ rel: `fonts/${f.name}`, bytes: f.bytes }));
  // Every file is checked before the first one is written, so a refused font leaves nothing half installed.
  for (const f of files) checkAsset(folder, f.rel, f.bytes);
  checkWrite(folder, `fonts/${font.cssName}`, font.css);
  checkWrite(folder, `fonts/${font.licenseName}`, font.license);
  recordChange(id, agent, `agent:${agent}`, () => {
    for (const f of files) writeAsset(folder, f.rel, f.bytes);
    writeFile(folder, `fonts/${font.cssName}`, font.css);
    writeFile(folder, `fonts/${font.licenseName}`, font.license);
  });
  const weightsText = [...new Set(font.files.map((f) => f.name.match(/-(\d{3})-/)?.[1]))].filter(Boolean).join(", ");
  return [
    `✓ Huruf ${font.info.family} terpasang (bobot ${weightsText}, lisensi ${font.info.license}, ${files.length} berkas di fonts/).`,
    `Tautkan di <head> setiap halaman: <link rel="stylesheet" href="fonts/${font.cssName}"> (dari halaman di subfolder: ../fonts/${font.cssName}).`,
    `Lalu pakai: font-family: "${font.info.family}", ${fallbackFor(font.info.category)};`,
    `Lisensinya tersimpan di fonts/${font.licenseName}; biarkan berkas itu ikut bersama website.`,
  ].join("\n");
}

/** Ekspor: the zip and its file name, which follows the website folder's name. Only once there is a front page. */
export function exportWebsite(id: string): { name: string; bytes: Uint8Array } {
  const folder = websiteFolder(id);
  if (!listFiles(folder).some((f) => f.path === "index.html")) {
    throw new HttpError(409, "Website ini belum punya index.html, jadi belum bisa diekspor. Bangun websitenya dulu.");
  }
  return { name: `${path.basename(folder)}.zip`, bytes: exportZip(folder) };
}

/** When a project is deleted: BWA's copies go. The website folder itself belongs to the user and stays. */
export function removeWebsiteData(id: string) {
  fs.rmSync(dataDirOf(id), { recursive: true, force: true });
}

// ---------- what the AI does, through website_* tools ----------
// The replies never show the folder's real location, so an assistant in brain mode is not tempted to reach for
// its own file tools instead of BWA's.

const KIND_LABEL: Record<SiteFile["kind"], string> = { text: "teks", image: "gambar", font: "font" };

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB`;
}

export function filesMarkdown(files: SiteFile[]): string {
  if (!files.length) return "Folder website masih kosong. Mulailah dengan menulis index.html.";
  return [`${files.length} berkas di folder website:`, ...files.map((f) => `- ${f.path} · ${KIND_LABEL[f.kind]} · ${sizeLabel(f.size)}`)].join("\n");
}

/** Text comes back exactly as stored, so the AI can edit it precisely. Pictures and fonts get a line on how to use them. */
export function readMarkdown(file: SiteFile & { content?: string }): string {
  if (file.content !== undefined) return file.content;
  const use = file.kind === "image" ? `<img src="${file.path}" alt="…">` : `@font-face { src: url("${file.path}"); }`;
  return `${file.path} adalah ${KIND_LABEL[file.kind]} (${sizeLabel(file.size)}). Isinya tidak dibaca sebagai teks. Pakai di halaman dengan ${use}`;
}

export function agentList(id: string): SiteFile[] {
  return listFiles(requireWebsite(getProject(id)).folder);
}

export function agentRead(id: string, rel: unknown) {
  return readFile(requireWebsite(getProject(id)).folder, rel);
}

export function agentWrite(id: string, agent: string, rel: unknown, content: string): SiteFile {
  const { folder } = requireWebsite(getProject(id));
  checkWrite(folder, rel, content);
  const file = recordChange(id, agent, `agent:${agent}`, () => writeFile(folder, rel, content));
  // A page or stylesheet may now show a photo, or stop showing one.
  refreshCredits(id);
  // During a job, each file shows in its progress window, so a long build visibly moves.
  activeJobs.get(id)?.report(`Menulis ${file.path} (${sizeLabel(file.size)})`);
  return file;
}

/** Returns the tidied path that was deleted. */
export function agentDelete(id: string, agent: string, rel: unknown): string {
  const { folder } = requireWebsite(getProject(id));
  checkDelete(folder, rel);
  const deleted = recordChange(id, agent, `agent:${agent}`, () => deleteFile(folder, rel));
  forgetCredit(id, deleted, `agent:${agent}`);
  refreshCredits(id);
  activeJobs.get(id)?.report(`Menghapus ${deleted}`);
  return deleted;
}
