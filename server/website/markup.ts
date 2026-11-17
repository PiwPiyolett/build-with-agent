// Numbers the elements of a page's source HTML, so an element clicked in the preview can be found again in the file.
// The HTML is never re-serialised: text is only inserted at the character offsets parse5 reports, so every other
// byte stays exactly as the AI wrote it.
import { parse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { HttpError } from "../util.ts";

type Element = Html.Element;

/** Elements whose text is code or never shown, so editing it as plain text would break the page or do nothing. */
const NOT_EDITABLE = new Set(["script", "style", "template", "textarea", "title", "noscript", "iframe", "xmp", "plaintext", "noembed", "noframes"]);

const isElement = (node: Html.ChildNode): node is Element => "tagName" in node;
const isText = (node: Html.ChildNode): node is Html.TextNode => node.nodeName === "#text";

/**
 * The elements written in the source, in document order. Elements the parser adds on its own (an <html> or <body>
 * the file left out) have no start tag in the source and get no number. A <template>'s content is not part of the
 * page and is skipped. This order is what data-bwa-i counts, here and in editText.
 */
function sourceElements(document: Html.Document): Element[] {
  const found: Element[] = [];
  const walk = (parent: Html.ParentNode) => {
    for (const child of parent.childNodes) {
      if (!isElement(child)) continue;
      if (child.sourceCodeLocation?.startTag) found.push(child);
      if (child.nodeName !== "template") walk(child);
    }
  };
  walk(document);
  return found;
}

/** Only text, at least one visible letter, and not code. Anything with child elements goes to the AI instead. */
function isPureText(el: Element): boolean {
  if (NOT_EDITABLE.has(el.tagName) || !el.childNodes.length) return false;
  return el.childNodes.every(isText) && el.childNodes.some((c) => isText(c) && c.value.trim() !== "");
}

function bodyEnd(document: Html.Document): number | null {
  const html = document.childNodes.find((n): n is Element => isElement(n) && n.tagName === "html");
  const body = html?.childNodes.find((n): n is Element => isElement(n) && n.tagName === "body");
  return body?.sourceCodeLocation?.endTag?.startOffset ?? null;
}

/**
 * Adds data-bwa-i="<n>" to every source element, data-bwa-e to those whose text can be edited in place, and
 * optionally `inject` (the picker script) right before </body>, or at the end when the file has no </body>.
 */
export function annotate(src: string, opts: { inject?: string } = {}): string {
  // Offsets count every character of the input, a byte order mark from Notepad included, so they splice back exactly.
  const document = parse(src, { sourceCodeLocationInfo: true });
  const inserts: { at: number; text: string }[] = [];
  sourceElements(document).forEach((el, i) => {
    const tag = el.sourceCodeLocation!.startTag!;
    // <br/>: the attribute goes before the slash.
    const at = tag.endOffset - (src[tag.endOffset - 2] === "/" ? 2 : 1);
    inserts.push({ at, text: ` data-bwa-i="${i}"${isPureText(el) ? " data-bwa-e" : ""}` });
  });
  if (opts.inject) inserts.push({ at: bodyEnd(document) ?? src.length, text: opts.inject });

  let out = src;
  for (const { at, text } of inserts.sort((a, b) => b.at - a.at)) out = out.slice(0, at) + text + out.slice(at);
  return out;
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface TextEdit {
  /** data-bwa-i of the element in the page that was shown */
  index: number;
  /** the element's text as the page showed it, to notice when the file changed since */
  before: string;
  text: string;
}

/**
 * Replaces the text of one pure-text element and leaves every other byte alone. The text runs from the first text
 * node's start to the last one's end, which works with and without a closing tag (<li>Dua</ul>).
 */
function stale(): never {
  throw new HttpError(409, "Halaman ini sudah berubah sejak dibuka, jadi teksnya tidak diubah. Tunggu pratinjau dimuat ulang, lalu coba lagi.");
}

export function editText(src: string, edit: TextEdit): string {
  const el = sourceElements(parse(src, { sourceCodeLocationInfo: true }))[edit.index];
  if (!el) stale();
  if (!isPureText(el)) {
    throw new HttpError(422, "Bagian ini berisi elemen lain atau kode, jadi tidak bisa diedit langsung. Minta perubahannya lewat revisi AI.");
  }
  const texts = el.childNodes as Html.TextNode[];
  if (squash(texts.map((t) => t.value).join("")) !== squash(edit.before)) stale();
  const start = texts[0].sourceCodeLocation!.startOffset;
  const end = texts.at(-1)!.sourceCodeLocation!.endOffset;
  return src.slice(0, start) + escapeText(edit.text) + src.slice(end);
}
