// design_write_screen: the AI writes one whole screen (or frame, or component) as a JSON tree in one call, instead of
// dozens of separate commands. The tree is run here as ordinary commands, one node at a time, so every rule of the
// command list still holds, copies are filled in before their layers are changed, and a mistake is reported with its
// place in the tree. The completed commands come back too: the server runs exactly those as the AI's one step.
import { DesignError, type Command } from "./base.ts";
import { runCommand } from "./commands.ts";
import { isMainComponent } from "./instances.ts";
import type { DesignDocument, DesignNode, NodeType } from "./model.ts";

/** One node of the tree: a node type, its properties, and a few names the AI can use instead of ids. */
export interface TreeNode {
  type: string;
  name?: string;
  children?: TreeNode[];
  /** an instance: the component, by id or name (a variant set's name, with `variant`) */
  component?: string;
  /** an instance of a variant set: the values to pick, e.g. { Jenis: "Utama" } */
  variant?: Record<string, string>;
  /** an instance: changes to its layers, by layer name, e.g. { Label: { text: { content: "Masuk" } } } */
  set?: Record<string, Record<string, unknown>>;
  /** properties tied to variables, by variable name or id, e.g. { "fills.0": "Warna/Utama" } */
  bind?: Record<string, string>;
  [prop: string]: unknown;
}

export interface WriteOptions {
  /** rewrite this screen: it keeps its id (so links to it hold), its contents are replaced */
  replace?: string;
  /** the page for a new screen; the first page when left out */
  page?: string;
}

const ROOTS: NodeType[] = ["screen", "frame", "component"];
/** What the tree uses itself and does not hand to the commands as properties. */
const TREE_ONLY = new Set(["type", "children", "component", "variant", "set", "bind", "id"]);
const GAP = 80;

const label = (n: DesignNode) => `"${n.name}"`;
const lower = (s: string) => s.trim().toLowerCase();

