// Audit desain: BWA's own checks, the ones code can decide for sure, from the Web Interface Guidelines (MIT,
// third_party/web-interface-guidelines) and WCAG 2: text contrast against what is really behind it, touch targets,
// text that is too small, and lines that are too long. The AI reviews the rest (designReviewJob). Sizes the browser
// lays out (hug, fill) come from `sizeOf` when the canvas can measure them; otherwise only fixed sizes are judged.
import type { DesignDocument, DesignNode, FontValue } from "./model.ts";

export type AuditRule = "contrast" | "target" | "text-size" | "line-length";
export interface AuditFinding {
  rule: AuditRule;
  nodeId: string;
  /** the screen (or frame, or component) on the page that holds it */
  screenId: string;
  message: string;
  severity: "error" | "warning";
}
export interface AuditOptions {
  /** one screen only */
  screen?: string;
  /** the size the canvas measured, when it can */
  sizeOf?: (id: string) => { width: number; height: number } | null;
}

type RGB = [number, number, number];
const WHITE: RGB = [255, 255, 255];
const comma = (n: number, digits = 1) => n.toFixed(digits).replace(".", ",").replace(/,0$/, "");

function parse(hex: string): { rgb: RGB; alpha: number } {
  const v = hex.replace("#", "");
  const rgb = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as RGB;
  return { rgb, alpha: v.length === 8 ? parseInt(v.slice(6, 8), 16) / 255 : 1 };
}
const over = (top: RGB, alpha: number, base: RGB): RGB => top.map((c, i) => c * alpha + base[i] * (1 - alpha)) as RGB;
const luminance = (rgb: RGB) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratioOf = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** WCAG 2 contrast ratio between two opaque colours (#rrggbb). */
export function contrastRatio(a: string, b: string): number {
  return ratioOf(parse(a).rgb, parse(b).rgb);
}

export function auditDesign(doc: DesignDocument, opts: AuditOptions = {}): AuditFinding[] {
  const nodes = doc.nodes;
  const first = doc.modes[0]?.id;
  const pageLevel = (n: DesignNode) => nodes[n.parent ?? ""]?.type === "page";

  /** The mode a layer shows: its own or the nearest above it. */
  const modeOf = (n: DesignNode): string => {
    for (let at: DesignNode | undefined = n; at; at = nodes[at.parent ?? ""]) if (at.mode) return at.mode;
    return first;
  };
  /** A colour as shown: a tied one is the variable's value in the layer's mode. */
  const colourOf = (n: DesignNode, path: string, own: string) => {
    const v = doc.variables[n.bindings?.[path] ?? ""];
    if (!v) return own;
    return String(v.values[modeOf(n)] ?? v.values[first] ?? own);
  };
  /** A layer's fills painted over `base`, the last fill on top; null for a picture (its colours are unknown). */
  const paint = (n: DesignNode, base: RGB): RGB | null => {
    if (n.type === "image" && n.image?.src) return null;
    let out = base;
    n.fills.forEach((f, i) => {
      const { rgb, alpha } = parse(colourOf(n, `fills.${i}`, f.color));
      out = over(rgb, alpha * f.opacity, out);
    });
    return out;
  };
  const centre = (n: DesignNode) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 });
  const covers = (a: DesignNode, b: DesignNode) => {
    const c = centre(b);
    return c.x >= a.x && c.x <= a.x + a.width && c.y >= a.y && c.y <= a.y + a.height;
  };
  /** What is drawn right behind a layer: a layer beneath it that covers it (outside auto layout), else its parent. */
  const backdrop = (n: DesignNode): RGB | null => {
    const parent = nodes[n.parent ?? ""];
    if (!parent || parent.type === "page") return WHITE;
    if (!parent.layout) {
      const below = parent.children.slice(0, parent.children.indexOf(n.id)).reverse();
      for (const id of below) {
        const s = nodes[id];
        if (s?.visible && s.type !== "text" && s.type !== "icon" && s.fills.length && covers(s, n)) {
          const base = backdrop(s);
          return base && paint(s, base);
        }
      }
    }
    const base = backdrop(parent);
    return base && paint(parent, base);
  };

  const screenOf = (n: DesignNode) => {
    let at = n;
    while (nodes[at.parent ?? ""] && !pageLevel(at)) at = nodes[at.parent!];
    return at;
  };
  /** A size the browser lays out is known only when the canvas measured it. */
  const sizeOf = (n: DesignNode) => {
    const measured = opts.sizeOf?.(n.id);
    if (measured) return measured;
    const inFlow = !!nodes[n.parent ?? ""]?.layout;
    const known = (axis: "horizontal" | "vertical") => n.sizing[axis] === "fixed" || (!inFlow && n.sizing[axis] !== "hug" && n.type !== "text");
    return { width: known("horizontal") ? n.width : NaN, height: known("vertical") ? n.height : NaN };
  };
  const fontOf = (n: DesignNode) => {
    const v = doc.variables[n.bindings?.["text.font"] ?? ""];
    const value = v ? ((v.values[modeOf(n)] ?? v.values[first]) as FontValue) : null;
    return { size: value?.fontSize ?? n.text!.fontSize, weight: value?.fontWeight ?? n.text!.fontWeight };
  };
  const interactive = (n: DesignNode) => {
    if (n.interactions?.some((s) => s.trigger === "click")) return true;
    const component = n.type === "instance" ? nodes[n.componentId ?? ""] : null;
    const name = `${n.name} ${component?.name ?? ""} ${nodes[component?.parent ?? ""]?.type === "componentSet" ? nodes[component!.parent!].name : ""}`;
    return (n.type === "instance" || n.type === "frame") && /\b(tombol|button|btn)\b/i.test(name);
  };

  const findings: AuditFinding[] = [];
  const add = (rule: AuditRule, n: DesignNode, screen: DesignNode, message: string, severity: AuditFinding["severity"]) =>
    findings.push({ rule, nodeId: n.id, screenId: screen.id, message, severity });

  const check = (n: DesignNode, screen: DesignNode) => {
    const phone = screen.width <= 480;
    // A layer inside a copy is checked on its component, except contrast, which depends on where the copy sits.
    const own = !n.source;
    if (n.type === "text" && n.text) {
      const { size: fontSize, weight } = fontOf(n);
      const bg = backdrop(n);
      if (bg) {
        const { rgb, alpha } = parse(colourOf(n, "text.color", n.text.color));
        const ratio = ratioOf(over(rgb, alpha * n.opacity, bg), bg);
        const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        const need = large ? 3 : 4.5;
        if (ratio < need) add("contrast", n, screen, `Kontras "${n.name}" ${comma(Math.floor(ratio * 10) / 10)}:1 terhadap latarnya, butuh ${comma(need)}:1.`, "error");
      }
      if (own && fontSize < 12) add("text-size", n, screen, `Huruf "${n.name}" ${fontSize} px terlalu kecil; paling kecil 12 px.`, "warning");
      if (own) {
        const longest = Math.max(...n.text.content.split("\n").map((l) => l.length));
        const width = sizeOf(n).width;
        const perLine = Number.isFinite(width) ? Math.min(longest, width / (fontSize * 0.5)) : longest;
        if (perLine > 80) add("line-length", n, screen, `"${n.name}" sekitar ${Math.round(perLine)} huruf per baris; lebih nyaman di bawah 80.`, "warning");
      }
    }
    if (own && n !== screen && interactive(n)) {
      const min = phone ? 44 : 24;
      const { width, height } = sizeOf(n);
      if (width < min || height < min) {
        const show = (v: number) => (Number.isFinite(v) ? String(Math.round(v)) : "?");
        add("target", n, screen, `"${n.name}" ${show(width)} × ${show(height)} px; target sentuh paling kecil ${min} × ${min} px di layar ${phone ? "HP" : "desktop"}.`, "error");
      }
    }
  };

  const walk = (id: string, screen: DesignNode) => {
    const n = nodes[id];
    if (!n || !n.visible) return;
    check(n, screen);
    for (const child of n.children) walk(child, screen);
  };
  const screens = opts.screen ? [opts.screen] : doc.pages.flatMap((p) => nodes[p].children);
  for (const id of screens) {
    const n = nodes[id];
    if (n) walk(id, screenOf(n));
  }
  return findings;
}
