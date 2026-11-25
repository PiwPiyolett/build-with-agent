// What each property of a design node may hold, checked the same way for commands (hands, palette, AI) and for whole
// documents read from disk or an import. Every refusal says which property and why, in Indonesian.
import { ACTIONS, EASINGS, MOTION_PRESETS, PICTURE_SRC, TRANSITIONS, TRIGGERS, type DesignNode, type NodeType } from "./model.ts";
import { bindingKind, FONT_NAME } from "./variables.ts";

type Check = (value: unknown, node: DesignNode) => string | null;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const HEX = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;
const color = (v: unknown) => (typeof v === "string" && HEX.test(v) ? null : `warna harus kode hex seperti #1d1d1f (dapat: ${JSON.stringify(v)})`);
const range = (min: number, max: number) => (v: unknown) => (isNum(v) && v >= min && v <= max ? null : `harus angka ${min} sampai ${max}`);
const atLeast0 = (v: unknown) => (isNum(v) && v >= 0 ? null : "harus angka 0 atau lebih");
const finite = (v: unknown) => (isNum(v) ? null : "harus angka");
const oneOf = (options: readonly string[]) => (v: unknown) => (options.includes(v as string) ? null : `pilihannya ${options.join(", ")}`);
const bool = (v: unknown) => (typeof v === "boolean" ? null : "harus true atau false");
const onlyFor = (types: NodeType[], check: Check): Check => (v, node) =>
  types.includes(node.type) ? check(v, node) : `hanya untuk ${types.join("/")}, bukan ${node.type}`;

/** Checks every field of an object against its own rule, naming the first that is wrong. */
const shape = (fields: Record<string, (v: unknown) => string | null>) => (v: unknown) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "harus objek";
  for (const [key, check] of Object.entries(fields)) {
    const problem = check((v as Record<string, unknown>)[key]);
    if (problem) return `${key}: ${problem}`;
  }
  const extra = Object.keys(v).find((k) => !(k in fields));
  return extra ? `${extra} tidak dikenal` : null;
};
const list = (max: number, item: (v: unknown) => string | null) => (v: unknown) => {
  if (!Array.isArray(v) || v.length > max) return `harus daftar berisi paling banyak ${max}`;
  for (const [i, entry] of v.entries()) {
    const problem = item(entry);
    if (problem) return `[${i}] ${problem}`;
  }
  return null;
};

/** A field that may be left out. */
const optional = (check: (v: unknown) => string | null) => (v: unknown) => (v === undefined ? null : check(v));
const interaction = (v: unknown) => {
  const problem = shape({
    trigger: oneOf(TRIGGERS),
    delay: optional(range(0, 60_000)),
    action: oneOf(ACTIONS),
    target: optional((t) => (typeof t === "string" && t ? null : "harus id layar")),
    transition: oneOf(TRANSITIONS),
    duration: range(0, 5_000),
  })(v);
  if (problem) return problem;
  const step = v as Record<string, unknown>;
  if (step.action === "navigate" && step.target === undefined) return "target: pindah layar butuh layar tujuan";
  if (step.trigger === "after-delay" && step.delay === undefined) return "delay: pindah setelah jeda butuh lama jedanya";
  return null;
};

const motionStep = (presets: readonly string[]) =>
  shape({ preset: oneOf(presets), duration: range(0, 60_000), delay: range(0, 10_000), easing: optional(oneOf(EASINGS)) });

