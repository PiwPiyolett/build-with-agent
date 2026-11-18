// Readers for reference documents (PRDs, briefs) and pictures the user imports: each kind of file becomes plain text
// the agents can read, or is recognised as a picture. Nothing here touches the disk; storage is in store.ts.
import { unzipSync } from "fflate";
import mammoth from "mammoth";
import { parse } from "parse5";
import { extractText, getDocumentProxy } from "unpdf";
import { HttpError } from "../util.ts";

export const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;

export type ReadResult = { kind: "text"; text: string } | { kind: "image"; mime: string };

const TEXT_TYPES = [".md", ".txt", ".pdf", ".docx", ".odt", ".rtf", ".html"];
const IMAGE_TYPES = [".png", ".jpg", ".webp"];
const ACCEPTED = `${TEXT_TYPES.join(" ")} (teks) atau ${IMAGE_TYPES.join(" ")} (gambar)`;
/** Other spellings of the same kinds, so a camera's .jpeg or a saved page's .htm is not refused. */
const ALIASES: Record<string, string> = { ".jpeg": ".jpg", ".htm": ".html", ".markdown": ".md" };

const startsWith = (data: Uint8Array, signature: number[], at = 0) => signature.every((b, i) => data[at + i] === b);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Each picture kind with the bytes its files start with. */
const IMAGES: Record<string, { mime: string; is: (data: Uint8Array) => boolean }> = {
  ".png": { mime: "image/png", is: (d) => startsWith(d, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  ".jpg": { mime: "image/jpeg", is: (d) => startsWith(d, [0xff, 0xd8, 0xff]) },
  ".webp": { mime: "image/webp", is: (d) => startsWith(d, ascii("RIFF")) && startsWith(d, ascii("WEBP"), 8) },
};

const mismatch = (name: string, kind: string) =>
  new HttpError(415, `Isi "${name}" bukan ${kind}, padahal namanya berakhiran itu. Mungkin berkasnya rusak atau namanya diganti.`);

/** The lower-case extension with its dot, "" when there is none. */
export function extensionOf(name: string): string {
  const match = /\.[a-z0-9]+$/i.exec(name.trim());
  return match ? match[0].toLowerCase() : "";
}

/** Text as UTF-8 without a byte-order mark, with Windows and old Mac line breaks made plain, trimmed. */
function decodeText(data: Uint8Array): string {
  return new TextDecoder("utf-8")
    .decode(data)
    .replace(/^﻿/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

interface HtmlNode {
  nodeName: string;
  tagName?: string;
  value?: string;
  childNodes?: HtmlNode[];
}

const SKIPPED = new Set(["head", "script", "style", "noscript", "template", "svg", "math", "iframe", "object"]);
const BLOCKS = new Set([
  "p", "div", "section", "article", "header", "footer", "main", "nav", "aside", "blockquote", "pre", "figure",
  "figcaption", "table", "tr", "ul", "ol", "dl", "dt", "dd", "address", "hr", "form", "fieldset", "details", "summary",
]);

/**
 * HTML as the plain text an agent reads best: headings as "#", list items as "- " or "1. ", one blank line between
 * blocks, inline tags dropped, scripts and styles left out. Also used for Word files, which mammoth turns into HTML.
 */
export function htmlToText(html: string): string {
  let out = "";
  // inItem: inside a list item, where Word, LibreOffice and many pages wrap the item's text in a <p>, which must not
  // push the text away from its "- ".
  const walk = (node: HtmlNode, list: { ordered: boolean; n: number } | null, inItem = false) => {
    if (node.nodeName === "#text") {
      out += (node.value ?? "").replace(/\s+/g, " ");
      return;
    }
    const tag = node.tagName ?? "";
    if (SKIPPED.has(tag)) return;
    if (tag === "br") {
      out += "\n";
      return;
    }
    const heading = /^h([1-6])$/.exec(tag);
    const isList = tag === "ul" || tag === "ol";
    // A block inside an item stays on the item's line; a list inside an item still starts its own lines.
    const block = heading !== null || (BLOCKS.has(tag) && (!inItem || isList));
    let inner = list;
    if (heading) out += `\n\n${"#".repeat(Number(heading[1]))} `;
    else if (tag === "li") out += list?.ordered ? `\n${++list.n}. ` : "\n- ";
    else if (isList) {
      out += "\n\n";
      inner = { ordered: tag === "ol", n: 0 };
    } else if (tag === "td" || tag === "th") out += " | ";
    else if (block) out += "\n\n";
    else if (BLOCKS.has(tag) && /\S$/.test(out)) out += " ";
    const childInItem = tag === "li" || (inItem && !isList);
    for (const child of node.childNodes ?? []) walk(child, inner, childInItem);
    if (block) out += "\n\n";
  };
  walk(parse(html) as unknown as HtmlNode, null);
  return out
    .split("\n")
    .map((line) => line.replace(/^ *\| */, "").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ZIP = [0x50, 0x4b, 0x03, 0x04];

/** Whether a zip holds an entry with this name, read from its directory only, without unpacking anything. */
function zipHas(data: Uint8Array, entry: string): boolean {
  if (!startsWith(data, ZIP)) return false;
  let found = false;
  try {
    unzipSync(data, {
      filter: (file) => {
        if (file.name === entry) found = true;
        return false;
      },
    });
  } catch {
    return false;
  }
  return found;
}

/** Word: mammoth turns the document into HTML, headings included, which reads like any other HTML page. */
async function readDocx(name: string, data: Uint8Array): Promise<string> {
  if (!zipHas(data, "word/document.xml")) throw mismatch(name, "berkas Word (.docx)");
  try {
    // Pictures inside the document are left out (the plan reads text only), so none is base64-encoded for nothing.
    const skipImages = mammoth.images.imgElement(async () => ({ src: "" }));
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(data) }, { convertImage: skipImages });
    return htmlToText(value);
  } catch {
    throw mismatch(name, "berkas Word (.docx) yang utuh");
  }
}

/** Only the entries asked for, unpacked. */
const unzipOnly = (data: Uint8Array, entries: string[]) => unzipSync(data, { filter: (file) => entries.includes(file.name) });

/** OpenDocument tags with an HTML counterpart; every other tag (spans, frames, bookmarks) only loses its markup. */
function odfTagToHtml(close: string, tag: string, attrs: string, selfClosing: string): string {
  const level = /text:outline-level="(\d)"/.exec(attrs)?.[1] ?? "1";
  const html: Record<string, string> = {
    "text:h": `h${Math.min(Number(level), 6)}`,
    "text:p": "p",
    "text:list": "ul",
    "text:list-item": "li",
    "table:table-row": "tr",
    "table:table-cell": "td",
  };
  if (tag === "text:line-break") return "<br>";
  if (tag === "text:s" || tag === "text:tab") return " ";
  const name = html[tag];
  if (!name) return "";
  return selfClosing ? `<${name}></${name}>` : `<${close}${name}>`;
}

/** OpenDocument text (LibreOffice): content.xml's body, its tags mapped to HTML, then read like HTML. */
function readOdt(name: string, data: Uint8Array): string {
  if (!zipHas(data, "content.xml")) throw mismatch(name, "berkas OpenDocument (.odt)");
  const xml = new TextDecoder("utf-8").decode(unzipOnly(data, ["content.xml"])["content.xml"]);
  const body = /<office:body>([\s\S]*)<\/office:body>/.exec(xml)?.[1] ?? "";
  const html = body
    // Deleted text kept for tracked changes, and comments, are not part of what the document says.
    .replace(/<text:tracked-changes>[\s\S]*?<\/text:tracked-changes>/g, "")
    .replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, "")
    .replace(/<(\/?)([a-z]+:[a-z-]+)([^>]*?)(\/?)>/g, (_, close, tag, attrs, self) => odfTagToHtml(close, tag, attrs, self));
  return htmlToText(html);
}

/** RTF groups that hold settings or hidden data, not the document's text. */
const RTF_SKIPPED = new Set([
  "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "headerl", "headerr", "headerf", "footer",
  "footerl", "footerr", "footerf", "themedata", "colorschememapping", "latentstyles", "datastore", "xmlnstbl",
  "listtable", "listoverridetable", "rsidtbl", "generator", "mmathPr", "pgdsctbl", "fldinst", "filetbl", "revtbl",
]);
const RTF_BREAKS: Record<string, string> = { par: "\n", line: "\n", sect: "\n", page: "\n", row: "\n", tab: " ", cell: " | " };

/** The code page RTF names with \ansicpgN, as a TextDecoder, or Windows-1252 when Node does not know it. */
function codePage(n: number): TextDecoder {
  const labels: Record<number, string> = { 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5" };
  try {
    return new TextDecoder(labels[n] ?? `windows-${n}`);
  } catch {
    return new TextDecoder("windows-1252");
  }
}

/**
 * RTF (WordPad, older Word) as text. A small reader of its own instead of a library: groups, control words and
 * symbols, \'hh bytes in the document's code page, and \uN Unicode with the fallback characters after it skipped.
 */
function readRtf(name: string, data: Uint8Array): string {
  const src = new TextDecoder("latin1").decode(data);
  if (!src.trimStart().startsWith("{\\rtf")) throw mismatch(name, "berkas RTF");
  let out = "";
  let decoder = new TextDecoder("windows-1252");
  let bytes: number[] = [];
  const flush = () => {
    if (bytes.length) out += decoder.decode(Uint8Array.from(bytes));
    bytes = [];
  };
  const stack: { skip: boolean; uc: number }[] = [];
  let state = { skip: false, uc: 1 };
  let groupStart = false;
  let fallback = 0; // characters still to skip after a \uN
  const emit = (text: string) => {
    if (fallback > 0) {
      fallback--;
      return;
    }
    if (state.skip) return;
    flush();
    out += text;
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") {
      stack.push(state);
      state = { ...state };
      groupStart = true;
      continue;
    }
    if (ch === "}") {
      flush();
      state = stack.pop() ?? state;
      groupStart = false;
      continue;
    }
    if (ch === "\r" || ch === "\n") continue;
    if (ch !== "\\") {
      groupStart = false;
      emit(ch);
      continue;
    }
    const next = src[i + 1] ?? "";
    if (next === "'") {
      const byte = parseInt(src.slice(i + 2, i + 4), 16);
      i += 3;
      groupStart = false;
      if (fallback > 0) fallback--;
      else if (!state.skip && !Number.isNaN(byte)) bytes.push(byte);
      continue;
    }
    if (!/[a-zA-Z]/.test(next)) {
      i++;
      if (next === "*" && groupStart) state.skip = true;
      else if (next === "\\" || next === "{" || next === "}") emit(next);
      else if (next === "~") emit(" ");
      else if (next === "_") emit("-");
      else if (next === "\n" || next === "\r") emit("\n");
      groupStart = false;
      continue;
    }
    const word = /^([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i + 1, i + 40));
    if (!word) continue;
    i += word[0].length;
    const [, control, param] = word;
    if (groupStart && RTF_SKIPPED.has(control)) state.skip = true;
    groupStart = false;
    if (control === "ansicpg" && param) decoder = codePage(Number(param));
    else if (control === "uc" && param) state.uc = Number(param);
    else if (control === "u" && param) {
      const code = Number(param);
      emit(String.fromCharCode(code < 0 ? code + 65536 : code));
      fallback = state.skip ? 0 : state.uc;
    } else if (control in RTF_BREAKS) emit(RTF_BREAKS[control]);
  }
  flush();
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * PDF through unpdf (a build of Mozilla's pdf.js that needs no browser): the text of each page, in order. A PDF made by
 * scanning paper has pictures and no text; BWA has no OCR, so it says so instead of importing an empty document.
 */
async function readPdf(name: string, data: Uint8Array): Promise<string> {
  if (!new TextDecoder("latin1").decode(data.subarray(0, 1024)).includes("%PDF-")) throw mismatch(name, "berkas PDF");
  let pages: string[];
  try {
    // A copy, because pdf.js may take over (detach) the buffer it is given, and the original is still to be saved.
    const pdf = await getDocumentProxy(new Uint8Array(data));
    pages = (await extractText(pdf, { mergePages: false })).text;
  } catch (err) {
    if ((err as Error)?.name === "PasswordException") {
      throw new HttpError(422, `"${name}" dikunci dengan kata sandi. Buka kuncinya dulu, atau simpan ulang tanpa kata sandi.`);
    }
    throw mismatch(name, "berkas PDF yang utuh");
  }
  const text = pages
    .map((page) => page.replace(/[ \t]+/g, " ").split("\n").map((line) => line.trim()).join("\n").trim())
    .filter(Boolean)
    .join("\n\n");
  if (!text) {
    throw new HttpError(
      422,
      `Teks di "${name}" tidak terbaca. Sepertinya PDF ini hasil pindai (berisi gambar halaman, bukan teks). ` +
        "Tempel teksnya langsung, atau simpan ulang dari aplikasi aslinya sebagai PDF berisi teks.",
    );
  }
  return text;
}

const noText = (name: string) =>
  new HttpError(422, `"${name}" tidak berisi teks yang bisa dibaca. Periksa isinya, atau tempel teksnya langsung.`);

export async function readDocument(name: string, data: Uint8Array): Promise<ReadResult> {
  const raw = extensionOf(name);
  const ext = ALIASES[raw] ?? raw;
  if (![...TEXT_TYPES, ...IMAGE_TYPES].includes(ext)) {
    throw new HttpError(415, `"${name}" bukan jenis berkas yang bisa diimpor. Yang diterima: ${ACCEPTED}.`);
  }
  if (data.length > MAX_REFERENCE_BYTES) {
    const mb = (data.length / 1024 / 1024).toFixed(1).replace(".", ",");
    throw new HttpError(413, `"${name}" berukuran ${mb} MB, lebih dari batas 20 MB per berkas.`);
  }
  const image = IMAGES[ext];
  if (image) {
    if (!image.is(data)) throw mismatch(name, `gambar ${ext.slice(1).toUpperCase()}`);
    return { kind: "image", mime: image.mime };
  }
  const readers: Record<string, () => string | Promise<string>> = {
    ".docx": () => readDocx(name, data),
    ".odt": () => readOdt(name, data),
    ".rtf": () => readRtf(name, data),
    ".pdf": () => readPdf(name, data),
    ".html": () => htmlToText(decodeText(data)),
  };
  const text = await (readers[ext] ?? (() => decodeText(data)))();
  if (!text) throw noText(name);
  return { kind: "text", text };
}
