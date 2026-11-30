// Design variables, like Figma's: named colours, numbers (spacing, corners) and fonts, each with one value per mode
// (Terang, Gelap). Layers tie properties to them in `bindings`, and each screen picks the mode it shows. The canvas turns
// them into CSS custom properties (css.ts). Pure TypeScript, tested through runCommand and nodeStyle.
import { DesignError, safeId, type Command, type CommandSpec } from "./base.ts";
import type { DesignDocument, DesignMode, DesignNode, DesignVariable, VariableKind, VariableValue } from "./model.ts";

export const KINDS: VariableKind[] = ["color", "number", "font"];

/** The mode a layer shows: its own, or the nearest one above it, else the design's first. */
export function shownMode(doc: Pick<DesignDocument, "nodes" | "modes">, node: DesignNode): string {
  for (let at: DesignNode | undefined = node; at; at = doc.nodes[at.parent ?? ""]) if (at.mode) return at.mode;
  return doc.modes[0]?.id ?? "";
}

/**
 * A property as it shows: a tied one is its variable's value in the layer's mode (the first mode's when that mode
 * has none), otherwise the layer's own value. For what reads values outside CSS: Audit desain, and SVG export.
 */
export function shownValue<T extends VariableValue>(doc: Pick<DesignDocument, "nodes" | "modes" | "variables">, node: DesignNode, path: string, own: T): T {
  const v = doc.variables[node.bindings?.[path] ?? ""];
  if (!v) return own;
  return (v.values[shownMode(doc, node)] ?? v.values[doc.modes[0]?.id ?? ""] ?? own) as T;
}
const HEX = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i;
const FONT_FIELDS = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const;
/** A font's name goes into CSS and SVG between quotes, so it holds no quotes or other marks that could end them. */
export const FONT_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._+-]{0,99}$/u;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** What is wrong with `value` for a variable of this kind, in plain words; null when it is right. */
export function valueProblem(kind: string, value: unknown): string | null {
  if (kind === "color") return typeof value === "string" && HEX.test(value) ? null : `warna harus kode hex seperti #1d1d1f (dapat: ${JSON.stringify(value)})`;
  if (kind === "number") return isNum(value) && value >= 0 && value <= 10_000 ? null : `harus angka 0 sampai 10.000 (dapat: ${JSON.stringify(value)})`;
  if (kind === "font") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "gaya huruf harus objek berisi fontFamily, fontSize, fontWeight, lineHeight, letterSpacing";
    const f = value as Record<string, unknown>;
    if (typeof f.fontFamily !== "string" || !FONT_NAME.test(f.fontFamily)) return "fontFamily harus nama huruf (huruf, angka, spasi, titik, atau tanda hubung)";
    if (!isNum(f.fontSize) || f.fontSize < 1 || f.fontSize > 1000) return "fontSize harus angka 1 sampai 1000";
    if (!isNum(f.fontWeight) || f.fontWeight < 100 || f.fontWeight > 900 || f.fontWeight % 100) return "fontWeight harus 100, 200, … 900";
    if (!isNum(f.lineHeight) || f.lineHeight < 0.5 || f.lineHeight > 10) return "lineHeight harus angka 0.5 sampai 10";
    if (!isNum(f.letterSpacing) || f.letterSpacing < -100 || f.letterSpacing > 100) return "letterSpacing harus angka -100 sampai 100";
    const extra = Object.keys(f).find((k) => !(FONT_FIELDS as readonly string[]).includes(k));
    return extra ? `${extra} tidak dikenal` : null;
  }
  return `jenis "${kind}" tidak dikenal; pilihannya ${KINDS.join(", ")}`;
}

/** Which kind of variable a property can be tied to, or null when it cannot. */
export function bindingKind(path: string): VariableKind | null {
  if (/^(fills|strokes)\.\d$/.test(path) || path === "text.color") return "color";
  if (path === "text.font") return "font";
  if (path === "radius" || path === "layout.gap" || path === "layout.padding") return "number";
  return null;
}

