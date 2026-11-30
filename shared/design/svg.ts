// A screen as SVG with real shapes and text, to open and edit in Figma, Inkscape or Illustrator. Where everything sits
// comes from the page the desktop app lays out (the same HTML as design_screenshot): every layer's box and every text
// line, measured. How it looks comes from the design itself, with variables turned into the values of the screen's mode,
// because design tools know nothing of CSS variables.
import type { DesignDocument, DesignNode, FontValue, Paint } from "./model.ts";
import { shownValue } from "./variables.ts";

export interface MeasuredLayout {
  /** every shown layer's box, relative to the screen's top left */
  boxes: Record<string, { x: number; y: number; width: number; height: number }>;
  /** each text layer's lines as drawn: the text, where the line starts, and its baseline */
  lines: Record<string, { text: string; x: number; y: number }[]>;
}

export interface SvgOptions {
  /** a picture's href, e.g. a data: URL, so the SVG holds its pictures */
  imageHref?: (src: string) => string;
  /** an icon's SVG by its Lucide name */
  iconSvg?: (name: string) => string;
}

const FALLBACK_FONTS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const CLIPS: DesignNode["type"][] = ["screen", "frame", "component"];

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, "&quot;");
/** Up to two decimals, no trailing zeros: 24, 24.5, 24.33. */
const num = (n: number) => String(Math.round(n * 100) / 100);
/** #rrggbb or #rrggbbaa as an SVG colour and opacity (design tools read 6-digit hex best). */
const colour = (hex: string, opacity = 1): { value: string; alpha: number } => {
  const h = hex.replace("#", "");
  const alpha = (h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1) * opacity;
  return { value: `#${h.slice(0, 6).toLowerCase()}`, alpha: Math.round(alpha * 1000) / 1000 };
};
const paintAttrs = (kind: "fill" | "stroke", hex: string, opacity = 1) => {
  const c = colour(hex, opacity);
  return `${kind}="${c.value}"${c.alpha < 1 ? ` ${kind}-opacity="${c.alpha}"` : ""}`;
};

