// get_design_screen: one screen of the design, written for a coding agent that builds it in the project's own stack
// (React, Flutter, …). The layers say what is there; the reference HTML/CSS (the same page design_screenshot draws)
// says exactly how it looks. Instructions are in English, like the rest of what BWA tells AI agents.
import { inspectNode, screenList } from "./describe.ts";
import { screenHtml } from "./html.ts";
import type { DesignDocument, FontValue, VariableValue } from "./model.ts";

export interface ForCodeOptions {
  /** true when a picture of the screen goes with this text (only the desktop app can draw one) */
  picture: boolean;
  /** where the design's pictures are, for the agent to copy them */
  pictures?: string;
  /** the reference HTML is cut here (default 40,000 characters) */
  maxHtml?: number;
}

const MAX_HTML = 40_000;

const valueText = (v: VariableValue | undefined) =>
  typeof v === "object" && v ? `${(v as FontValue).fontFamily} ${(v as FontValue).fontSize}px/${(v as FontValue).fontWeight}` : String(v ?? "-");

export function designScreenMarkdown(doc: DesignDocument, screenId: string, opts: ForCodeOptions): string {
  const screen = doc.nodes[screenId];
  if (!screen || screen.type !== "screen") throw new Error(`Layar "${screenId}" tidak ada di desain ini.`);
  const mode = doc.modes.find((m) => m.id === screen.mode) ?? doc.modes[0];
  const others = screenList(doc).filter((s) => s.id !== screenId);

  const tokens = Object.values(doc.variables).map((v) => {
    const values = doc.modes.map((m) => `${m.name} ${valueText(v.values[m.id] ?? v.values[doc.modes[0].id])}`).join(" · ");
    return `- ${v.name} (--v-${v.id}): ${values}`;
  });

  let html = screenHtml(doc, screenId, {
    assetUrl: (src) => src,
    iconSvg: (name) => `<!-- icon: ${name} (Lucide) -->`,
  });
  const max = opts.maxHtml ?? MAX_HTML;
  if (html.length > max) html = `${html.slice(0, max)}\n<!-- cut at ${max.toLocaleString("en")} characters: the layers above list the rest -->`;

  return [
    `# Screen "${screen.name}" [${screen.id}] · ${Math.round(screen.width)} × ${Math.round(screen.height)}${doc.modes.length > 1 ? ` · mode ${mode?.name}` : ""}`,
    others.length ? `Other screens in the design: ${others.map((s) => `${s.name} [${s.id}]`).join(", ")}` : "This is the design's only screen.",
    "",
    "Build this screen in the project's own tech stack so it looks like the design: the same layout, spacing, colours, type, icons and wording. The reference HTML/CSS below is an exact rendering of it (auto layout is flexbox), not code to paste. Use the design tokens as named colours and sizes in your code, and link screens the way the layers' clicks (klik →) say.",
    ...(opts.picture ? [] : ["", "No picture: BWA draws one only when it runs as the desktop app. The layers and the reference HTML/CSS have every detail."]),
    ...(opts.pictures ? ["", `Pictures (src gambar/…) are in ${opts.pictures}.`] : []),
    "",
    "## Design tokens",
    ...(tokens.length ? tokens : ["(none: the screen uses fixed values)"]),
    "",
    "## Layers (name [id] type width × height · details)",
    inspectNode(doc, screenId),
    "",
    "## Reference HTML/CSS",
    "```html",
    html,
    "```",
  ].join("\n");
}