/** Checks a node's bindings and mode against the document; the first problem in plain words, or null. */
export function linkProblem(doc: Pick<DesignDocument, "modes" | "variables">, node: DesignNode): string | null {
  for (const [path, id] of Object.entries(node.bindings ?? {})) {
    const variable = doc.variables[id];
    if (!variable) return `${path}: variabel "${id}" tidak ada di desain ini`;
    const kind = bindingKind(path);
    if (kind !== variable.kind) return `${path}: jenis variabel "${variable.name}" (${variable.kind}) tidak cocok; ${path} butuh ${kind}`;
    if (path.startsWith("text.") && node.type !== "text") return `${path} hanya untuk teks`;
    if (path.startsWith("layout.") && !node.layout) return `${path} hanya untuk lapisan dengan auto layout`;
    const [list, index] = path.split(".");
    if ((list === "fills" || list === "strokes") && !node[list][Number(index)]) return `${path}: tidak ada ${list === "fills" ? "isi" : "garis"} ke-${Number(index) + 1} untuk diikat`;
  }
  if (node.mode !== undefined && !doc.modes.some((m) => m.id === node.mode)) {
    return `Mode "${node.mode}" tidak ada di desain ini; pilihan mode: ${doc.modes.map((m) => m.name).join(", ")}`;
  }
  return null;
}

/**
 * The bindings a raw value in `props` replaces: setting a colour, a corner or a gap by hand cuts it loose from its
 * variable, as in Figma. Text and auto layout are objects, so only the parts that change count.
 */
export function bindingsReplacedBy(node: DesignNode, props: Record<string, unknown>): string[] {
  const freed: string[] = [];
  for (const path of Object.keys(node.bindings ?? {})) {
    const [key, sub] = path.split(".");
    if (!(key in props)) continue;
    const value = props[key] as Record<string, unknown> | null;
    if (key === "text") {
      if (value && (sub === "color" ? "color" in value : FONT_FIELDS.some((f) => f in value))) freed.push(path);
    } else if (key === "layout") {
      if (value === null || (value && sub in value)) freed.push(path);
    } else freed.push(path);
  }
  return freed;
}

/** The properties a node gets when its binding to `variable` goes away: the variable's first-mode value, written in. */
export function writtenValue(node: DesignNode, path: string, variable: DesignVariable, firstMode: string): Record<string, unknown> {
  const value = variable.values[firstMode] ?? Object.values(variable.values)[0];
  const [key, sub] = path.split(".");
  if (key === "fills" || key === "strokes") return { [key]: node[key].map((p, i) => (i === Number(sub) ? { ...p, color: value } : p)) };
  if (path === "text.color") return { text: { color: value } };
  if (path === "text.font") return { text: { ...(value as object) } };
  if (path === "radius") return { radius: value };
  if (path === "layout.gap") return { layout: { gap: value } };
  if (path === "layout.padding") return { layout: { padding: [value, value, value, value] } };
  return {};
}

const uniqueName = (list: { id: string; name: string }[], name: unknown, what: string, except?: string): string => {
  if (typeof name !== "string" || !name.trim() || name.length > 100) throw new DesignError(`Nama ${what} harus teks 1 sampai 100 huruf.`);
  const clean = name.trim();
  const taken = list.find((x) => x.id !== except && x.name.toLowerCase() === clean.toLowerCase());
  if (taken) throw new DesignError(`Nama ${what} "${clean}" sudah dipakai.`);
  return clean;
};

