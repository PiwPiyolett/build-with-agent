// The design in words, for the AI: what a job starts from (describeDesign) and what design_inspect answers
// (inspectNode). Names come first, ids in brackets, so the AI can use either in a screen tree.
import { isMainComponent } from "./instances.ts";
import type { DesignDocument, DesignNode, FontValue } from "./model.ts";

const MAX_LINES = 600;
const size = (n: DesignNode) => `${Math.round(n.width)} × ${Math.round(n.height)}`;
const KIND_WORD: Record<string, string> = { color: "warna", number: "angka", font: "huruf" };
const TYPE_WORD: Record<string, string> = { screen: "Layar", frame: "Bingkai", component: "Komponen", componentSet: "Kumpulan varian" };

const valueText = (v: unknown) => (typeof v === "object" && v ? `${(v as FontValue).fontFamily} ${(v as FontValue).fontSize}/${(v as FontValue).fontWeight}` : String(v));

/** A variant set's properties with their values, e.g. "Jenis: Utama, Sekunder". */
function variantProps(doc: DesignDocument, set: DesignNode): string {
  const props = new Map<string, string[]>();
  for (const id of set.children) {
    for (const [k, v] of Object.entries(doc.nodes[id]?.variant ?? {})) {
      const values = props.get(k) ?? [];
      if (!values.includes(v)) values.push(v);
      props.set(k, values);
    }
  }
  return [...props].map(([k, values]) => `${k}: ${values.join(", ")}`).join("; ");
}

/** The names of a component's layers, so the AI knows what it can change on a copy. */
const layerNames = (doc: DesignDocument, id: string) => {
  const names: string[] = [];
  const walk = (at: string) => {
    for (const child of doc.nodes[at]?.children ?? []) {
      names.push(doc.nodes[child].name);
      walk(child);
    }
  };
  walk(id);
  return [...new Set(names)].slice(0, 12).join(", ");
};

/** A screen as Agent 3, the project context and get_design_screen name it. */
export interface ScreenInfo {
  id: string;
  name: string;
  /** the page it is on */
  page: string;
  width: number;
  height: number;
}

/** The design's screens, page by page, in canvas order. */
export function screenList(doc: DesignDocument): ScreenInfo[] {
  return doc.pages.flatMap((pageId) => {
    const page = doc.nodes[pageId];
    return (page?.children ?? [])
      .map((id) => doc.nodes[id])
      .filter((n) => n?.type === "screen")
      .map((n) => ({ id: n.id, name: n.name, page: page.name, width: Math.round(n.width), height: Math.round(n.height) }));
  });
}

/** The whole design in a few lines: modes, screens per page, components, variables. */
export function describeDesign(doc: DesignDocument): string {
  const lines: string[] = [`Mode: ${doc.modes.map((m) => m.name).join(", ")}`];
  for (const pageId of doc.pages) {
    const page = doc.nodes[pageId];
    lines.push(`Halaman "${page.name}" [${pageId}]:`);
    const items = page.children.map((id) => doc.nodes[id]);
    if (!items.length) lines.push("  (kosong)");
    for (const n of items) {
      const mode = n.mode ? `, mode ${doc.modes.find((m) => m.id === n.mode)?.name ?? n.mode}` : "";
      lines.push(`  - ${TYPE_WORD[n.type] ?? n.type} "${n.name}" [${n.id}] ${size(n)}${mode}`);
    }
  }
  const all = Object.values(doc.nodes);
  const sets = all.filter((n) => n.type === "componentSet");
  const loose = all.filter((n) => isMainComponent(n) && doc.nodes[n.parent ?? ""]?.type !== "componentSet");
  lines.push("Komponen (pakai sebagai salinan: type \"instance\", component \"<nama>\"):");
  if (!sets.length && !loose.length) lines.push("  (belum ada)");
  for (const s of sets) {
    const first = doc.nodes[s.children[0] ?? ""];
    lines.push(`  - "${s.name}" [${s.id}] kumpulan varian · ${variantProps(doc, s)} · lapisan: ${first ? layerNames(doc, first.id) : "-"}`);
  }
  for (const c of loose) lines.push(`  - "${c.name}" [${c.id}] ${size(c)} · lapisan: ${layerNames(doc, c.id) || "-"}`);
  const variables = Object.values(doc.variables);
  lines.push('Variabel (ikat dengan bind: { "fills.0": "<nama>" }):');
  if (!variables.length) lines.push("  (belum ada)");
  for (const v of variables) {
    const values = doc.modes.map((m) => `${m.name} ${valueText(v.values[m.id] ?? v.values[doc.modes[0].id])}`).join(" · ");
    lines.push(`  - "${v.name}" [${v.id}] ${KIND_WORD[v.kind]} · ${values}`);
  }
  return lines.join("\n");
}

