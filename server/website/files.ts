// The only way BWA's file tools touch a project's website folder.
import fs from "node:fs";
import path from "node:path";
import type { WebsiteFile } from "../../shared/types.ts";
import { writeFileAtomic } from "../store.ts";
import { HttpError } from "../util.ts";

export type SiteFile = WebsiteFile;
export type FileKind = WebsiteFile["kind"];

/** The only files BWA manages. Anything else in the folder is the user's own and BWA leaves it alone. */
const KINDS: Record<string, FileKind> = {
  ".html": "text",
  ".css": "text",
  ".js": "text",
  ".json": "text",
  ".svg": "text",
  ".txt": "text",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".gif": "image",
  ".ico": "image",
  ".woff2": "font",
};

export const MAX_TEXT_BYTES = 1024 * 1024;
export const MAX_ASSET_BYTES = 5 * 1024 * 1024;

export function kindOf(rel: string): FileKind | null {
  return KINDS[path.extname(rel).toLowerCase()] ?? null;
}

const limitFor = (kind: FileKind) => (kind === "text" ? MAX_TEXT_BYTES : MAX_ASSET_BYTES);
const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB`;

function requireKind(rel: string): FileKind {
  const kind = kindOf(rel);
  if (!kind) {
    throw new HttpError(415, `Jenis berkas "${rel}" tidak diizinkan. Yang boleh: ${Object.keys(KINDS).join(" ")}.`);
  }
  return kind;
}

/** Names Windows treats as devices in every folder, whatever the extension ("nul.css" writes nowhere). */
export const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;
/** Characters Windows forbids in names, plus ":" which would open an NTFS alternate data stream. */
const FORBIDDEN_CHAR = /[<>:"|?*\u0000-\u001f]/;

/**
 * Turns what the AI sent into a clean relative path ("css/gaya.css"), or refuses it.
 * Backslashes and "./" are tidied; anything that could point outside the folder or hit a Windows quirk is a 400.
 */
/**
 * BWADesain keeps its design in this folder inside a website folder (desain.json, gambar/). It is not part of the
 * website: never listed, served, exported, copied into website versions, or touched by the website_* tools.
 */
export const DESIGN_FOLDER = "desain";

export function cleanPath(raw: unknown): string {
  const rel = typeof raw === "string" ? raw.trim().replace(/\\/g, "/") : "";
  const refuse = (why: string) => {
    throw new HttpError(400, `Jalur "${String(raw)}" ditolak: ${why}. Pakai jalur di dalam folder website, misalnya index.html atau css/gaya.css.`);
  };
  if (!rel) refuse("jalurnya kosong");
  if (rel.startsWith("/")) refuse("jalur absolut tidak boleh");
  if (/^[a-z]:/i.test(rel)) refuse("huruf drive tidak boleh");
  const parts = rel.split("/").filter((part) => part !== "" && part !== ".");
  if (parts[0] && parts[0].toLowerCase() === DESIGN_FOLDER) {
    throw new HttpError(403, `Jalur "${String(raw)}" ditolak: folder ${DESIGN_FOLDER}/ milik BWADesain dan tidak bisa disentuh alat website.`);
  }
  for (const part of parts) {
    if (part === "..") refuse('".." tidak boleh');
    if (part.startsWith(".")) refuse("berkas dan folder tersembunyi tidak boleh");
    if (FORBIDDEN_CHAR.test(part)) refuse("ada huruf yang tidak boleh dipakai di nama berkas");
    if (/[. ]$/.test(part)) refuse("nama tidak boleh diakhiri titik atau spasi");
    if (DEVICE_NAME.test(part)) refuse(`"${part}" adalah nama perangkat Windows`);
  }
  if (!parts.length) refuse("jalurnya kosong");
  return parts.join("/");
}

function isInside(base: string, candidate: string): boolean {
  const rel = path.relative(base, candidate);
  return rel === "" || (rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel));
}

/**
 * The absolute path for a clean relative path, after checking where it really leads. The text of the path can be
 * harmless while a junction or symlink inside the folder points elsewhere, so the deepest part that already exists
 * is resolved with realpath and must still be inside the folder.
 */
/** The folder may have been moved or deleted in Explorer. Recreating it silently would hide that from the user. */
function requireRoot(root: string) {
  let ok = false;
  try {
    ok = fs.statSync(root).isDirectory();
  } catch {
    /* missing */
  }
  if (!ok) {
    throw new HttpError(409, `Folder website ${root} tidak ditemukan. Mungkin sudah dipindah atau dihapus.`);
  }
}

/** A regular file at that path, or a 404. Folders count as missing, so they are never read or deleted as files. */
function fileAt(file: string, rel: string): fs.Stats {
  let stats: fs.Stats | null = null;
  try {
    stats = fs.statSync(file);
  } catch {
    /* missing */
  }
  if (!stats?.isFile()) throw new HttpError(404, `Berkas "${rel}" tidak ada di folder website.`);
  return stats;
}

function target(root: string, rel: string): string {
  requireRoot(root);
  const realRoot = fs.realpathSync.native(root);
  const file = path.join(realRoot, ...rel.split("/"));
  let probe = file;
  while (probe !== realRoot) {
    try {
      fs.lstatSync(probe);
      break;
    } catch {
      probe = path.dirname(probe);
    }
  }
  let real: string;
  try {
    real = fs.realpathSync.native(probe);
  } catch {
    real = ""; // a link whose target is gone: where it would lead cannot be checked
  }
  if (!real || !isInside(realRoot, real)) {
    throw new HttpError(403, `Jalur "${rel}" mengarah ke luar folder website lewat sebuah tautan, jadi ditolak.`);
  }
  return file;
}

/** Where a relative path really lands inside the folder, after every check above. For BWA's own copying (versions). */
export function sitePath(root: string, raw: unknown): string {
  return target(root, cleanPath(raw));
}

/**
 * Every managed file, in path order. Links are not followed (withFileTypes uses lstat, so a junction is neither a
 * file nor a folder here), and hidden, unknown or oversized files are left out because the tools refuse them anyway.
 */
export function listFiles(root: string): SiteFile[] {
  requireRoot(root);
  const found: SiteFile[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      if (!prefix && entry.name.toLowerCase() === DESIGN_FOLDER) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), rel);
        continue;
      }
      const kind = entry.isFile() ? kindOf(entry.name) : null;
      if (!kind) continue;
      const size = fs.statSync(path.join(dir, entry.name)).size;
      if (size <= limitFor(kind)) found.push({ path: rel, size, kind });
    }
  };
  walk(root, "");
  return found.sort((a, b) => a.path.localeCompare(b.path));
}

/** Text comes back whole. Pictures and fonts come back as a description, since the AI only links to them. */
export function readFile(root: string, raw: unknown): SiteFile & { content?: string } {
  const rel = cleanPath(raw);
  const kind = requireKind(rel);
  const file = target(root, rel);
  const size = fileAt(file, rel).size;
  if (size > limitFor(kind)) {
    throw new HttpError(413, `"${rel}" berukuran ${megabytes(size)}, lebih dari batas ${megabytes(limitFor(kind))}.`);
  }
  if (kind !== "text") return { path: rel, size, kind };
  return { path: rel, size, kind, content: fs.readFileSync(file, "utf8") };
}

// ---------- pictures and fonts: dropped in by the user, or downloaded by BWA's photo tools ----------

/** The first bytes each format starts with. A file named .png must really be a PNG before it lands in the site. */
const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  ".png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  ".jpg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  ".jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  ".gif": (b) => b.subarray(0, 4).toString("latin1") === "GIF8",
  ".webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  ".ico": (b) => b.subarray(0, 4).equals(Buffer.from([0, 0, 1, 0])),
  ".woff2": (b) => b.subarray(0, 4).toString("latin1") === "wOF2",
};

/** What a picture really is, from its first bytes: for photos downloaded from the internet, whose name says nothing. */
export function imageTypeOf(bytes: Buffer): ".jpg" | ".png" | ".webp" | ".gif" | null {
  for (const ext of [".jpg", ".png", ".webp", ".gif"] as const) if (SIGNATURES[ext](bytes)) return ext;
  return null;
}

/** Every check writeAsset makes, without writing, so a refused picture never leaves an empty step in the history. */
export function checkAsset(root: string, raw: unknown, bytes: Buffer): SiteFile & { file: string } {
  const rel = cleanPath(raw);
  const kind = requireKind(rel);
  if (kind === "text") throw new HttpError(415, `"${rel}" adalah berkas teks, bukan gambar atau font.`);
  if (bytes.length > MAX_ASSET_BYTES) {
    throw new HttpError(413, `"${rel}" berukuran ${megabytes(bytes.length)}, lebih dari batas ${megabytes(MAX_ASSET_BYTES)}. Perkecil dulu gambarnya.`);
  }
  if (!SIGNATURES[path.extname(rel).toLowerCase()]?.(bytes)) {
    throw new HttpError(415, `Isi "${rel}" tidak cocok dengan jenisnya. Pakai gambar PNG, JPG, WebP, GIF, atau ICO yang asli.`);
  }
  return { path: rel, size: bytes.length, kind, file: target(root, rel) };
}

/** Writes a picture or font. Text files never come this way: they go through writeFile, which the AI uses. */
export function writeAsset(root: string, raw: unknown, bytes: Buffer): SiteFile {
  const { file, ...info } = checkAsset(root, raw, bytes);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Through a temporary file, so the preview watching the folder never reads half a picture.
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
  return info;
}

/**
 * A safe file name for a picture: lower case, letters, digits and hyphens, keeping its extension. Web hosts tell
 * "Foto.JPG" and "foto.jpg" apart, and spaces need escaping in HTML, so names like these avoid both. Null for a
 * type BWA does not take.
 */
export function assetName(original: string): string | null {
  const ext = path.extname(original).toLowerCase();
  if (kindOf(`x${ext}`) !== "image" && kindOf(`x${ext}`) !== "font") return null;
  const base = path
    .basename(original, path.extname(original))
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return `${base || "gambar"}${ext}`;
}

/** gambar/<name>, or gambar/<name>-2 (-3, …) when that is taken, so an upload never replaces another picture. */
export function freeAssetPath(root: string, name: string): string {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  for (let n = 1; ; n++) {
    const rel = `gambar/${n === 1 ? base : `${base}-${n}`}${ext}`;
    if (!fs.existsSync(target(root, rel))) return rel;
  }
}

/** The raw bytes of any managed file, after the same checks as readFile. For the preview server. */
export function readBytes(root: string, raw: unknown): { path: string; kind: FileKind; bytes: Buffer } {
  const rel = cleanPath(raw);
  const kind = requireKind(rel);
  const file = target(root, rel);
  const size = fileAt(file, rel).size;
  if (size > limitFor(kind)) {
    throw new HttpError(413, `"${rel}" berukuran ${megabytes(size)}, lebih dari batas ${megabytes(limitFor(kind))}.`);
  }
  return { path: rel, kind, bytes: fs.readFileSync(file) };
}

/** Every check writeFile makes, without writing. Lets a caller take a version copy only for writes that will happen. */
export function checkWrite(root: string, raw: unknown, content: string): SiteFile & { file: string } {
  const rel = cleanPath(raw);
  const kind = requireKind(rel);
  if (kind !== "text") {
    throw new HttpError(415, `"${rel}" bukan berkas teks. Gambar dan font masuk lewat alat gambar BWA, bukan ditulis sebagai teks.`);
  }
  const size = Buffer.byteLength(content, "utf8");
  if (size > MAX_TEXT_BYTES) {
    throw new HttpError(413, `"${rel}" berukuran ${megabytes(size)}, lebih dari batas ${megabytes(MAX_TEXT_BYTES)}. Pecah menjadi beberapa berkas.`);
  }
  return { path: rel, size, kind, file: target(root, rel) };
}

export function writeFile(root: string, raw: unknown, content: string): SiteFile {
  const { file, ...info } = checkWrite(root, raw, content);
  writeFileAtomic(file, content);
  return info;
}

/** Every check deleteFile makes, without deleting. Only managed files pass, so the user's own files are safe. */
export function checkDelete(root: string, raw: unknown): { path: string; file: string } {
  const rel = cleanPath(raw);
  requireKind(rel);
  const file = target(root, rel);
  fileAt(file, rel);
  return { path: rel, file };
}

/** Returns the tidied path that was deleted. */
export function deleteFile(root: string, raw: unknown): string {
  const { path: rel, file } = checkDelete(root, raw);
  fs.rmSync(file);
  return rel;
}
