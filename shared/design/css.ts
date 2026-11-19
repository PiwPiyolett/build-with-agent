// A design node as CSS: how the canvas draws it, and (stage D-7) how the design becomes a website. Auto layout is
// flexbox, hug and fill are fit-content and flex, strokes sit inside like Figma's (an inset shadow, so the size stays),
// and the last fill is on top.
import type { DesignNode } from "./model.ts";

/** CSS properties in React's camelCase, every value a string. */
export type Style = Record<string, string>;

/** #rrggbb or #rrggbbaa, times an extra opacity, as rgb() or rgba(). */
export function cssColor(hex: string, opacity = 1): string {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16));
  const alpha = (value.length === 8 ? parseInt(value.slice(6, 8), 16) / 255 : 1) * opacity;
  const rounded = Math.round(alpha * 1000) / 1000;
  return rounded >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${rounded})`;
}

const px = (n: number) => `${n}px`;
const ALIGN = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;
const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end", "space-between": "space-between" } as const;
/** System fonts after the chosen one, so text still looks sensible before or without the font. */
const FALLBACK_FONTS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export interface StyleOptions {
  /** where a picture's src (e.g. gambar/kue.png) is served from on this screen */
  assetUrl?: (src: string) => string;
}

export function nodeStyle(node: DesignNode, parent: DesignNode | null, opts: StyleOptions = {}): Style {
  const style: Style = {};
  if (!node.visible) return { display: "none" };
  const flow = parent?.layout ?? null;

  // Where it sits: a flex item follows its parent's auto layout; anything else is placed at x, y.
  if (flow) {
    style.position = "relative";
    style.flexShrink = "0";
  } else {
    style.position = "absolute";
    style.left = px(node.x);
    style.top = px(node.y);
  }

  // How big: fixed, hug (fit its content) or fill (take the parent's room, only inside auto layout).
  const sizeAxis = (axis: "horizontal" | "vertical") => {
    const dim = axis === "horizontal" ? "width" : "height";
    const mode = node.sizing[axis];
    const along = flow && (flow.mode === "row") === (axis === "horizontal");
    if (mode === "fill" && flow) {
      if (along) {
        style.flex = "1 1 0px";
        style[axis === "horizontal" ? "minWidth" : "minHeight"] = "0px";
      } else {
        style.alignSelf = "stretch";
      }
      return;
    }
    if (mode === "hug") {
      style[dim] = node.type === "text" && axis === "horizontal" ? "max-content" : "fit-content";
      return;
    }
    style[dim] = px(node[dim]);
  };
  sizeAxis("horizontal");
  sizeAxis("vertical");

  // Its own children in auto layout.
  if (node.layout) {
    const l = node.layout;
    style.display = "flex";
    style.flexDirection = l.mode;
    style.gap = px(l.gap);
    style.padding = l.padding.map(px).join(" ");
    style.alignItems = ALIGN[l.align];
    style.justifyContent = JUSTIFY[l.justify];
    if (l.wrap) style.flexWrap = "wrap";
  }
  if (node.type === "screen" || node.type === "frame" || node.type === "component") style.overflow = "hidden";

  // Paint: fills (last on top), strokes inside, shadows, corners, opacity.
  if (node.type !== "text" && node.fills.length) {
    const layers = [...node.fills].reverse().map((f) => cssColor(f.color, f.opacity));
    if (layers.length === 1) style.backgroundColor = layers[0];
    else style.backgroundImage = layers.map((c) => `linear-gradient(${c}, ${c})`).join(", ");
  }
  const shadows = [
    ...node.strokes.filter((s) => s.width > 0).map((s) => `inset 0 0 0 ${px(s.width)} ${cssColor(s.color)}`),
    ...node.shadows.map((s) => `${px(s.x)} ${px(s.y)} ${px(s.blur)} ${px(s.spread)} ${cssColor(s.color)}`),
  ];
  if (shadows.length) style.boxShadow = shadows.join(", ");
  if (node.type === "ellipse") style.borderRadius = "50%";
  else if (Array.isArray(node.radius)) style.borderRadius = node.radius.map(px).join(" ");
  else if (node.radius) style.borderRadius = px(node.radius);
  if (node.opacity < 1) style.opacity = String(node.opacity);

  if (node.type === "text" && node.text) {
    const t = node.text;
    style.fontFamily = `"${t.fontFamily}", ${FALLBACK_FONTS}`;
    style.fontSize = px(t.fontSize);
    style.fontWeight = String(t.fontWeight);
    style.lineHeight = String(t.lineHeight);
    style.letterSpacing = px(t.letterSpacing);
    style.textAlign = t.align;
    style.color = cssColor(t.color);
    style.whiteSpace = node.sizing.horizontal === "hug" ? "pre" : "pre-wrap";
    style.overflowWrap = "break-word";
  }
  if (node.type === "image" && node.image?.src) {
    style.backgroundImage = `url("${opts.assetUrl ? opts.assetUrl(node.image.src) : node.image.src}")`;
    style.backgroundSize = node.image.fit === "fill" ? "100% 100%" : node.image.fit;
    style.backgroundPosition = "center";
    style.backgroundRepeat = "no-repeat";
  }
  return style;
}
