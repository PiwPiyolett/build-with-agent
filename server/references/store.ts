// A project's reference documents and pictures: the original files and the text read from them, kept in
// DATA_DIR/references/<project id>/ (outside the project's JSON, which only lists them), and removed with the project.
import fs from "node:fs";
import path from "node:path";
import type { ReferenceDoc } from "../../shared/types.ts";
import { DATA_DIR, getProject, mutateProject, pushActivity } from "../store.ts";
import { HttpError, newId, nowIso } from "../util.ts";
import { extensionOf, readDocument } from "./extract.ts";
import { PART_CHARS } from "./prompt.ts";

/** Per project, so the data folder cannot swell by accident and the agents' instructions stay sensible. */
export const MAX_REFERENCES = 20;

const folderOf = (projectId: string) => path.join(DATA_DIR, "references", projectId);
const originalPath = (projectId: string, ref: ReferenceDoc) => path.join(folderOf(projectId), `${ref.id}${extensionOf(ref.name)}`);
const textPath = (projectId: string, ref: ReferenceDoc) => path.join(folderOf(projectId), `${ref.id}.teks.txt`);

/** The file name without any folder part a browser or a script might send along, trimmed to a sane length. */
function cleanName(raw: unknown): string {
  const name = String(raw ?? "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, 120);
  if (!name) throw new HttpError(400, "Nama berkas acuan kosong.");
  return name;
}

export function listReferences(projectId: string): ReferenceDoc[] {
  return getProject(projectId).references;
}

/** The text read from a document when it was imported; "" for a picture or a file that has gone missing. */
export function referenceText(projectId: string, ref: ReferenceDoc): string {
  try {
    return fs.readFileSync(textPath(projectId, ref), "utf8");
  } catch {
    return "";
  }
}

const count = (n: number) => n.toLocaleString("id-ID");

/** get_reference_doc: one part of a document's text, PART_CHARS long, with where it sits in the whole. */
export function referencePart(projectId: string, refId: string, part: number): string {
  const ref = findReference(projectId, refId);
  if (ref.kind !== "text") {
    throw new HttpError(400, `"${ref.name}" is a picture. Look at it with get_reference_image instead.`);
  }
  const text = referenceText(projectId, ref);
  const parts = Math.max(1, Math.ceil(text.length / PART_CHARS));
  if (!Number.isInteger(part) || part < 1 || part > parts) {
    throw new HttpError(400, `"${ref.name}" has ${parts} part${parts === 1 ? "" : "s"}; ask for part 1 to ${parts}.`);
  }
  const from = (part - 1) * PART_CHARS;
  const slice = text.slice(from, from + PART_CHARS);
  return [
    `${ref.name} [${ref.id}] · part ${part} of ${parts} · characters ${count(from + 1)}–${count(from + slice.length)} of ${count(text.length)}`,
    "",
    slice,
    ...(part < parts ? ["", `(Continues in part ${part + 1}.)`] : []),
  ].join("\n");
}

/**
 * The largest picture get_reference_image hands over. Assistants refuse bigger images (Claude's limit is 5 MB once
 * base64-encoded), so a bigger one is described by its caption instead.
 */
export const MAX_TOOL_IMAGE_BYTES = Math.floor(3.5 * 1024 * 1024);

/** get_reference_image: the picture as base64 with its description, or only the description when it is too big. */
export function referenceImage(projectId: string, refId: string): { name: string; mime: string; caption: string; data: string | null; markdown: string } {
  const ref = findReference(projectId, refId);
  if (ref.kind !== "image") {
    throw new HttpError(400, `"${ref.name}" is a document, not a picture. Read it with get_reference_doc instead.`);
  }
  const description = ref.caption ? `The user's description: ${ref.caption}` : "The user has not described it.";
  const tooBig = ref.size > MAX_TOOL_IMAGE_BYTES;
  const markdown = [
    `${ref.name} [${ref.id}], a reference picture for the look of the project.`,
    description,
    ...(tooBig ? [`It is ${(ref.size / 1024 / 1024).toFixed(1)} MB, too large to show here, so go by the description.`] : []),
  ].join("\n");
  return {
    name: ref.name,
    mime: ref.mime ?? "image/png",
    caption: ref.caption,
    data: tooBig ? null : fs.readFileSync(originalPath(projectId, ref)).toString("base64"),
    markdown,
  };
}

/** A summary made for the agents, kept with its reference, unless that reference was removed meanwhile. */
export function saveSummary(projectId: string, refId: string, summary: string, source: string) {
  mutateProject(projectId, source, (project) => {
    const ref = project.references.find((r) => r.id === refId);
    if (ref) ref.summary = summary;
  });
}

/** Windows sees "PRD.docx" and "prd.docx" as one name, and so does the user. */
const sameName = (a: string, b: string) => a.toLocaleLowerCase("id") === b.toLocaleLowerCase("id");

/** "PRD.docx" -> "PRD (2).docx", or (3) and so on, whichever is not taken yet. */
function freeName(name: string, taken: ReferenceDoc[]): string {
  const ext = extensionOf(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 2; ; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!taken.some((r) => sameName(r.name, candidate))) return candidate;
  }
}

