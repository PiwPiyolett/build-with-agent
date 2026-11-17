// What the Website screen accepts from the preview's picker script (src/website/picker.js), and the preview sizes.
// Pure, so scripts/ui-logic-test.mjs can check it without a browser.

export interface PickedElement {
  type: "bwa:select";
  file: string;
  /** null: the page's JavaScript made it, so it is not in the file as written */
  index: number | null;
  /** pure text, so a double click edits it in place */
  editable: boolean;
  selector: string;
  tag: string;
  /** the element's HTML without BWA's markers, cut at about 1200 characters */
  html: string;
  text: string;
  rect: { x: number; y: number; width: number; height: number };
}

export type PickerMessage =
  | { type: "bwa:ready"; file: string }
  | PickedElement
  | { type: "bwa:edit-text"; file: string; index: number; before: string; text: string }
  | { type: "bwa:edit-refused"; file: string; index: number | null; reason: "has-children" | "made-by-script" };

const isString = (v: unknown): v is string => typeof v === "string";
const isIndex = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * The message, or null. A message counts only when it comes from this project's own preview address: the page
 * inside the preview runs code the AI wrote, and any other window could post look-alike messages too.
 */
export function readPickerMessage(origin: string, data: unknown, previewUrl: string | null): PickerMessage | null {
  if (!previewUrl) return null;
  let expected: string;
  try {
    expected = new URL(previewUrl).origin;
  } catch {
    return null;
  }
  if (origin !== expected || !data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (!isString(m.file)) return null;
  switch (m.type) {
    case "bwa:ready":
      return { type: "bwa:ready", file: m.file };
    case "bwa:select": {
      const rect = m.rect as Record<string, unknown> | null;
      if (!(m.index === null || isIndex(m.index)) || !isString(m.selector) || !isString(m.tag) || !isString(m.html) || !isString(m.text)) return null;
      if (!rect || typeof rect !== "object") return null;
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      return {
        type: "bwa:select",
        file: m.file,
        index: m.index,
        editable: m.editable === true,
        selector: m.selector,
        tag: m.tag,
        html: m.html,
        text: m.text,
        rect: { x: num(rect.x), y: num(rect.y), width: num(rect.width), height: num(rect.height) },
      };
    }
    case "bwa:edit-text":
      if (!isIndex(m.index) || !isString(m.before) || !isString(m.text)) return null;
      return { type: "bwa:edit-text", file: m.file, index: m.index, before: m.before, text: m.text };
    case "bwa:edit-refused":
      if (!(m.index === null || isIndex(m.index)) || (m.reason !== "has-children" && m.reason !== "made-by-script")) return null;
      return { type: "bwa:edit-refused", file: m.file, index: m.index, reason: m.reason };
    default:
      return null;
  }
}

export type PreviewSize = "phone" | "tablet" | "desktop";

/** Widths a site is checked at: a common phone, a tablet in portrait, and whatever room is left. */
export const PREVIEW_WIDTH: Record<PreviewSize, number | null> = { phone: 390, tablet: 820, desktop: null };