/** One line about a layer: what it is, its size, its look, and what it is tied or linked to. */
function nodeLine(doc: DesignDocument, n: DesignNode): string {
  const parts: string[] = [`"${n.name}" [${n.id}] ${n.type} ${size(n)}`];
  if (n.type === "instance") {
    const c = doc.nodes[n.componentId ?? ""];
    const variant = Object.entries(c?.variant ?? {}).map(([k, v]) => `${k}=${v}`).join(", ");
    parts.push(`salinan "${c?.name ?? n.componentId}"${variant ? ` (${variant})` : ""}`);
  }
  if (n.sizing.horizontal !== "fixed" || n.sizing.vertical !== "fixed") parts.push(`ukuran ${n.sizing.horizontal}/${n.sizing.vertical}`);
  if (n.layout) parts.push(`auto layout ${n.layout.mode === "row" ? "baris" : "kolom"}, jarak ${n.layout.gap}, padding ${n.layout.padding.join("/")}, rata ${n.layout.align}`);
  if (n.text) parts.push(`"${n.text.content.replace(/\s+/g, " ").slice(0, 80)}" ${n.text.fontFamily} ${n.text.fontSize}/${n.text.fontWeight} ${n.text.color}`);
  if (n.icon) parts.push(`ikon ${n.icon.name}`);
  if (n.image?.src) parts.push(`gambar ${n.image.src}`);
  if (n.fills.length && n.type !== "text") parts.push(`isi ${n.fills.map((f) => f.color).join(", ")}`);
  if (n.strokes.length) parts.push(`garis ${n.strokes.map((s) => `${s.width}px ${s.color}`).join(", ")}`);
  const radius = Array.isArray(n.radius) ? n.radius.join("/") : n.radius;
  if (radius && radius !== "0") parts.push(`sudut ${radius}`);
  for (const [path, id] of Object.entries(n.bindings ?? {})) parts.push(`${path}=${doc.variables[id]?.name ?? id}`);
  for (const s of n.interactions ?? []) {
    const to = s.action === "back" ? "kembali" : `"${doc.nodes[s.target ?? ""]?.name ?? s.target}"`;
    parts.push(`${s.trigger === "click" ? "klik" : `setelah ${s.delay} ms`} → ${to}`);
  }
  if (n.overrides?.length) parts.push(`diubah di salinan: ${n.overrides.join(", ")}`);
  if (!n.visible) parts.push("tersembunyi");
  return parts.join(" · ");
}

/** A layer and everything inside it, one line each, indented by depth (design_inspect). */
export function inspectNode(doc: DesignDocument, id: string): string {
  const lines: string[] = [];
  const walk = (at: string, depth: number) => {
    const n = doc.nodes[at];
    if (!n || lines.length >= MAX_LINES) return;
    lines.push(`${"  ".repeat(depth)}- ${nodeLine(doc, n)}`);
    for (const child of n.children) walk(child, depth + 1);
  };
  walk(id, 0);
  if (lines.length >= MAX_LINES) lines.push(`… (dipotong di ${MAX_LINES} baris; periksa bagian dalamnya dengan id-nya)`);
  return lines.join("\n");
}
