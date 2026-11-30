// Components and their copies (instances), as in Figma. A copy holds real layers that mirror its component's layers
// (each knows its `source`), so selecting, the properties panel, the AI and the website code work on them like on any
// layer. After every command, runCommand brings the copies in step: what changed in a component reaches every copy,
// except what was changed on that copy (its overrides). Pure TypeScript, tested through runCommand.
import { DesignError, draft, subtreeOf, type CommandResult, type CommandSpec } from "./base.ts";
import type { DesignDocument, DesignNode } from "./model.ts";
import { MERGED, PROPS } from "./props.ts";

type Nodes = Record<string, DesignNode>;

/** A component made by hand (not a layer inside a copy). */
export const isMainComponent = (n: DesignNode | undefined): boolean => !!n && n.type === "component" && !n.source;
/**
 * A copy that takes its layers straight from its component: one placed by hand, or a copy inside another copy that
 * was swapped to another component (a variant).
 */
export const followsComponent = (n: DesignNode | undefined): boolean =>
  !!n && n.type === "instance" && (!n.source || !!n.overrides?.includes("componentId"));
/** The copy itself or a layer inside one: nothing can be added, removed or reordered there. */
export const inCopy = (n: DesignNode | undefined) => !!n && (n.type === "instance" || !!n.source);

/** What a copy never takes from its component: whether it is locked, its variant values, the mode it shows. */
const NEVER = new Set(["locked", "variant", "mode"]);
/** Where a layer sits: all a swapped copy inside a copy takes from the layer it stands for (the rest is its variant's). */
const PLACE = ["x", "y", "visible"];
/** What the top of a copy keeps as its own: where it is, whether it shows, and which component it copies. */
const TOP_OWN = new Set([...NEVER, ...PLACE, "componentId"]);
const SYNCED = Object.keys(PROPS);

const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const field = (n: DesignNode, key: string) => (n as unknown as Record<string, unknown>)[key];
const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * What `props` changes on a copy or a layer inside one, as override keys: a whole property ("fills"), or one part of an
 * object property ("text.content"), so changing a button's label keeps its font following the component.
 */
export function overrideKeys(node: DesignNode, props: Record<string, unknown>): string[] {
  const own = node.source ? NEVER : TOP_OWN;
  const keys: string[] = [];
  for (const [key, value] of Object.entries(props)) {
    if (own.has(key) || !(key in PROPS)) continue;
    const old = field(node, key);
    if (MERGED.has(key) && value && typeof value === "object" && old && typeof old === "object") {
      for (const sub of Object.keys(value)) keys.push(`${key}.${sub}`);
    } else keys.push(key);
  }
  return keys;
}

/**
 * `target` with every property `source` has, except what `target` changed itself and what it keeps as its own.
 * "top": the top of a copy, from its component. "place": a swapped copy inside a copy, from the layer it stands for
 * (only where it sits; its look comes from its own component, so the two never pull against each other).
 */
function follow(target: DesignNode, source: DesignNode, how: "top" | "layer" | "place"): DesignNode {
  const own = how === "top" ? TOP_OWN : NEVER;
  const overrides = new Set(target.overrides ?? []);
  let next: Record<string, unknown> | null = null;
  for (const key of how === "place" ? PLACE : SYNCED) {
    if (own.has(key) || overrides.has(key)) continue;
    const now = field(target, key);
    let want = field(source, key);
    if (MERGED.has(key) && want && typeof want === "object" && now && typeof now === "object") {
      const kept = [...overrides].filter((o) => o.startsWith(`${key}.`)).map((o) => o.slice(key.length + 1));
      if (kept.length) {
        want = { ...(want as object) };
        for (const sub of kept) if (sub in (now as object)) (want as Record<string, unknown>)[sub] = (now as Record<string, unknown>)[sub];
      }
    }
    if (equal(want, now)) continue;
    next ??= { ...target };
    if (want === undefined) delete next[key];
    else next[key] = want;
  }
  return (next as unknown as DesignNode) ?? target;
}