export function writeScreen(start: DesignDocument, tree: TreeNode, opts: WriteOptions = {}): { doc: DesignDocument; rootId: string; commands: Command[] } {
  let doc = start;
  const commands: Command[] = [];
  const run = (command: Command, where: string) => {
    try {
      const result = runCommand(doc, command);
      doc = result.doc;
      commands.push(result.command);
      return result.command;
    } catch (err) {
      throw new DesignError(`${where}: ${(err as Error).message}`);
    }
  };
  const fail = (where: string, message: string): never => {
    throw new DesignError(`${where}: ${message}`);
  };

  if (!tree || typeof tree !== "object" || !ROOTS.includes(tree.type as NodeType)) {
    fail("akar", `akar pohon harus layar, bingkai, atau komponen (type "screen", "frame" atau "component"), bukan ${JSON.stringify(tree?.type)}`);
  }

  /** A variable's id from its name or id. */
  const variableId = (ref: string, where: string) => {
    if (doc.variables[ref]) return ref;
    const found = Object.values(doc.variables).find((v) => lower(v.name) === lower(ref));
    if (!found) {
      const names = Object.values(doc.variables).map((v) => v.name);
      return fail(where, `variabel "${ref}" tidak ada; variabel yang ada: ${names.length ? names.join(", ") : "belum ada (buat dulu dengan variable.create)"}`);
    }
    return found.id;
  };

  /** A screen's id from its name or id (for links). */
  const screenId = (ref: string) => {
    if (doc.nodes[ref]) return ref;
    for (const page of doc.pages) {
      for (const id of doc.nodes[page].children) if (lower(doc.nodes[id].name) === lower(ref) && (doc.nodes[id].type === "screen" || doc.nodes[id].type === "frame")) return id;
    }
    return ref;
  };

  /** A component's id from an id, a component's name, or a variant set's name and values. */
  const componentId = (ref: string, variant: Record<string, string> | undefined, where: string) => {
    if (isMainComponent(doc.nodes[ref])) return ref;
    const all = Object.values(doc.nodes);
    const set = all.find((n) => n.type === "componentSet" && lower(n.name) === lower(ref));
    if (set) {
      const options = set.children.map((id) => doc.nodes[id]).filter((n) => n?.type === "component");
      const wanted = Object.entries(variant ?? {});
      const fits = options.find((n) => wanted.every(([k, v]) => lower(n.variant?.[k] ?? "") === lower(v)));
      if (!fits) {
        const values = options.map((n) => Object.entries(n.variant ?? {}).map(([k, v]) => `${k}=${v}`).join(", ")).join(" | ");
        return fail(where, `kumpulan varian "${set.name}" tidak punya varian ${wanted.map(([k, v]) => `${k}=${v}`).join(", ")}; variannya: ${values}`);
      }
      return fits.id;
    }
    const component = all.find((n) => isMainComponent(n) && lower(n.name) === lower(ref));
    if (component) return component.id;
    const names = [
      ...all.filter((n) => n.type === "componentSet").map((n) => `${n.name} (kumpulan varian)`),
      ...all.filter((n) => isMainComponent(n) && doc.nodes[n.parent ?? ""]?.type !== "componentSet").map((n) => n.name),
    ];
    return fail(where, `komponen "${ref}" tidak ada di desain ini; komponen yang ada: ${names.length ? names.join(", ") : "belum ada"}`);
  };

  /** The properties of a tree node for node.create or node.update: names turned into ids. */
  const propsOf = (node: TreeNode | Record<string, unknown>, where: string) => {
    const props: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) if (!TREE_ONLY.has(key)) props[key] = value;
    const bind = (node as TreeNode).bind;
    if (bind && typeof bind === "object") {
      props.bindings = { ...((props.bindings as object) ?? {}), ...Object.fromEntries(Object.entries(bind).map(([path, ref]) => [path, variableId(String(ref), `${where}.bind`)])) };
    }
    if (Array.isArray(props.interactions)) {
      props.interactions = (props.interactions as Record<string, unknown>[]).map((s) => (typeof s?.target === "string" ? { ...s, target: screenId(s.target) } : s));
    }
    return props;
  };

  /** A layer inside a copy, by name, nearest first. */
  const layerIn = (copyId: string, name: string, where: string) => {
    const queue = [...doc.nodes[copyId].children];
    const seen: string[] = [];
    while (queue.length) {
      const id = queue.shift()!;
      const n = doc.nodes[id];
      if (lower(n.name) === lower(name)) return id;
      seen.push(n.name);
      queue.push(...n.children);
    }
    return fail(where, `lapisan "${name}" tidak ada di salinan ${label(doc.nodes[copyId])}; lapisannya: ${[...new Set(seen)].slice(0, 12).join(", ")}`);
  };

  const create = (node: TreeNode, parent: string, where: string) => {
    if (!node || typeof node !== "object") fail(where, "harus objek dengan type");
    const where2 = `${where} (${String(node.type)}${node.name ? ` "${node.name}"` : ""})`;
    const props = propsOf(node, where2);
    if (node.type === "instance") {
      if (typeof node.component !== "string") fail(where2, 'salinan butuh "component": nama atau id komponennya');
      props.componentId = componentId(node.component!, node.variant, where2);
    }
    const made = run({ name: "node.create", params: { type: node.type, parent, props } }, where2);
    const id = made.params.id as string;
    if (node.type === "instance") {
      for (const [layer, change] of Object.entries(node.set ?? {})) {
        const at = `${where2}.set["${layer}"]`;
        run({ name: "node.update", params: { id: layerIn(id, layer, at), props: propsOf(change ?? {}, at) } }, at);
      }
    } else (node.children ?? []).forEach((child, i) => create(child, id, `${where}.children[${i}]`));
    return id;
  };

  if (opts.replace) {
    const target = doc.nodes[opts.replace];
    if (!target || !ROOTS.includes(target.type) || doc.nodes[target.parent ?? ""]?.type !== "page") {
      fail("replace", `"${opts.replace}" bukan layar, bingkai, atau komponen di halaman`);
    }
    for (const child of [...target.children]) run({ name: "node.delete", params: { id: child } }, "replace");
    const props = propsOf(tree, "akar");
    if (Object.keys(props).length) run({ name: "node.update", params: { id: target.id, props } }, "akar");
    (tree.children ?? []).forEach((child, i) => create(child, target.id, `children[${i}]`));
    return { doc, rootId: target.id, commands };
  }

  const page = opts.page ?? doc.pages[0];
  if (!doc.nodes[page] || doc.nodes[page].type !== "page") fail("page", `halaman "${String(opts.page)}" tidak ada`);
  // A new screen goes to the right of everything on the page, like Figma's next frame.
  const onPage = doc.nodes[page].children.map((id) => doc.nodes[id]);
  const placed = tree.x === undefined && tree.y === undefined ? { x: onPage.length ? Math.max(...onPage.map((n) => n.x + n.width)) + GAP : 0, y: 0 } : {};
  const rootId = create({ ...placed, ...tree }, page, "akar");
  return { doc, rootId, commands };
}
