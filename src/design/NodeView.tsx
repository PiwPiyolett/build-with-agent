// One design node drawn with HTML and CSS (shared/design/css.ts), and its children. The canvas wraps these in a
// zoomed layer; nothing here handles the mouse, so the same drawing serves the canvas and, later, Play mode.
import { memo, type CSSProperties } from "react";
import { icons } from "lucide-react";
import type { DesignDocument, DesignNode } from "../../shared/design/model";
import { nodeStyle, variableStyle } from "../../shared/design/css";

/** Figma's colour for components, copies and variant sets, in both editions, so they read the same as there. */
export const COMPONENT_COLOR = "#9747ff";

/** "shopping-cart" -> the Lucide icon ShoppingCart, or a plain square when the name is unknown. */
export function iconByName(name: string) {
  const pascal = name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return (icons as Record<string, (typeof icons)[keyof typeof icons]>)[pascal] ?? icons.Square;
}

export interface DrawOptions {
  assetUrl: (src: string) => string;
  /** a node being dragged or resized is drawn at its preview place until the command lands */
  overrides: Record<string, Partial<DesignNode>>;
  /** the text node being edited in place: drawn by the editor instead */
  editingText: string | null;
}

export const NodeView = memo(function NodeView({ doc, id, parent, opts }: { doc: DesignDocument; id: string; parent: DesignNode | null; opts: DrawOptions }) {
  const base = doc.nodes[id];
  if (!base) return null;
  const node = opts.overrides[id] ? { ...base, ...opts.overrides[id] } : base;
  let style = nodeStyle(node, parent, { assetUrl: opts.assetUrl }) as CSSProperties;
  // A screen (or frame) in its own mode sets every variable's value for that mode; the layers inside read them.
  if (node.mode) style = { ...style, ...(variableStyle(doc, node.mode) as CSSProperties) };
  // A variant set is drawn like Figma's: a dashed purple outline around its variants (on the canvas only).
  if (node.type === "componentSet") style = { ...style, outline: `1px dashed ${COMPONENT_COLOR}`, outlineOffset: "-1px" };
  if (node.type === "text") {
    return (
      <div data-node={id} style={style}>
        {opts.editingText === id ? null : node.text?.content}
      </div>
    );
  }
  if (node.type === "icon") {
    const Icon = iconByName(node.icon?.name ?? "star");
    const own = node.fills[0]?.color ?? "#1d1d1f";
    const tied = node.bindings?.["fills.0"];
    const color = tied ? `var(--v-${tied}, ${own})` : own;
    return (
      <div data-node={id} style={{ ...style, display: "flex", alignItems: "center", justifyContent: "center", background: "none", color }}>
        <Icon width="100%" height="100%" strokeWidth={2} />
      </div>
    );
  }
  return (
    <div data-node={id} style={style}>
      {node.children.map((child) => (
        <NodeView key={child} doc={doc} id={child} parent={node} opts={opts} />
      ))}
    </div>
  );
});