/** A stable id for the layer mirroring `sourceId` inside `holderId`: the same every time, so Ctrl+Y makes the same ids. */
function mirrorId(holderId: string, sourceId: string, nodes: Nodes): string {
  for (let salt = 0; ; salt++) {
    const text = `${holderId}/${sourceId}/${salt}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const id = `n_${h.toString(16).padStart(8, "0")}`;
    if (!nodes[id]) return id;
  }
}

/** The nodes map being brought in step (changed in place); `changed` collects what the current round changed. */
function work(doc: DesignDocument) {
  // Not copied again: the map is the one the command just made with draft(), which nothing else holds yet.
  const nodes: Nodes = doc.nodes;
  let changed = new Set<string>();
  return {
    nodes,
    get changed() {
      return changed;
    },
    newRound: () => (changed = new Set()),
    get: (id: string) => nodes[id],
    set: (node: DesignNode) => {
      nodes[node.id] = node;
      changed.add(node.id);
    },
    remove: (id: string) => {
      for (const n of subtreeOf(nodes, id)) {
        delete nodes[n.id];
        changed.add(n.id);
      }
    },
  };
}
type Work = ReturnType<typeof work>;

/** A copy from its component: its own properties, then its layers. */
function syncCopy(w: Work, id: string) {
  const copy = w.get(id);
  const component = copy && w.get(copy.componentId ?? "");
  if (!copy || !isMainComponent(component)) return;
  const next = follow(copy, component, "top");
  if (next !== copy) w.set(next);
  syncLayers(w, id, component.id);
}

/** The layers of `holderId` (inside a copy) from the layers of `sourceId`: same layers, same order, same values. */
function syncLayers(w: Work, holderId: string, sourceId: string) {
  const holder = w.get(holderId);
  const wanted = w.get(sourceId).children;
  const bySource = new Map<string, string>();
  const spare: string[] = [];
  for (const id of holder.children) {
    const m = w.get(id);
    if (m?.source && wanted.includes(m.source) && !bySource.has(m.source)) bySource.set(m.source, id);
    else spare.push(id);
  }
  const order: string[] = [];
  for (const sid of wanted) {
    const s = w.get(sid);
    let id = bySource.get(sid);
    if (id && w.get(id).type !== s.type) {
      w.remove(id);
      id = undefined;
    }
    if (!id) {
      // A layer with the same name and kind (from another variant, or one replaced in the component): it stays, with
      // what was changed on it, and now mirrors this layer.
      const i = spare.findIndex((x) => w.get(x)?.name === s.name && w.get(x)?.type === s.type);
      if (i >= 0) {
        id = spare.splice(i, 1)[0];
        w.set({ ...w.get(id), source: sid });
      }
    }
    if (id) {
      const m = w.get(id);
      const next = follow(m, s, followsComponent(m) ? "place" : "layer");
      if (next !== m) w.set(next);
    } else {
      id = mirrorId(holderId, sid, w.nodes);
      const fresh = { ...s, id, parent: holderId, children: [], source: sid, locked: false } as DesignNode;
      delete fresh.overrides;
      delete fresh.variant;
      delete fresh.mode;
      w.set(fresh);
    }
    order.push(id);
    if (followsComponent(w.get(id))) syncCopy(w, id);
    else syncLayers(w, id, sid);
  }
  for (const id of spare) w.remove(id);
  const now = w.get(holderId);
  if (!sameIds(now.children, order)) w.set({ ...now, children: order });
}

/**
 * The copies a command reached: the copy a touched layer is in, and every copy of a component a touched layer is in.
 * Removed layers are traced through the document as it was. After the first round only components count: the layers a
 * round changed are in copies that round just brought in step.
 */
function copiesToSync(nodes: Nodes, before: Nodes, touched: Set<string>, changedSoFar: Set<string>, alsoOwnCopy: boolean): string[] {
  const copies = new Set<string>();
  const components = new Set<string>();
  for (const id of touched) {
    for (let at: string | null = id, steps = 0; at && steps < 1000; steps++) {
      const n: DesignNode | undefined = nodes[at] ?? before[at];
      if (!n) break;
      if (alsoOwnCopy && nodes[at] && followsComponent(n)) copies.add(at);
      if (nodes[at] && isMainComponent(n)) {
        components.add(at);
        break;
      }
      at = n.parent;
    }
  }
  if (components.size) {
    const index = carriedIndex(before, nodes, changedSoFar);
    for (const c of components) for (const id of index.get(c) ?? []) copies.add(id);
  }
  return [...copies];
}

// ---------- which copies each component has, kept per nodes map ----------

/**
 * Copies per component (the ones that follow it directly). Finding them by looking at all 20,000 layers takes a few
 * milliseconds, so the answer is kept per nodes map (maps never change once a command returns them) and carried from
 * the map before a command to the map after it, looking only at the layers the command changed.
 */
const COPY_INDEX = new WeakMap<Nodes, Map<string, string[]>>();
const keyOf = (n: DesignNode | undefined) => (n && followsComponent(n) ? (n.componentId ?? null) : null);

function copyIndex(nodes: Nodes): Map<string, string[]> {
  let index = COPY_INDEX.get(nodes);
  if (!index) {
    index = new Map();
    for (const id in nodes) {
      const key = keyOf(nodes[id]);
      if (key) index.set(key, [...(index.get(key) ?? []), id]);
    }
    COPY_INDEX.set(nodes, index);
  }
  return index;
}

/** The index of `after`, from the index of `before` and the ids that differ between them. */
function carriedIndex(before: Nodes, after: Nodes, changed: Iterable<string>): Map<string, string[]> {
  const index = new Map(copyIndex(before));
  for (const id of changed) {
    const was = keyOf(before[id]);
    const now = keyOf(after[id]);
    if (was === now) continue;
    if (was) index.set(was, (index.get(was) ?? []).filter((x) => x !== id));
    if (now) index.set(now, [...(index.get(now) ?? []), id]);
  }
  return index;
}

/** Remembers the index of a map a command just made, when the map before it had one (else it is worked out when needed). */
export function carryCopyIndex(before: Nodes, after: Nodes, changed: Set<string> | undefined) {
  if (before === after || !changed || !COPY_INDEX.has(before)) return;
  COPY_INDEX.set(after, carriedIndex(before, after, changed));
}

/**
 * Brings every copy a command reached in step with its component, in rounds (a copy inside a component reaches that
 * component's copies in the next round). Each copy this changes is saved as it was before the command, and its undo
 * puts it back exactly, overrides included, after the command's own undo.
 */
export function syncCopies(before: DesignDocument, result: CommandResult): CommandResult {
  let touched = result.touched;
  if (!touched?.size) return result;
  let w: Work | null = null;
  const saved: DesignNode[][] = [];
  const savedIds = new Set<string>();
  /** every id that differs from `before` so far: the command's, then each round's */
  const changed = new Set(touched);
  for (let round = 0; touched.size; round++) {
    if (round === 20) throw new DesignError("Komponen saling memuat terlalu dalam; periksa salinan di dalam komponen.");
    const roots = copiesToSync(result.doc.nodes, before.nodes, touched, changed, round === 0);
    if (!roots.length) break;
    w ??= work(result.doc);
    const reached = new Set<string>();
    for (const id of roots) {
      w.newRound();
      syncCopy(w, id);
      if (!w.changed.size) continue;
      for (const c of w.changed) reached.add(c);
      if (before.nodes[id] && !savedIds.has(id)) {
        savedIds.add(id);
        saved.push(subtreeOf(before.nodes, id));
      }
    }
    for (const c of reached) changed.add(c);
    touched = reached;
  }
  carryCopyIndex(before.nodes, result.doc.nodes, changed);
  if (!w) return result;
  const inverse = saved.length
    ? { name: "batch", params: { commands: [result.inverse, ...saved.map((nodes) => ({ name: "copy.put", params: { nodes } }))] } }
    : result.inverse;
  return { doc: result.doc, inverse, command: result.command };
}

// ---------- the rules commands follow around components and copies ----------

/** The copies of this component, anywhere (the ones that follow it directly). */
export function copiesOf(nodes: Nodes, componentId: string): DesignNode[] {
  return (copyIndex(nodes).get(componentId) ?? []).map((id) => nodes[id]);
}

/** Whether component `componentId` holds a copy of `target`, through copies inside copies too (or is `target`). */
function uses(nodes: Nodes, componentId: string, target: string, seen = new Set<string>()): boolean {
  if (componentId === target) return true;
  if (seen.has(componentId)) return false;
  seen.add(componentId);
  return subtreeOf(nodes, componentId).some((n) => n.type === "instance" && !!n.componentId && uses(nodes, n.componentId, target, seen));
}

/** The component a copy is of, checked: it exists, it is a component, and the copy would not end up inside it. */
export function checkCopyOf(nodes: Nodes, componentId: unknown, parentId: string | null) {
  const component = typeof componentId === "string" ? nodes[componentId] : undefined;
  if (!component || !isMainComponent(component)) throw new DesignError(`Komponen "${String(componentId)}" tidak ada di desain ini.`);
  for (let at = parentId; at; at = nodes[at]?.parent ?? null) {
    const holder = nodes[at];
    if (isMainComponent(holder) && uses(nodes, component.id, holder.id)) {
      throw new DesignError(`Salinan "${component.name}" tidak bisa ditaruh di dalam "${holder.name}": sebuah komponen tidak boleh memuat dirinya sendiri.`);
    }
  }
}

/** What may go into `parent`: nothing into a copy, only components into a variant set, no component in a component. */
export function checkHolder(nodes: Nodes, parent: DesignNode, child: Pick<DesignNode, "type"> & { name?: string; id?: string }) {
  if (inCopy(parent)) throw new DesignError(`Lapisan tidak bisa ditambah ke dalam salinan komponen "${parent.name}". Ubah komponennya, atau lepas salinan ini dulu.`);
  if (parent.type === "componentSet" && child.type !== "component") throw new DesignError(`Kumpulan varian "${parent.name}" hanya berisi komponen.`);
  if (child.type === "component" || child.type === "componentSet") {
    for (let at: string | null = parent.id; at; at = nodes[at]?.parent ?? null) {
      if (isMainComponent(nodes[at])) throw new DesignError(`Komponen tidak bisa berada di dalam komponen lain ("${nodes[at].name}"). Taruh salinannya saja.`);
    }
  }
  if (child.id) for (const n of subtreeOf(nodes, child.id)) if (followsComponent(n) && !n.source) checkCopyOf(nodes, n.componentId, parent.id);
}

/** Refuses removing a layer inside a copy, or a component that copies still use. */
export function checkRemovable(nodes: Nodes, node: DesignNode) {
  if (node.source) throw new DesignError(`"${node.name}" ada di dalam salinan komponen: lapisannya tidak bisa dihapus atau dipindah. Sembunyikan saja, ubah komponennya, atau lepas salinan ini dulu.`);
  const inside = new Set(subtreeOf(nodes, node.id).map((n) => n.id));
  for (const id of inside) {
    if (!isMainComponent(nodes[id])) continue;
    const users = copiesOf(nodes, id).filter((c) => !inside.has(c.id));
    if (users.length) throw new DesignError(`Komponen "${nodes[id].name}" masih dipakai ${users.length} salinan. Lepas atau hapus salinannya dulu.`);
  }
}

const without = (node: DesignNode, ...keys: string[]) => {
  const copy = { ...node } as Record<string, unknown>;
  for (const key of keys) delete copy[key];
  return copy as unknown as DesignNode;
};
const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];

// ---------- the commands ----------

export const COPY_COMMANDS: Record<string, CommandSpec> = {
  /**
   * node.convert: a frame becomes a component (Ctrl+Alt+K), a component with no copies becomes a frame again, and a
   * copy becomes a plain frame cut loose from its component (Ctrl+Alt+B), keeping how it looks.
   */
  "node.convert": {
    label: "Ubah jenis objek",
    run(doc, params) {
      const node = typeof params.id === "string" ? doc.nodes[params.id] : undefined;
      if (!node) throw new DesignError(`Objek "${String(params.id)}" tidak ada di desain ini.`);
      const d = draft(doc);
      const done = (inverse: CommandResult["inverse"]) => ({ doc: d.done(), inverse, command: { name: "node.convert", params: { id: node.id, to: params.to } }, touched: d.touched });
      if (params.to === "component") {
        if (node.type !== "frame" || node.source) throw new DesignError(`Hanya bingkai yang bisa dijadikan komponen; "${node.name}" adalah ${node.type}${node.source ? " di dalam salinan" : ""}.`);
        const parent = doc.nodes[node.parent ?? ""];
        if (parent) checkHolder(doc.nodes, parent, { type: "component" });
        const inner = subtreeOf(doc.nodes, node.id).slice(1).find((n) => isMainComponent(n) || n.type === "componentSet");
        if (inner) throw new DesignError(`"${node.name}" berisi komponen "${inner.name}"; komponen tidak bisa berada di dalam komponen lain.`);
        d.set({ ...node, type: "component" });
        return done({ name: "node.convert", params: { id: node.id, to: "frame" } });
      }
      if (params.to === "frame" && isMainComponent(node)) {
        if (doc.nodes[node.parent ?? ""]?.type === "componentSet") throw new DesignError(`"${node.name}" ada di kumpulan varian; keluarkan dulu dari kumpulannya.`);
        const users = copiesOf(doc.nodes, node.id);
        if (users.length) throw new DesignError(`Komponen "${node.name}" masih dipakai ${users.length} salinan. Lepas atau hapus salinannya dulu.`);
        d.set({ ...without(node, "variant"), type: "frame" });
        return done({ name: "node.convert", params: { id: node.id, to: "component" } });
      }
      if (params.to === "frame" && node.type === "instance") {
        if (node.source) throw new DesignError(`"${node.name}" ada di dalam salinan lain; lepas salinan luarnya dulu.`);
        const old = subtreeOf(doc.nodes, node.id);
        d.set({ ...without(node, "componentId", "overrides"), type: "frame" });
        // Layers from the component become plain layers. A copy inside it stays a copy of its own component: its
        // layers now mirror that component directly (one step up), keeping every change made at either level.
        const loose = (id: string) => {
          const n = doc.nodes[id];
          if (n.type === "instance") {
            const inner = followsComponent(n) ? null : doc.nodes[n.source ?? ""];
            const overrides = union(n.overrides, inner?.overrides).filter((k) => k !== "componentId");
            d.set({ ...without(n, "source", "overrides"), ...(overrides.length ? { overrides } : {}) });
            if (inner) for (const child of n.children) stepUp(child);
            return;
          }
          d.set(without(n, "source", "overrides"));
          for (const child of n.children) loose(child);
        };
        const stepUp = (id: string) => {
          const n = doc.nodes[id];
          const via = doc.nodes[n.source ?? ""];
          const overrides = union(n.overrides, via?.overrides);
          d.set({ ...n, source: via?.source ?? n.source, ...(overrides.length ? { overrides } : {}) });
          if (!followsComponent(n)) for (const child of n.children) stepUp(child);
        };
        for (const child of node.children) loose(child);
        return done({ name: "copy.put", params: { nodes: old } });
      }
      throw new DesignError(`"${node.name}" (${node.type}) tidak bisa diubah menjadi ${String(params.to)}. Pilihan: bingkai → component, komponen atau salinan → frame.`);
    },
  },

  /** instance.reset: a copy (or one layer inside it, with what is inside that) forgets its changes and looks like its component again. */
  "instance.reset": {
    label: "Atur ulang salinan",
    run(doc, params) {
      const node = typeof params.id === "string" ? doc.nodes[params.id] : undefined;
      if (!node || !inCopy(node)) throw new DesignError(`"${String(params.id)}" bukan salinan komponen atau lapisan di dalamnya.`);
      const old = subtreeOf(doc.nodes, node.id);
      const d = draft(doc);
      for (const n of old) if (n.overrides) d.set(without(n, "overrides"));
      return { doc: d.done(), inverse: { name: "copy.put", params: { nodes: old } }, command: { name: "instance.reset", params: { id: node.id } }, touched: d.touched };
    },
  },

  /** copy.put puts a node and everything inside it back exactly as given: how a copy is restored by Ctrl+Z. */
  "copy.put": {
    label: "Kembalikan salinan",
    raw: true,
    run(doc, params) {
      const nodes = Array.isArray(params.nodes) ? (params.nodes as DesignNode[]) : [];
      const top = nodes[0];
      if (!top || !doc.nodes[top.id]) throw new DesignError("Salinan yang mau dikembalikan tidak ada di desain ini.");
      const old = subtreeOf(doc.nodes, top.id);
      const d = draft(doc);
      for (const n of old) d.remove(n.id);
      for (const n of nodes) d.set(n);
      return { doc: d.done(), inverse: { name: "copy.put", params: { nodes: old } }, command: { name: "copy.put", params }, touched: d.touched };
    },
  },
};
