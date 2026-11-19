// design_screenshot: a screen photographed in a hidden window, so the AI can see what it made. Only the desktop app
// has windows: it hands BWA a capture function when it starts the server (electron/main.ts). Run on its own
// (npm run dev, the tests) there is none, and the tool says so.
import { HttpError } from "../util.ts";

export interface Captured {
  /** PNG bytes */
  png: Uint8Array;
  width: number;
  height: number;
  /** every layer's laid-out size, by id (the browser's sizes for hug and fill), for Audit desain */
  boxes: Record<string, { width: number; height: number }>;
}
/** Draws `html` (with paths relative to `base`) at `size` and photographs it. */
export type CaptureFn = (html: string, size: { width: number; height: number }) => Promise<Captured>;

let captureFn: CaptureFn | null = null;

export function setCapture(fn: CaptureFn | null) {
  captureFn = fn;
}

export const canCapture = () => captureFn !== null;

export function capture(html: string, size: { width: number; height: number }): Promise<Captured> {
  if (!captureFn) {
    throw new HttpError(503, "Tangkapan layar hanya tersedia di aplikasi BWA desktop. Baca layarnya dengan design_inspect.", "Jalankan BWA lewat aplikasi desktop untuk memakai design_screenshot.");
  }
  return captureFn(html, size);
}
