// A screen drawn in a hidden window of the desktop app: design_screenshot (so the AI can see what it made), the real
// sizes for Audit desain, and the exports (PNG, SVG positions, PDF). Only the desktop app has windows: it hands BWA a
// capture function when it starts the server (electron/main.ts). Run on its own (npm run dev, the tests) there is
// none, and every caller says so in plain words.
import type { MeasuredLayout } from "../../shared/design/svg.ts";
import { HttpError } from "../util.ts";

export interface CaptureOptions {
  /** pixels per CSS pixel in the picture: 1 (default) or 2 */
  scale?: number;
  /** a wider picture is scaled down to this width (default 1600, for the AI); null keeps it full size (export) */
  maxWidth?: number | null;
  /** also measure where every layer sits and each text's lines (SVG export) */
  layout?: boolean;
  /** also print the page as one PDF page of its own size (PDF export) */
  pdf?: boolean;
}

export interface Captured {
  /** PNG bytes */
  png: Uint8Array;
  width: number;
  height: number;
  /** every layer's laid-out size, by id (the browser's sizes for hug and fill), for Audit desain */
  boxes: Record<string, { width: number; height: number }>;
  layout?: MeasuredLayout;
  pdf?: Uint8Array;
}
/** Draws `html` (with paths relative to BWA's own address) at `size` and photographs it. */
export type CaptureFn = (html: string, size: { width: number; height: number }, opts?: CaptureOptions) => Promise<Captured>;

let captureFn: CaptureFn | null = null;

export function setCapture(fn: CaptureFn | null) {
  captureFn = fn;
}

export const canCapture = () => captureFn !== null;

export function capture(html: string, size: { width: number; height: number }, opts?: CaptureOptions): Promise<Captured> {
  if (!captureFn) {
    throw new HttpError(503, "Tangkapan layar hanya tersedia di aplikasi BWA desktop. Baca layarnya dengan design_inspect.", "Jalankan BWA lewat aplikasi desktop untuk memakai design_screenshot.");
  }
  return captureFn(html, size, opts);
}
