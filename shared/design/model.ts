// The BWADesain document: pages, screens and everything on them, as one flat map of nodes by id (like Figma and
// FigCraft), so finding, moving or undoing one object stays fast in a design of 20,000 objects. Each node records its
// parent and the order of its children. Pure TypeScript: the screens and the server use exactly this code.

export type NodeType = "page" | "screen" | "frame" | "rect" | "ellipse" | "text" | "image" | "icon" | "component" | "instance" | "componentSet";

/**
 * The kinds you can put other nodes into. A page holds screens, frames, components and variant sets; a variant set
 * holds only components; the rest hold any non-page node.
 */
export const CONTAINERS: NodeType[] = ["page", "screen", "frame", "component", "componentSet"];
/** Every kind that has children in a document: the containers, and copies (whose layers mirror their component). */
export const HAS_CHILDREN: NodeType[] = [...CONTAINERS, "instance"];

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
  /** for as long as the layer shows: its fills as a slowly moving gradient */
  loop: ["gradient"],
} as const;
/** The curves a motion can follow: settling quickly, smooth both ends, even, or with a little bounce. */
export const EASINGS = ["ease-out", "ease-in-out", "linear", "spring"] as const;
export interface MotionStep {
  preset: string;
  /** milliseconds */
  duration: number;
  delay: number;
  /** unset: ease-out (or ease-in-out for loops) */
  easing?: (typeof EASINGS)[number];
}
export interface Motion {
  enter?: MotionStep;
  hover?: MotionStep;
  scroll?: MotionStep;
  text?: MotionStep;
  loop?: MotionStep;
}

/** Prototype: what starts an interaction, what it does, and how the next screen comes in. */
export const TRIGGERS = ["click", "after-delay"] as const;
export const ACTIONS = ["navigate", "back"] as const;
export const TRANSITIONS = ["instant", "fade", "slide-left", "slide-right", "slide-up", "slide-down"] as const;
export interface Interaction {
  trigger: (typeof TRIGGERS)[number];
  /** after-delay: milliseconds to wait */
  delay?: number;
  action: (typeof ACTIONS)[number];
  /** navigate: the screen to show (a screen or frame placed straight on a page) */
  target?: string;
  transition: (typeof TRANSITIONS)[number];
  /** milliseconds */
  duration: number;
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
  /**
   * A layer inside a copy: the component layer it mirrors. Copies hold real layers (so every tool works on them),
   * kept in step with their component except where the copy was changed.
   */
  source?: string;
  /** what was changed on this copy or copy layer ("fills", "text.content"): kept when the component changes */
  overrides?: string[];
  /** a component inside a variant set: its value for each variant property, e.g. { Jenis: "Utama", Ukuran: "Besar" } */
  variant?: Record<string, string>;
  /** properties tied to design variables ("fills.0", "text.font", "radius", "layout.gap"), each to a variable id */
  bindings?: Record<string, string>;
  /** the variable mode (light, dark) this screen or frame shows; unset: the design's first mode */
  mode?: string;
  /** prototype: at most one per trigger (a click on this layer, or a wait on a screen) */
  interactions?: Interaction[];
  /** a page: the screen Play starts on (unset: the first screen) */
  flowStart?: string;
  motion: Motion;
}

/** A design variable's value: a colour (#hex), a number (px), or a font (a text style). */
export interface FontValue {
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
}
export type VariableKind = "color" | "number" | "font";
export type VariableValue = string | number | FontValue;
export interface DesignVariable {
  id: string;
  /** "Warna/Utama": a slash groups variables, as in Figma */
  name: string;
  kind: VariableKind;
  /** one value per mode id */
  values: Record<string, VariableValue>;
}
/** A set of variable values, such as Terang (light) and Gelap (dark). */
export interface DesignMode {
  id: string;
  name: string;
}

export interface DesignDocument {
  version: 1;
  name: string;
  /** page ids, in order */
  pages: string[];
  nodes: Record<string, DesignNode>;
  /** the modes, in order; the first is the one shown where a screen picks none */
  modes: DesignMode[];
  variables: Record<string, DesignVariable>;
}

/**
 * A picture's src: a file right inside the design's own gambar/ folder, nothing else. A design can come from someone
 * else, and its pictures are read from disk (export, the website), so no folders, drives or internet addresses.
 */
export const PICTURE_SRC = /^gambar\/[\w-][\w .-]*\.(png|jpe?g|webp|gif)$/i;

/** The mode every design starts with. */
export const FIRST_MODE: DesignMode = { id: "m_terang", name: "Terang" };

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
  componentSet: "Kumpulan varian",
};

/** A new design: one empty page, "Halaman 1", the Terang mode and no variables yet. */
export function createDocument(name: string): DesignDocument {
  const nodes: Record<string, DesignNode> = {};
  const page = { ...defaultNode("page", newNodeId(nodes), null), name: "Halaman 1" };
  nodes[page.id] = page;
  return { version: 1, name, pages: [page.id], nodes, modes: [FIRST_MODE], variables: {} };
}
