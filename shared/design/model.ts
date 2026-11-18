// The BWADesain document: pages, screens and everything on them, as one flat map of nodes by id (like Figma and
// FigCraft), so finding, moving or undoing one object stays fast in a design of 20,000 objects. Each node records its
// parent and the order of its children. Pure TypeScript: the screens and the server use exactly this code.

export type NodeType = "page" | "screen" | "frame" | "rect" | "ellipse" | "text" | "image" | "icon" | "component" | "instance";

/** The kinds that hold other nodes. A page holds screens (and loose frames); the rest hold any non-page node. */
export const CONTAINERS: NodeType[] = ["page", "screen", "frame", "component"];

export interface Paint {
  /** #rrggbb or #rrggbbaa */
  color: string;
  opacity: number;
}
export interface Stroke {
  color: string;
  width: number;
}
export interface Shadow {
  x: number;
  y: number;
  blur: number;
  spread: number;
  color: string;
}

/** Auto layout: the node lays its children out in a row or column, like CSS flexbox. */
export interface AutoLayout {
  mode: "row" | "column";
  gap: number;
  /** top, right, bottom, left */
  padding: [number, number, number, number];
  align: "start" | "center" | "end" | "stretch";
  justify: "start" | "center" | "end" | "space-between";
  wrap: boolean;
}
export type SizeMode = "fixed" | "hug" | "fill";
export interface Sizing {
  horizontal: SizeMode;
  vertical: SizeMode;
}

export interface TextStyle {
  content: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  align: "left" | "center" | "right";
  color: string;
}

/**
 * Motion per layer (the Gerak tab): BWA's own motion library, written with CSS and the Web Animations API. The presets
 * are named here; how each one moves is in the motion library (stage D-5).
 */
export const MOTION_PRESETS = {
  enter: ["fade", "fade-up", "fade-down", "slide-left", "slide-right", "scale-in", "blur-in"],
  hover: ["lift", "grow", "glow", "dim"],
  scroll: ["reveal-up", "reveal-fade", "reveal-scale"],
  text: ["letters", "words", "typewriter"],
} as const;
export interface MotionStep {
  preset: string;
  /** milliseconds */
  duration: number;
  delay: number;
}
export interface Motion {
  enter?: MotionStep;
  hover?: MotionStep;
  scroll?: MotionStep;
  text?: MotionStep;
}

export interface DesignNode {
  id: string;
  type: NodeType;
  name: string;
  parent: string | null;
  children: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  locked: boolean;
  opacity: number;
  fills: Paint[];
  strokes: Stroke[];
  /** one radius for all corners, or top-left, top-right, bottom-right, bottom-left */
  radius: number | [number, number, number, number];
  shadows: Shadow[];
  layout: AutoLayout | null;
  sizing: Sizing;
  text?: TextStyle;
  image?: { src: string; fit: "cover" | "contain" | "fill" };
  icon?: { name: string };
  /** for an instance: the component it is a copy of */
  componentId?: string;
  motion: Motion;
}

export interface DesignDocument {
  version: 1;
  name: string;
  /** page ids, in order */
  pages: string[];
  nodes: Record<string, DesignNode>;
}

/** A node id that is not taken yet: "n_" and eight hex digits, from the platform's random source. */
export function newNodeId(taken: Record<string, unknown>): string {
  for (;;) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    const id = `n_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    if (!(id in taken)) return id;
  }
}

const SIZES: Partial<Record<NodeType, [number, number]>> = {
  screen: [390, 844],
  frame: [200, 200],
  component: [120, 44],
  rect: [100, 100],
  ellipse: [100, 100],
  text: [120, 24],
  image: [200, 150],
  icon: [24, 24],
};

/** A node of this type with BWA's defaults, as Figma makes them: white frames, grey shapes, black text. */
export function defaultNode(type: NodeType, id: string, parent: string | null): DesignNode {
  const [width, height] = SIZES[type] ?? [0, 0];
  const white = [{ color: "#ffffff", opacity: 1 }];
  const grey = [{ color: "#d9d9d9", opacity: 1 }];
  const node: DesignNode = {
    id,
    type,
    name: DEFAULT_NAMES[type],
    parent,
    children: [],
    x: 0,
    y: 0,
    width,
    height,
    visible: true,
    locked: false,
    opacity: 1,
    fills: type === "screen" || type === "frame" || type === "component" ? white : type === "rect" || type === "ellipse" ? grey : [],
    strokes: [],
    radius: 0,
    shadows: [],
    layout: null,
    sizing: { horizontal: "fixed", vertical: "fixed" },
    motion: {},
  };
  if (type === "text") {
    node.text = { content: "Teks", fontFamily: "Inter", fontSize: 16, fontWeight: 400, lineHeight: 1.4, letterSpacing: 0, align: "left", color: "#1d1d1f" };
    node.sizing = { horizontal: "hug", vertical: "hug" };
  }
  if (type === "image") node.image = { src: "", fit: "cover" };
  if (type === "icon") node.icon = { name: "star" };
  return node;
}

const DEFAULT_NAMES: Record<NodeType, string> = {
  page: "Halaman",
  screen: "Layar",
  frame: "Bingkai",
  rect: "Kotak",
  ellipse: "Elips",
  text: "Teks",
  image: "Gambar",
  icon: "Ikon",
  component: "Komponen",
  instance: "Salinan komponen",
};

/** A new design: one empty page, "Halaman 1". */
export function createDocument(name: string): DesignDocument {
  const nodes: Record<string, DesignNode> = {};
  const page = { ...defaultNode("page", newNodeId(nodes), null), name: "Halaman 1" };
  nodes[page.id] = page;
  return { version: 1, name, pages: [page.id], nodes };
}
