// Checking a design document that comes from outside (a saved file, an imported .bwadesain, the AI): every node in
// place, every link between nodes both ways, every value sane. Refuses with the first problems found, in plain words.
import { DesignError } from "./commands.ts";
import { CONTAINERS, type DesignDocument, type DesignNode, type NodeType } from "./model.ts";
import { PROPS } from "./props.ts";

const TYPES = new Set<NodeType>(["page", "screen", "frame", "rect", "ellipse", "text", "image", "icon", "component", "instance"]);
const SHOWN = 5;

export function validateDocument(json: unknown): DesignDocument {
  const doc = json as DesignDocument;
  if (!doc || typeof doc !== "object" || doc.version !== 1 || !Array.isArray(doc.pages) || !doc.nodes || typeof doc.nodes !== "object") {
    throw new DesignError("Ini bukan dokumen BWADesain versi 1.");
  }
  const problems: string[] = [];
  const add = (text: string) => problems.push(text);
  const label = (node: DesignNode | undefined, id: string) => (node && typeof node.name === "string" ? `"${node.name}" (${id})` : id);

  for (const [id, node] of Object.entries(doc.nodes)) {
    if (!node || typeof node !== "object") {
      add(`${id} bukan objek`);
      continue;
    }
    if (node.id !== id) add(`${label(node, id)} tercatat dengan id lain (${String(node.id)})`);
    if (!TYPES.has(node.type)) add(`${label(node, id)} berjenis "${String(node.type)}" yang tidak dikenal`);
    if (!Array.isArray(node.children)) {
      add(`${label(node, id)} tidak punya daftar anak`);
      continue;
    }
    if (node.children.length && !CONTAINERS.includes(node.type)) add(`${label(node, id)} (${node.type}) tidak boleh berisi objek lain`);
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
      if (value === undefined && (key === "text" || key === "image" || key === "icon" || key === "componentId")) continue;
      const problem = check(value, node);
      if (problem) add(`${label(node, id)} ${key}: ${problem}`);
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
