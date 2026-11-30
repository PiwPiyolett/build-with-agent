// Ekspor: a screen as PNG (1× or 2×) or as SVG with real shapes and text, or every screen in one PDF. The desktop app
// draws each screen in its hidden window (capture.ts) from the same HTML as design_screenshot; the SVG is built from
// the design with the positions measured there (shared/design/svg.ts). The .bwadesain file is in store.ts.
import fs from "node:fs";
import path from "node:path";
import { screenList } from "../../shared/design/describe.ts";
import { screenHtml } from "../../shared/design/html.ts";
import { screenSvg } from "../../shared/design/svg.ts";
import { HttpError } from "../util.ts";
import { canCapture, capture } from "./capture.ts";
import { iconSvg } from "./icons.ts";
import { mergePdfs } from "./pdf.ts";
import { designView, flushDesign } from "./store.ts";

/** Taller than this and the hidden window cannot draw it in one go. */
const MAX_HEIGHT = 16_000;
const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };

/** File names people recognise: "Kantin - Beranda@2x.png". */
const fileName = (design: string, screen: string, ext: string) => `${`${design} - ${screen}`.replace(/[\\/:*?"<>|]+/g, " ").trim()}${ext}`;

function requireDesktop() {
  if (!canCapture()) {
    throw new HttpError(503, "Ekspor PNG, SVG, dan PDF hanya tersedia di aplikasi BWA desktop.", "Buka desain ini di aplikasi BWA desktop, atau bagikan berkas .bwadesain.");
  }
}

function screenOf(id: string, screenId: string) {
  flushDesign(id);
  const view = designView(id);
  const screen = view.doc.nodes[screenId];
  if (!screen || screen.type !== "screen") throw new HttpError(404, `Layar "${screenId}" tidak ada di desain ini.`);
  return { view, screen };
}

const drawn = (id: string, view: ReturnType<typeof designView>, screenId: string) =>
  screenHtml(view.doc, screenId, { assetUrl: (src) => `/api/projects/${id}/design/${src}`, iconSvg });
const sizeOf = (n: { width: number; height: number }) => ({ width: Math.max(1, Math.round(n.width)), height: Math.max(1, Math.min(MAX_HEIGHT, Math.round(n.height))) });

export async function exportPng(id: string, screenId: string, scale: number): Promise<{ name: string; bytes: Uint8Array }> {
  const { view, screen } = screenOf(id, screenId);
  requireDesktop();
  const shot = await capture(drawn(id, view, screenId), sizeOf(screen), { scale: scale === 2 ? 2 : 1, maxWidth: null });
  return { name: fileName(view.doc.name, screen.name, scale === 2 ? "@2x.png" : ".png"), bytes: shot.png };
}

export async function exportSvg(id: string, screenId: string): Promise<{ name: string; text: string }> {
  const { view, screen } = screenOf(id, screenId);
  requireDesktop();
  const shot = await capture(drawn(id, view, screenId), sizeOf(screen), { layout: true, maxWidth: 1 });
  if (!shot.layout) throw new HttpError(500, "Aplikasi desktop tidak mengirim ukuran tata letak layar ini.");
  // Pictures go inside the SVG, so the one file opens anywhere.
  const imageHref = (src: string) => {
    const file = path.join(view.design.folder, src);
    const mime = MIME[path.extname(src).toLowerCase()];
    return mime && fs.existsSync(file) ? `data:${mime};base64,${fs.readFileSync(file).toString("base64")}` : src;
  };
  return { name: fileName(view.doc.name, screen.name, ".svg"), text: screenSvg(view.doc, screenId, shot.layout, { imageHref, iconSvg }) };
}

export async function exportPdf(id: string): Promise<{ name: string; bytes: Uint8Array }> {
  flushDesign(id);
  const view = designView(id);
  const screens = screenList(view.doc);
  if (!screens.length) throw new HttpError(409, "Desain ini belum punya layar untuk dijadikan PDF.");
  requireDesktop();
  const parts: Uint8Array[] = [];
  for (const s of screens) {
    const shot = await capture(drawn(id, view, s.id), sizeOf(view.doc.nodes[s.id]), { pdf: true, maxWidth: 1 });
    if (shot.pdf) parts.push(shot.pdf);
  }
  return { name: `${view.doc.name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "desain"}.pdf`, bytes: await mergePdfs(parts) };
}