const MAX_CAPTION = 500;

function findReference(projectId: string, refId: string): ReferenceDoc {
  const ref = getProject(projectId).references.find((r) => r.id === refId);
  if (!ref) throw new HttpError(404, "Dokumen acuan itu tidak ditemukan. Mungkin sudah dihapus.");
  return ref;
}

/** A picture's short description, which stands in for the picture when the assistant cannot see images. */
export function setCaption(projectId: string, refId: string, caption: unknown, source: string): ReferenceDoc {
  const ref = findReference(projectId, refId);
  if (ref.kind !== "image") throw new HttpError(400, "Keterangan hanya untuk gambar acuan.");
  const text = String(caption ?? "").trim().slice(0, MAX_CAPTION);
  return mutateProject(projectId, source, (project) => {
    const target = project.references.find((r) => r.id === refId)!;
    target.caption = text;
    return target;
  });
}

function deleteFiles(projectId: string, ref: ReferenceDoc) {
  fs.rmSync(originalPath(projectId, ref), { force: true });
  fs.rmSync(textPath(projectId, ref), { force: true });
}

/** When the project itself is deleted: every reference file it had. */
export function removeReferenceData(projectId: string) {
  fs.rmSync(folderOf(projectId), { recursive: true, force: true });
}

export function removeReference(projectId: string, refId: string, source: string): { ok: true } {
  const ref = findReference(projectId, refId);
  mutateProject(projectId, source, (project) => {
    project.references = project.references.filter((r) => r.id !== refId);
    pushActivity(project, "pengguna", `Dokumen acuan dihapus: ${ref.name}`);
  });
  deleteFiles(projectId, ref);
  return { ok: true };
}

/**
 * An upload from the screen: { name, data, conflict? } with the file's bytes as base64, because BWA's API only takes
 * JSON. When the name is taken and no conflict choice came with it, nothing changes and the answer is a 409 naming
 * the reference that has it, so the screen can ask: replace it ("replace") or keep both ("keep").
 */
export async function addReference(projectId: string, body: Record<string, unknown>, source: string): Promise<ReferenceDoc> {
  getProject(projectId);
  let name = cleanName(body.name);
  if (typeof body.data !== "string" || !body.data) throw new HttpError(400, `Isi berkas "${name}" tidak ikut terkirim.`);
  const data = Buffer.from(body.data, "base64");
  // Read first: a file that cannot be imported is refused for that reason, before any question about its name.
  const read = await readDocument(name, data);
  const existing = getProject(projectId).references.find((r) => sameName(r.name, name));
  if (existing && body.conflict !== "replace" && body.conflict !== "keep") {
    throw new HttpError(409, `Sudah ada dokumen acuan bernama "${existing.name}".`, "Pilih ganti yang lama, atau simpan keduanya.", {
      code: "name-taken",
      existing,
    });
  }
  const replacing = existing && body.conflict === "replace" ? existing : null;
  if (!replacing && getProject(projectId).references.length >= MAX_REFERENCES) {
    throw new HttpError(
      409,
      `Proyek ini sudah punya ${MAX_REFERENCES} dokumen acuan, batas per proyek. Hapus yang tidak dipakai lagi dulu.`,
      undefined,
      { code: "limit" },
    );
  }
  if (existing && body.conflict === "keep") name = freeName(name, getProject(projectId).references);
  const ref: ReferenceDoc = {
    id: newId("r", 4),
    name,
    kind: read.kind,
    ...(read.kind === "image" ? { mime: read.mime } : {}),
    size: data.length,
    addedAt: nowIso(),
    chars: read.kind === "text" ? read.text.length : 0,
    summary: null,
    caption: "",
  };
  fs.mkdirSync(folderOf(projectId), { recursive: true });
  fs.writeFileSync(originalPath(projectId, ref), data);
  if (read.kind === "text") fs.writeFileSync(textPath(projectId, ref), read.text, "utf8");
  const saved = mutateProject(projectId, source, (project) => {
    const at = replacing ? project.references.findIndex((r) => r.id === replacing.id) : -1;
    // A replacement takes the old one's place in the list, so the order the user sees does not jump.
    if (at >= 0) project.references.splice(at, 1, ref);
    else project.references.push(ref);
    pushActivity(project, "pengguna", `${replacing ? "Dokumen acuan diganti" : "Dokumen acuan ditambahkan"}: ${name}`);
    return ref;
  });
  if (replacing) deleteFiles(projectId, replacing);
  return saved;
}
