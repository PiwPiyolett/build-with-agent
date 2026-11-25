// Checking a design document that comes from outside (a saved file, an imported .bwadesain, the AI): every node in
// place, every link between nodes both ways, every value sane. Refuses with the first problems found, in plain words.
import { SAFE_ID } from "./base.ts";
import { DesignError } from "./commands.ts";
import { FIRST_MODE, HAS_CHILDREN, type DesignDocument, type DesignNode, type NodeType } from "./model.ts";
import { OPTIONAL, PROPS } from "./props.ts";
import { KINDS, linkProblem, valueProblem } from "./variables.ts";

const TYPES = new Set<NodeType>(["page", "screen", "frame", "rect", "ellipse", "text", "image", "icon", "component", "instance", "componentSet"]);
const SHOWN = 5;

/**
 * Checks a document from outside and returns it ready to use. A design saved before variables existed (stages D-1 to
 * D-3) still opens: it gets the Terang mode and no variables.
 */
export function validateDocument(json: unknown): DesignDocument {
  const given = json as DesignDocument;
  if (!given || typeof given !== "object" || given.version !== 1 || !Array.isArray(given.pages) || !given.nodes || typeof given.nodes !== "object") {
    throw new DesignError("Ini bukan dokumen BWADesain versi 1.");
  }
  const doc: DesignDocument = { ...given, modes: given.modes ?? [FIRST_MODE], variables: given.variables ?? {} };
  const problems: string[] = [];
  const add = (text: string) => problems.push(text);
  const label = (node: DesignNode | undefined, id: string) => (node && typeof node.name === "string" ? `"${node.name}" (${id})` : id);

  // Modes and variables first: the nodes' bindings and modes are checked against them.
  const modesOk =
    Array.isArray(doc.modes) &&
    doc.modes.length > 0 &&
    doc.modes.every((m) => m && typeof m.id === "string" && SAFE_ID.test(m.id) && typeof m.name === "string") &&
    new Set(doc.modes.map((m) => m.id)).size === doc.modes.length;
  if (!modesOk) add("daftar mode harus berisi paling sedikit satu mode, masing-masing dengan id unik (huruf, angka, dan garis bawah) dan nama");
  if (!doc.variables || typeof doc.variables !== "object" || Array.isArray(doc.variables)) add("variabel harus objek per id");
  else if (modesOk) {
    for (const [id, v] of Object.entries(doc.variables)) {
      if (!SAFE_ID.test(id)) {
        add(`variabel dengan id "${id.slice(0, 40)}" ditolak: id hanya boleh berisi huruf, angka, dan garis bawah`);
        continue;
      }
      if (!v || typeof v !== "object" || v.id !== id || typeof v.name !== "string") {
        add(`variabel ${id} tidak lengkap (id, nama)`);
        continue;
      }
      if (!KINDS.includes(v.kind)) {
        add(`variabel "${v.name}" berjenis "${String(v.kind)}" yang tidak dikenal; pilihannya ${KINDS.join(", ")}`);
        continue;
      }
      for (const [modeId, value] of Object.entries(v.values ?? {})) {
        const problem = valueProblem(v.kind, value);
        if (problem) add(`variabel "${v.name}" mode ${modeId}: ${problem}`);
      }
    }
  }

  for (const [id, node] of Object.entries(doc.nodes)) {
    if (!node || typeof node !== "object") {
      add(`${id} bukan objek`);
      continue;
    }
    if (!SAFE_ID.test(id)) add(`objek dengan id "${id.slice(0, 40)}" ditolak: id hanya boleh berisi huruf, angka, dan garis bawah`);
    if (node.id !== id) add(`${label(node, id)} tercatat dengan id lain (${String(node.id)})`);
    if (!TYPES.has(node.type)) add(`${label(node, id)} berjenis "${String(node.type)}" yang tidak dikenal`);
    if (!Array.isArray(node.children)) {
      add(`${label(node, id)} tidak punya daftar anak`);
      continue;
    }
    if (node.children.length && !HAS_CHILDREN.includes(node.type)) add(`${label(node, id)} (${node.type}) tidak boleh berisi objek lain`);
    for (const child of node.children) {
      const c = doc.nodes[child];
      if (!c) add(`${label(node, id)} menyebut anak ${child} yang tidak ada`);
      else if (c.parent !== id) add(`${label(c, child)} disebut sebagai anak ${label(node, id)}, tapi induknya tercatat ${String(c.parent)}`);
    }
    if (node.type === "page") {
      if (node.parent !== null) add(`halaman ${label(node, id)} tidak boleh punya induk`);
      if (!doc.pages.includes(id)) add(`halaman ${label(node, id)} tidak ada di daftar halaman`);
    } else {
      const parent = typeof node.parent === "string" ? doc.nodes[node.parent] : undefined;
      if (!parent) add(`${label(node, id)} tidak punya induk yang ada`);
      else if (!parent.children?.includes(id)) add(`${label(node, id)} tercatat di bawah ${label(parent, node.parent as string)}, tapi induk itu tidak menyebutnya`);
    }
    for (const [key, check] of Object.entries(PROPS)) {
      const value = (node as unknown as Record<string, unknown>)[key];
      if (value === undefined && OPTIONAL.has(key)) continue;
      const problem = check(value, node);
      if (problem) add(`${label(node, id)} ${key}: ${problem}`);
    }
    // Components, copies and variant sets: every link must lead somewhere real.
    if (node.type === "instance") {
      const component = doc.nodes[node.componentId ?? ""];
      if (component?.type !== "component") add(`salinan ${label(node, id)} memakai komponen ${String(node.componentId)} yang tidak ada`);
    }
    if (node.source !== undefined && !doc.nodes[node.source]) add(`${label(node, id)} mencerminkan lapisan komponen ${String(node.source)}, tapi sumbernya tidak ada`);
    if (node.overrides !== undefined && (!Array.isArray(node.overrides) || node.overrides.some((o) => typeof o !== "string"))) add(`${label(node, id)} overrides harus daftar teks`);
    if (node.type === "componentSet" && node.children.some((c) => doc.nodes[c] && doc.nodes[c].type !== "component")) {
      add(`kumpulan varian ${label(node, id)} hanya berisi komponen`);
    }
    if (modesOk && doc.variables && typeof doc.variables === "object") {
      const problem = linkProblem(doc, node);
      if (problem) add(`${label(node, id)} ${problem}`);
    }
  }
  for (const pageId of doc.pages) if (!doc.nodes[pageId]) add(`halaman ${pageId} tidak ada`);

  // Every node must be reachable from a page, exactly once: no orphans, no cycles.
  const seen = new Set<string>();
  const walk = (id: string, path: Set<string>) => {
    if (path.has(id)) {
      add(`lingkaran: ${label(doc.nodes[id], id)} berada di dalam dirinya sendiri`);
      return;
    }
    if (seen.has(id)) return;
    seen.add(id);
    const node = doc.nodes[id];
    if (!node || !Array.isArray(node.children)) return;
    path.add(id);
    for (const child of node.children) walk(child, path);
    path.delete(id);
  };
  for (const pageId of doc.pages) walk(pageId, new Set());
  for (const id of Object.keys(doc.nodes)) if (!seen.has(id)) add(`${label(doc.nodes[id], id)} tidak terhubung ke halaman mana pun`);

  if (problems.length) {
    const more = problems.length > SHOWN ? ` (dan ${problems.length - SHOWN} masalah lain)` : "";
    throw new DesignError(`Dokumen desain rusak: ${problems.slice(0, SHOWN).join("; ")}${more}.`);
  }
  return doc;
}
