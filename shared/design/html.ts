// One screen as one HTML page, drawn with the same CSS as the canvas (css.ts): design_screenshot photographs it in a
// hidden window, and (stage D-7) the website is written from it. Every layer is an element with data-node, so the
// page can be measured; text is escaped, icons come as SVG from the caller (the server draws Lucide's).
import { cssColor, nodeStyle, variableStyle, type Style } from "./css.ts";
import type { DesignDocument, DesignNode } from "./model.ts";

export interface HtmlOptions {
  /** where a picture's src (gambar/kue.png) is served from */
  assetUrl?: (src: string) => string;
  /** an icon's SVG by its Lucide name, sized by its box (width and height 100%) */
  iconSvg?: (name: string) => string;
}

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, "&quot;");
/** backgroundColor -> background-color; custom properties (--v-…) stay as they are. */
const kebab = (key: string) => (key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
const styleText = (style: Style) =>
  Object.entries(style)
    .map(([k, v]) => `${kebab(k)}: ${v};`)
    .join(" ");

/** The mode a screen shows: its own, or the design's first. */
const modeOf = (doc: DesignDocument, n: DesignNode) => (n.mode && doc.modes.some((m) => m.id === n.mode) ? n.mode : doc.modes[0]?.id);

export function screenHtml(doc: DesignDocument, screenId: string, opts: HtmlOptions = {}): string {
  const screen = doc.nodes[screenId];
  if (!screen) throw new Error(`Layar "${screenId}" tidak ada di desain ini.`);

  const element = (n: DesignNode, parent: DesignNode | null, root: boolean): string => {
    let style = nodeStyle(root ? { ...n, x: 0, y: 0 } : n, root ? null : parent, { assetUrl: opts.assetUrl });
    if (root) style = { ...style, ...variableStyle(doc, modeOf(doc, n)) };
    else if (n.mode) style = { ...style, ...variableStyle(doc, n.mode) };
    const open = (s: Style) => `<div data-node="${escapeAttr(n.id)}" style="${escapeAttr(styleText(s))}">`;
    if (!n.visible) return `${open(style)}</div>`;
    if (n.type === "text") return `${open(style)}${escapeText(n.text?.content ?? "")}</div>`;
    if (n.type === "icon") {
      const own = n.fills[0]?.color ?? "#1d1d1f";
      const tied = n.bindings?.["fills.0"];
      const color = tied ? `var(--v-${tied}, ${cssColor(own)})` : cssColor(own);
      const { backgroundColor: _bg, backgroundImage: _img, ...rest } = style;
      return `${open({ ...rest, display: "flex", alignItems: "center", justifyContent: "center", color })}${opts.iconSvg?.(n.icon?.name ?? "star") ?? ""}</div>`;
    }
    return `${open(style)}${n.children.map((c) => (doc.nodes[c] ? element(doc.nodes[c], n, false) : "")).join("")}</div>`;
  };

  return [
    "<!doctype html>",
    '<html lang="id">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeText(screen.name)}</title>`,
    "<style>*{box-sizing:border-box}svg{width:100%;height:100%;display:block}</style>",
    "</head>",
    '<body style="margin: 0;">',
    element(screen, null, true),
    "</body>",
    "</html>",
  ].join("\n");
}
