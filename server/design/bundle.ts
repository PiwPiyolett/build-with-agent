// The .bwadesain file: one zip to share a design. manifest.json says what it is, desain.json is the document, and
// gambar/ holds its pictures. Opening one checks everything before anything is used: a design from someone else is
// untrusted, so odd paths, foreign files, fake pictures and zip bombs are refused with a clear reason.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { validateDocument, type DesignDocument } from "../../shared/design/index.ts";
import { HttpError } from "../util.ts";
import { imageTypeOf } from "../website/files.ts";

export const MANIFEST = { format: "bwadesain", version: 1 } as const;
/** desain.json for about 20,000 objects is around 8 MB; the limits leave room without letting a zip bomb in. */
export const MAX_DOC_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
const MAX_ENTRIES = 2000;
/** A picture's name inside gambar/: no folders, no hidden names, one of the picture kinds. */
const IMAGE_NAME = /^[\w-][\w .-]*\.(png|jpe?g|webp|gif)$/i;

export interface DesignBundle {
  doc: DesignDocument;
  /** file name inside gambar/ -> bytes */
  images: Record<string, Uint8Array>;
}

export function packDesign(doc: DesignDocument, images: Record<string, Uint8Array>): Uint8Array {
  const entries: Zippable = {
    "manifest.json": strToU8(JSON.stringify(MANIFEST, null, 2)),
    "desain.json": strToU8(JSON.stringify(doc)),
  };
  // Pictures are already compressed; storing them as they are is faster and no bigger.
  for (const [name, bytes] of Object.entries(images)) entries[`gambar/${name}`] = [bytes, { level: 0 }];
  return zipSync(entries, { level: 6 });
}

const refuse = (status: 413 | 415 | 422, why: string) => new HttpError(status, `Berkas .bwadesain ditolak: ${why}`);

export function unpackDesign(bytes: Uint8Array): DesignBundle {
  // Sizes come from the zip's own directory, checked before anything is inflated, so a zip bomb never expands.
  let total = 0;
  let count = 0;
  let problem: HttpError | null = null;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        count++;
        total += file.originalSize;
        const limit = file.name === "desain.json" ? MAX_DOC_BYTES : MAX_IMAGE_BYTES;
        if (!problem && file.originalSize > limit) problem = refuse(413, `${file.name} terlalu besar (${Math.ceil(file.originalSize / 1024 / 1024)} MB).`);
        if (!problem && (total > MAX_TOTAL_BYTES || count > MAX_ENTRIES)) problem = refuse(413, "isinya terlalu besar.");
        return !problem;
      },
    });
  } catch {
    throw refuse(415, "ini bukan berkas .bwadesain (bukan zip yang utuh).");
  }
  if (problem) throw problem;

  const images: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(files)) {
    if (name === "manifest.json" || name === "desain.json" || name.endsWith("/")) continue;
    const picture = name.startsWith("gambar/") ? name.slice("gambar/".length) : null;
    if (!picture || !IMAGE_NAME.test(picture)) throw refuse(415, `isinya ada berkas yang tidak dikenal: ${name}.`);
    if (!imageTypeOf(Buffer.from(data))) throw refuse(415, `${name} bukan gambar PNG, JPG, WebP, atau GIF yang utuh.`);
    images[picture] = data;
  }

  let manifest: { format?: unknown } | null = null;
  try {
    manifest = files["manifest.json"] ? JSON.parse(strFromU8(files["manifest.json"])) : null;
  } catch {
    manifest = null;
  }
  if (manifest?.format !== MANIFEST.format) throw refuse(415, "ini bukan berkas BWADesain (manifest.json tidak ada atau formatnya lain).");
  if (!files["desain.json"]) throw refuse(422, "desain.json tidak ada di dalamnya.");
  let json: unknown;
  try {
    json = JSON.parse(strFromU8(files["desain.json"]));
  } catch {
    throw refuse(422, "desain.json rusak (bukan JSON).");
  }
  let doc: DesignDocument;
  try {
    doc = validateDocument(json);
  } catch (err) {
    throw refuse(422, (err as Error).message);
  }
  for (const node of Object.values(doc.nodes)) {
    const src = node.image?.src;
    if (src && src.startsWith("gambar/") && !images[src.slice("gambar/".length)]) {
      throw refuse(422, `gambar "${src}" dipakai "${node.name}", tapi tidak ikut di dalam berkas.`);
    }
  }
  return { doc, images };
}