export function screenSvg(doc: DesignDocument, screenId: string, layout: MeasuredLayout, opts: SvgOptions = {}): string {
  const screen = doc.nodes[screenId];
  if (!screen) throw new Error(`Layar "${screenId}" tidak ada di desain ini.`);
  const root = layout.boxes[screenId] ?? { x: 0, y: 0, width: screen.width, height: screen.height };
  const defs: string[] = [];
  let next = 0;
  const id = (prefix: string) => `${prefix}${++next}`;

  /** The corner radius as shown, shrunk by `inset` (a stroke sits inside the shape). */
  const radiusOf = (n: DesignNode, inset = 0): number | number[] => {
    const r = shownValue(doc, n, "radius", n.radius as number) as number | number[];
    return Array.isArray(r) ? r.map((c) => Math.max(0, c - inset)) : Math.max(0, (r || 0) - inset);
  };
  /** A rectangle, or a path when its corners differ. */
  const rectShape = (x: number, y: number, w: number, h: number, radius: number | number[], attrs: string): string => {
    const corners = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
    if (corners.every((c) => c === corners[0])) {
      const r = Math.min(corners[0], w / 2, h / 2);
      return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${r > 0 ? ` rx="${num(r)}"` : ""}${attrs ? ` ${attrs}` : ""}/>`;
    }
    const [tl, tr, br, bl] = corners.map((c) => Math.min(c, w / 2, h / 2));
    const d = [
      `M${num(x + tl)} ${num(y)}`,
      `H${num(x + w - tr)}`,
      `A${num(tr)} ${num(tr)} 0 0 1 ${num(x + w)} ${num(y + tr)}`,
      `V${num(y + h - br)}`,
      `A${num(br)} ${num(br)} 0 0 1 ${num(x + w - br)} ${num(y + h)}`,
      `H${num(x + bl)}`,
      `A${num(bl)} ${num(bl)} 0 0 1 ${num(x)} ${num(y + h - bl)}`,
      `V${num(y + tl)}`,
      `A${num(tl)} ${num(tl)} 0 0 1 ${num(x + tl)} ${num(y)}`,
      "Z",
    ].join(" ");
    return `<path d="${d}"${attrs ? ` ${attrs}` : ""}/>`;
  };

  /** What a layer itself paints: fills (the last on top), strokes inside, or its text, picture or icon. */
  const own = (n: DesignNode, b: { x: number; y: number; width: number; height: number }): string[] => {
    const out: string[] = [];
    const fill = (p: Paint, i: number) => paintAttrs("fill", String(shownValue(doc, n, `fills.${i}`, p.color)), p.opacity);
    if (n.type === "text" && n.text) {
      const t = n.text;
      const font = shownValue<FontValue>(doc, n, "text.font", { fontFamily: t.fontFamily, fontSize: t.fontSize, fontWeight: t.fontWeight, lineHeight: t.lineHeight, letterSpacing: t.letterSpacing });
      const family = /\s/.test(font.fontFamily) ? `'${font.fontFamily}'` : font.fontFamily;
      const lines = layout.lines[n.id] ?? [];
      const spacing = font.letterSpacing ? ` letter-spacing="${num(font.letterSpacing)}"` : "";
      const spans = lines.map((l) => `<tspan x="${num(l.x)}" y="${num(l.y)}">${escapeText(l.text)}</tspan>`).join("");
      if (spans) out.push(`<text font-family="${escapeAttr(`${family}, ${FALLBACK_FONTS}`)}" font-size="${num(font.fontSize)}" font-weight="${font.fontWeight}" ${paintAttrs("fill", String(shownValue(doc, n, "text.color", t.color)))}${spacing}>${spans}</text>`);
      return out;
    }
    if (n.type === "ellipse") {
      for (const [i, p] of n.fills.entries()) out.push(`<ellipse cx="${num(b.x + b.width / 2)}" cy="${num(b.y + b.height / 2)}" rx="${num(b.width / 2)}" ry="${num(b.height / 2)}" ${fill(p, i)}/>`);
    } else if (n.type !== "icon") {
      for (const [i, p] of n.fills.entries()) out.push(rectShape(b.x, b.y, b.width, b.height, radiusOf(n), fill(p, i)));
    }
    if (n.type === "image" && n.image?.src) {
      const aspect = n.image.fit === "contain" ? "xMidYMid meet" : n.image.fit === "fill" ? "none" : "xMidYMid slice";
      const href = opts.imageHref?.(n.image.src) ?? n.image.src;
      // A picture has no corners of its own: rounded ones are cut out.
      const r = radiusOf(n);
      let rounded = "";
      if (Array.isArray(r) ? r.some((c) => c > 0) : r > 0) {
        const clip = id("potong");
        defs.push(`<clipPath id="${clip}">${rectShape(b.x, b.y, b.width, b.height, r, "")}</clipPath>`);
        rounded = ` clip-path="url(#${clip})"`;
      }
      out.push(`<image href="${escapeAttr(href)}" x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}" preserveAspectRatio="${aspect}"${rounded}/>`);
    }
    if (n.type === "icon" && opts.iconSvg) {
      const markup = opts.iconSvg(n.icon?.name ?? "star");
      const open = /^<svg\b([^>]*)>/.exec(markup);
      if (open) {
        // The icon's own size attributes give way to its box.
        const rest = open[1].replace(/\s(?:x|y|width|height|color)="[^"]*"/g, "");
        const tint = colour(String(shownValue(doc, n, "fills.0", n.fills[0]?.color ?? "#1d1d1f"))).value;
        out.push(`<svg x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}"${rest} color="${tint}">${markup.slice(open[0].length)}`);
      }
    }
    for (const [i, s] of n.strokes.entries()) {
      if (s.width <= 0) continue;
      const half = s.width / 2;
      const stroke = `fill="none" ${paintAttrs("stroke", String(shownValue(doc, n, `strokes.${i}`, s.color)))} stroke-width="${num(s.width)}"`;
      if (n.type === "ellipse") out.push(`<ellipse cx="${num(b.x + b.width / 2)}" cy="${num(b.y + b.height / 2)}" rx="${num(b.width / 2 - half)}" ry="${num(b.height / 2 - half)}" ${stroke}/>`);
      else out.push(rectShape(b.x + half, b.y + half, b.width - s.width, b.height - s.width, radiusOf(n, half), stroke));
    }
    return out;
  };

  const draw = (n: DesignNode, isRoot: boolean): string => {
    if (!n.visible) return "";
    const b = layout.boxes[n.id];
    if (!b) return "";
    const shapes = own(n, b);
    const children = n.type === "text" || n.type === "icon" ? "" : n.children.map((c) => (doc.nodes[c] ? draw(doc.nodes[c], false) : "")).join("");

    let shadow = "";
    if (n.shadows.length) {
      shadow = id("bayangan");
      const drops = n.shadows.map((s) => {
        const c = colour(s.color);
        return `<feDropShadow dx="${num(s.x)}" dy="${num(s.y)}" stdDeviation="${num(s.blur / 2)}" flood-color="${c.value}" flood-opacity="${c.alpha}"/>`;
      });
      defs.push(`<filter id="${shadow}" x="-50%" y="-50%" width="200%" height="200%">${drops.join("")}</filter>`);
    }
    let clip = "";
    if (!isRoot && CLIPS.includes(n.type) && children) {
      clip = id("potong");
      const r = radiusOf(n);
      defs.push(`<clipPath id="${clip}">${rectShape(b.x, b.y, b.width, b.height, r, "")}</clipPath>`);
    }
    const ownPart = shadow ? `<g filter="url(#${shadow})">${shapes.join("")}</g>` : shapes.join("");
    const group: string[] = [];
    if (n.opacity < 1) group.push(`opacity="${num(n.opacity)}"`);
    // A shadow falls outside the box, so a clip then covers only what is inside.
    if (clip && !shadow) group.push(`clip-path="url(#${clip})"`);
    const inner = clip && shadow ? `${ownPart}<g clip-path="url(#${clip})">${children}</g>` : `${ownPart}${children}`;
    return group.length ? `<g ${group.join(" ")}>${inner}</g>` : inner;
  };

  const body = draw(screen, true);
  const w = num(root.width);
  const h = num(root.height);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`,
    `<title>${escapeText(screen.name)}</title>`,
    ...(defs.length ? [`<defs>${defs.join("")}</defs>`] : []),
    body,
    "</svg>",
    "",
  ].join("\n");
}
