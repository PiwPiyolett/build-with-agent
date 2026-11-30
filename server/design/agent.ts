// What the design_* tools do (bridge/mcp-server.mjs calls these through /api/agent/projects/:id/design/…). Every
// change goes through the same commands as the canvas (agentCommands), so the user sees it appear on the canvas; each
// answer is markdown for the AI.
import { auditDesign } from "../../shared/design/audit.ts";
import path from "node:path";
import { describeDesign, inspectNode, screenList } from "../../shared/design/describe.ts";
import { designScreenMarkdown } from "../../shared/design/forCode.ts";
import { screenHtml } from "../../shared/design/html.ts";
import { DesignError } from "../../shared/design/index.ts";
import { writeScreen, type TreeNode } from "../../shared/design/tree.ts";
import { HttpError } from "../util.ts";
import { designGuide, loadDesignData } from "../website/design.ts";
import { reportDesign } from "./ai.ts";
import { canCapture, capture } from "./capture.ts";
import { iconSvg } from "./icons.ts";
import { agentCommands, designView } from "./store.ts";

const PREVIEW_LINES = 80;
/** A screen taller than this is photographed in part (the AI sees its top; design_inspect reads the rest). */
const MAX_SHOT = 4000;

const docOf = (id: string) => designView(id).doc;
const requireNode = (id: string, nodeId: string) => {
  const node = docOf(id).nodes[nodeId];
  if (!node) throw new HttpError(404, `Lapisan "${nodeId}" tidak ada di desain ini. Lihat id-nya dengan design_inspect tanpa layer_id.`);
  return node;
};
const cut = (text: string, lines: number) => {
  const all = text.split("\n");
  return all.length > lines ? `${all.slice(0, lines).join("\n")}\n… (${all.length - lines} baris lagi: design_inspect dengan layer_id)` : text;
};

/** design_inspect: the overview, or one layer and everything inside it. */
export function agentInspect(id: string, layer: string): string {
  if (!layer) return describeDesign(docOf(id));
  requireNode(id, layer);
  return inspectNode(docOf(id), layer);
}

/** design_write_screen: a whole screen as a JSON tree, run as one AI step. */
export function agentWriteScreen(id: string, body: Record<string, unknown>): string {
  const tree = body.tree as TreeNode;
  reportDesign(id, `Menulis ${tree && typeof tree === "object" && typeof tree.name === "string" ? `"${tree.name}"` : "layar"}…`);
  let written: ReturnType<typeof writeScreen>;
  try {
    written = writeScreen(docOf(id), tree, {
      replace: typeof body.replace === "string" && body.replace ? body.replace : undefined,
      page: typeof body.page === "string" && body.page ? body.page : undefined,
    });
  } catch (err) {
    if (err instanceof DesignError) throw new HttpError(422, err.message);
    throw err;
  }
  agentCommands(id, written.commands);
  const root = written.doc.nodes[written.rootId];
  return `✓ ${root.type === "component" ? "Komponen" : "Layar"} "${root.name}" [${root.id}] ditulis (${written.commands.length} perintah).\n\n${cut(inspectNode(written.doc, written.rootId), PREVIEW_LINES)}`;
}

/** design_run_command: one command (or a batch), run as one AI step. */
export function agentRunCommands(id: string, raw: unknown): string {
  const commands = Array.isArray(raw) ? raw : [raw];
  reportDesign(id, `Mengubah desain (${commands.length} perintah)…`);
  agentCommands(id, commands);
  return `✓ ${commands.length} perintah dijalankan.`;
}