export const PROPS: Record<string, Check> = {
  name: (v) => (typeof v === "string" && v.length <= 200 ? null : "harus teks, paling panjang 200 huruf"),
  x: finite,
  y: finite,
  width: atLeast0,
  height: atLeast0,
  visible: bool,
  locked: bool,
  opacity: range(0, 1),
  fills: list(10, shape({ color, opacity: range(0, 1) })),
  strokes: list(10, shape({ color, width: atLeast0 })),
  radius: (v) =>
    isNum(v) ? atLeast0(v) : Array.isArray(v) && v.length === 4 && v.every((r) => isNum(r) && r >= 0) ? null : "harus angka, atau empat angka untuk tiap sudut",
  shadows: list(10, shape({ x: finite, y: finite, blur: atLeast0, spread: finite, color })),
  layout: (v) =>
    v === null
      ? null
      : shape({
          mode: oneOf(["row", "column"]),
          gap: atLeast0,
          padding: (p) => (Array.isArray(p) && p.length === 4 && p.every((n) => isNum(n) && n >= 0) ? null : "harus empat angka: atas, kanan, bawah, kiri"),
          align: oneOf(["start", "center", "end", "stretch"]),
          justify: oneOf(["start", "center", "end", "space-between"]),
          wrap: bool,
        })(v),
  sizing: shape({ horizontal: oneOf(["fixed", "hug", "fill"]), vertical: oneOf(["fixed", "hug", "fill"]) }),
  text: onlyFor(
    ["text"],
    shape({
      content: (v) => (typeof v === "string" && v.length <= 20_000 ? null : "harus teks, paling panjang 20.000 huruf"),
      fontFamily: (v) => (typeof v === "string" && FONT_NAME.test(v) ? null : "harus nama huruf (huruf, angka, spasi, titik, atau tanda hubung)"),
      fontSize: range(1, 1000),
      fontWeight: (v) => (isNum(v) && v >= 100 && v <= 900 && v % 100 === 0 ? null : "harus 100, 200, … 900"),
      lineHeight: range(0.5, 10),
      letterSpacing: range(-100, 100),
      align: oneOf(["left", "center", "right"]),
      color,
    }),
  ),
  image: onlyFor(["image"], shape({ src: (v) => (v === "" || (typeof v === "string" && PICTURE_SRC.test(v)) ? null : "harus kosong, atau nama gambar PNG, JPG, WebP, atau GIF di folder gambar/"), fit: oneOf(["cover", "contain", "fill"]) })),
  icon: onlyFor(["icon"], shape({ name: (v) => (typeof v === "string" && /^[a-z0-9-]+$/.test(v) ? null : "harus nama ikon Lucide, misalnya shopping-cart") })),
  componentId: onlyFor(["instance"], (v) => (typeof v === "string" ? null : "harus id komponen")),
  variant: onlyFor(["component"], (v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return "harus objek, misalnya { Jenis: \"Utama\" }";
    const entries = Object.entries(v);
    if (entries.length > 20) return "paling banyak 20 properti varian";
    for (const [key, value] of entries) {
      if (!key.trim() || key.length > 50) return "nama properti varian harus 1 sampai 50 huruf";
      if (typeof value !== "string" || !value.trim() || value.length > 100) return `${key}: nilainya harus teks 1 sampai 100 huruf`;
    }
    return null;
  }),
  bindings: (v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return "harus objek, misalnya { \"fills.0\": \"v_utama\" }";
    const entries = Object.entries(v);
    if (entries.length > 30) return "paling banyak 30 ikatan";
    for (const [path, id] of entries) {
      if (!bindingKind(path)) return `"${path}" tidak bisa diikat ke variabel; yang bisa: fills.0–9, strokes.0–9, text.color, text.font, radius, layout.gap, layout.padding`;
      if (typeof id !== "string" || !id) return `${path}: harus id variabel`;
    }
    return null;
  },
  mode: onlyFor(["screen", "frame", "component", "instance"], (v) => (typeof v === "string" && v ? null : "harus id mode")),
  interactions: (v, node) => {
    const problem = list(4, interaction)(v);
    if (problem) return problem;
    const steps = v as { trigger: string }[];
    if (new Set(steps.map((s) => s.trigger)).size !== steps.length) return "hanya satu interaksi per pemicu (satu klik, satu jeda)";
    if (steps.some((s) => s.trigger === "after-delay") && node.type !== "screen" && node.type !== "frame") return "pindah setelah jeda hanya untuk layar";
    return null;
  },
  flowStart: onlyFor(["page"], (v) => (typeof v === "string" && v ? null : "harus id layar")),
  motion: (v) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return "harus objek";
    for (const [key, step] of Object.entries(v)) {
      const presets = MOTION_PRESETS[key as keyof typeof MOTION_PRESETS];
      if (!presets) return `${key} tidak dikenal; pilihannya ${Object.keys(MOTION_PRESETS).join(", ")}`;
      const problem = motionStep(presets)(step);
      if (problem) return `${key}.${problem}`;
    }
    return null;
  },
};

/** Properties a node may simply not have (only some kinds of node use them). */
export const OPTIONAL = new Set(["text", "image", "icon", "componentId", "variant", "bindings", "mode", "interactions", "flowStart"]);

/** Properties whose value is an object: an update merges into them, so only what changes needs sending. */
export const MERGED = new Set(["text", "layout", "sizing", "image", "icon", "motion"]);
/**
 * Structure, changed only by node.create, node.move and node.delete; and the copy bookkeeping (which component layer a
 * copy layer mirrors, what was changed on it), kept by the commands themselves.
 */
export const PROTECTED = new Set(["id", "type", "parent", "children", "source", "overrides"]);

/**
 * The node with `props` applied: objects merged (motion steps set to null are removed), or, with `replace`, every
 * value set as given (the undo of an update). Each resulting value is checked; the first problem is thrown as text.
 */
export function applyProps(node: DesignNode, props: Record<string, unknown>, replace = false): DesignNode {
  if (!props || typeof props !== "object" || Array.isArray(props)) throw new Error("props harus objek");
  const next = { ...node } as Record<string, unknown>;
  for (const [key, value] of Object.entries(props)) {
    if (PROTECTED.has(key)) {
      throw new Error(
        key === "parent" || key === "children"
          ? `${key} tidak bisa diubah di sini; pakai node.move untuk memindah objek`
          : key === "overrides"
            ? "overrides dicatat sendiri oleh BWADesain; pakai instance.reset untuk mengatur ulang salinan"
            : `${key} tidak bisa diubah`,
      );
    }
    const check = PROPS[key];
    if (!check) throw new Error(`properti "${key}" tidak dikenal`);
    // null takes an optional property away (JSON has no undefined, so this is how the screens and the AI say it).
    if (value === null && OPTIONAL.has(key)) {
      delete next[key];
      continue;
    }
    let merged = value;
    const old = next[key];
    if (!replace && MERGED.has(key) && value && typeof value === "object" && old && typeof old === "object") {
      merged = { ...old, ...value };
      if (key === "motion") merged = Object.fromEntries(Object.entries(merged as object).filter(([, step]) => step !== null));
    }
    if (value === undefined && replace) {
      delete next[key];
      continue;
    }
    const problem = check(merged, node);
    if (problem) throw new Error(`${key}: ${problem}`);
    next[key] = merged;
  }
  return next as unknown as DesignNode;
}