/** An id with this prefix that is not taken yet, from the platform's random source. */
const newId = (prefix: string, taken: (id: string) => boolean) => {
  for (;;) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    const id = `${prefix}${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    if (!taken(id)) return id;
  }
};

const variableOf = (doc: DesignDocument, id: unknown) => {
  const variable = typeof id === "string" ? doc.variables[id] : undefined;
  if (!variable) throw new DesignError(`Variabel "${String(id)}" tidak ada di desain ini.`);
  return variable;
};
const modeOf = (doc: DesignDocument, id: unknown) => {
  const mode = doc.modes.find((m) => m.id === id);
  if (!mode) throw new DesignError(`Mode "${String(id)}" tidak ada di desain ini; pilihan mode: ${doc.modes.map((m) => m.name).join(", ")}.`);
  return mode;
};

/** Values given per mode, checked against the variable's kind and the design's modes. */
const checkedValues = (doc: DesignDocument, name: string, kind: string, values: Record<string, unknown>) => {
  for (const [modeId, value] of Object.entries(values)) {
    modeOf(doc, modeId);
    const problem = valueProblem(kind, value);
    if (problem) throw new DesignError(`Variabel "${name}": ${problem}.`);
  }
  return values as DesignVariable["values"];
};

/** The undo of every variable command: the modes and variables put back as they were. */
export const variablesBack = (doc: DesignDocument): Command => ({ name: "variables.put", params: { modes: doc.modes, variables: doc.variables } });
const withVariables = (doc: DesignDocument, modes: DesignMode[], variables: Record<string, DesignVariable>): DesignDocument => ({ ...doc, modes, variables });

export const VARIABLE_COMMANDS: Record<string, CommandSpec> = {
  /** variable.create: a colour, number or font variable; `value` for every mode, or `values` per mode id. */
  "variable.create": {
    label: "Buat variabel",
    run(doc, params) {
      const list = Object.values(doc.variables);
      const name = uniqueName(list, params.name, "variabel");
      const kind = params.kind as VariableKind;
      if (!KINDS.includes(kind)) throw new DesignError(`Jenis variabel "${String(params.kind)}" tidak dikenal; pilihannya ${KINDS.join(", ")}.`);
      const given = params.values && typeof params.values === "object" ? (params.values as Record<string, unknown>) : Object.fromEntries(doc.modes.map((m) => [m.id, params.value]));
      const values = checkedValues(doc, name, kind, given);
      if (values[doc.modes[0].id] === undefined) throw new DesignError(`Variabel "${name}" butuh nilai untuk mode ${doc.modes[0].name}.`);
      const id = typeof params.id === "string" && params.id ? safeId(params.id) : newId("v_", (x) => x in doc.variables);
      if (doc.variables[id]) throw new DesignError(`Id variabel "${id}" sudah dipakai.`);
      const variables = { ...doc.variables, [id]: { id, name, kind, values } };
      return { doc: withVariables(doc, doc.modes, variables), inverse: variablesBack(doc), command: { name: "variable.create", params: { ...params, id } } };
    },
  },

  /** variable.update: a new name, and new values for some modes (the others stay). */
  "variable.update": {
    label: "Ubah variabel",
    run(doc, params) {
      const variable = variableOf(doc, params.id);
      const name = params.name === undefined ? variable.name : uniqueName(Object.values(doc.variables), params.name, "variabel", variable.id);
      const given = params.values && typeof params.values === "object" ? (params.values as Record<string, unknown>) : {};
      const values = { ...variable.values, ...checkedValues(doc, name, variable.kind, given) };
      const variables = { ...doc.variables, [variable.id]: { ...variable, name, values } };
      return { doc: withVariables(doc, doc.modes, variables), inverse: variablesBack(doc), command: { name: "variable.update", params } };
    },
  },

  /** mode.create: a new mode (such as Gelap), every variable starting with the values of `from` (or the first mode). */
  "mode.create": {
    label: "Tambah mode",
    run(doc, params) {
      const name = uniqueName(doc.modes, params.name, "mode");
      const from = params.from === undefined ? doc.modes[0] : modeOf(doc, params.from);
      const id = typeof params.id === "string" && params.id ? safeId(params.id) : newId("m_", (x) => doc.modes.some((m) => m.id === x));
      if (doc.modes.some((m) => m.id === id)) throw new DesignError(`Id mode "${id}" sudah dipakai.`);
      const variables = Object.fromEntries(
        Object.values(doc.variables).map((v) => [v.id, v.values[from.id] === undefined ? v : { ...v, values: { ...v.values, [id]: v.values[from.id] } }]),
      );
      return { doc: withVariables(doc, [...doc.modes, { id, name }], variables), inverse: variablesBack(doc), command: { name: "mode.create", params: { ...params, id } } };
    },
  },

  /** mode.update: renames a mode. */
  "mode.update": {
    label: "Ganti nama mode",
    run(doc, params) {
      const mode = modeOf(doc, params.id);
      const name = uniqueName(doc.modes, params.name, "mode", mode.id);
      return { doc: withVariables(doc, doc.modes.map((m) => (m.id === mode.id ? { ...m, name } : m)), doc.variables), inverse: variablesBack(doc), command: { name: "mode.update", params } };
    },
  },

  /** variables.put sets the modes and variables as given: the undo of the commands above. */
  "variables.put": {
    label: "Kembalikan variabel",
    raw: true,
    run(doc, params) {
      if (!Array.isArray(params.modes) || !params.modes.length || !params.variables || typeof params.variables !== "object") {
        throw new DesignError("variables.put butuh daftar mode dan variabel.");
      }
      return {
        doc: withVariables(doc, params.modes as DesignMode[], params.variables as Record<string, DesignVariable>),
        inverse: variablesBack(doc),
        command: { name: "variables.put", params },
      };
    },
  },
};