/** design_screenshot: the screen as a PNG, photographed in a hidden window of the desktop app. */
export async function agentScreenshot(id: string, screenId: string): Promise<{ markdown: string; image: string; mimeType: string }> {
  const doc = docOf(id);
  const screen = requireNode(id, screenId);
  reportDesign(id, `Memotret "${screen.name}"…`);
  const html = screenHtml(doc, screenId, { assetUrl: (src) => `/api/projects/${id}/design/${src}`, iconSvg });
  const shot = await capture(html, { width: Math.max(1, Math.round(screen.width)), height: Math.max(1, Math.min(MAX_SHOT, Math.round(screen.height))) });
  const taller = screen.height > MAX_SHOT ? ` Layarnya ${Math.round(screen.height)} px; yang terpotret ${MAX_SHOT} px teratas.` : "";
  return {
    markdown: `Tangkapan layar "${screen.name}" (${shot.width} × ${shot.height} px).${taller}`,
    image: Buffer.from(shot.png).toString("base64"),
    mimeType: "image/png",
  };
}

/**
 * get_design_screen, for the coding agent building the app: one screen by id or exact name (any case), written for
 * code, with its picture when BWA runs as the desktop app. Without a screen: the list to pick from.
 */
export async function agentDesignScreen(id: string, screen: string): Promise<{ markdown: string; image?: string; mimeType?: string }> {
  const view = designView(id);
  const screens = screenList(view.doc);
  const list = screens.map((s) => `- ${s.name} (screen_id ${s.id}) · ${s.width} × ${s.height} · page "${s.page}"`).join("\n");
  if (!screens.length) throw new HttpError(404, "The design of this project has no screens yet.");
  const key = screen.trim();
  if (!key) return { markdown: `The design has ${screens.length} screen${screens.length === 1 ? "" : "s"}. Call get_design_screen again with one screen_id:\n${list}` };
  const found = screens.find((s) => s.id === key) ?? screens.find((s) => s.name.toLowerCase() === key.toLowerCase());
  if (!found) throw new HttpError(404, `No screen "${key}" in this design. Its screens:\n${list}`);
  let shot: Awaited<ReturnType<typeof agentScreenshot>> | null = null;
  if (canCapture()) {
    try {
      shot = await agentScreenshot(id, found.id);
    } catch {
      // The text alone still has every detail.
    }
  }
  const markdown = designScreenMarkdown(view.doc, found.id, { picture: !!shot, pictures: path.join(view.design.folder, "gambar") });
  return shot ? { markdown, image: shot.image, mimeType: shot.mimeType } : { markdown };
}

/** design_guide: design references from the ui-ux-pro-max data, the same search the website builder uses. */
export function agentGuide(id: string, topic: string, query: string): string {
  docOf(id);
  if (!query.trim()) throw new HttpError(400, 'Tulis kata kunci bahasa Inggris yang pendek, misalnya "school canteen app".');
  reportDesign(id, `Membaca referensi desain: ${query}`);
  return designGuide(loadDesignData(), topic || "rekomendasi", query);
}

/**
 * design_audit: BWA's own checks for one screen or the whole design. In the desktop app one screen is also laid out in
 * the hidden window first, so hug and fill sizes are judged as they really are.
 */
export async function agentAudit(id: string, screen: string): Promise<string> {
  const doc = docOf(id);
  let boxes: Record<string, { width: number; height: number }> | null = null;
  if (screen) {
    const node = requireNode(id, screen);
    if (canCapture()) {
      const html = screenHtml(doc, screen, { assetUrl: (src) => `/api/projects/${id}/design/${src}`, iconSvg });
      boxes = (await capture(html, { width: Math.max(1, Math.round(node.width)), height: Math.max(1, Math.min(MAX_SHOT, Math.round(node.height))) })).boxes;
    }
  }
  const findings = auditDesign(doc, { ...(screen ? { screen } : {}), ...(boxes ? { sizeOf: (n: string) => boxes![n] ?? null } : {}) });
  if (!findings.length) return "Audit desain: tidak ada temuan untuk kontras, target sentuh, ukuran huruf, dan panjang baris.";
  const note = boxes ? "" : " (ukuran hug/fill belum terukur di sini, jadi bisa ada target sentuh yang terlewat)";
  return [`Audit desain: ${findings.length} temuan${note}.`, ...findings.map((f) => `- [${f.rule}] ${f.message} (layar "${doc.nodes[f.screenId]?.name}", lapisan ${f.nodeId})`)].join("\n");
}
