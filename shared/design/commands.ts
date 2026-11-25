// The one list of commands (the heart of FigCraft's way of working): every change to a design is a command, run the
// same way by the user's hands, the Ctrl+K palette and the AI. Each command checks its parameters, makes a new
// document without touching the old one, and returns the command that undoes it.
import { DesignError, draft, safeId, type Command, type CommandResult, type CommandSpec } from "./base.ts";
import { carryCopyIndex, checkCopyOf, checkHolder, checkRemovable, COPY_COMMANDS, inCopy, overrideKeys, syncCopies } from "./instances.ts";
import { CONTAINERS, defaultNode, newNodeId, type DesignDocument, type DesignNode, type NodeType } from "./model.ts";
import { applyProps } from "./props.ts";
import { interactionProblem } from "./prototype.ts";
import { bindingsReplacedBy, linkProblem, VARIABLE_COMMANDS, writtenValue } from "./variables.ts";

export { DesignError, type Command, type CommandResult };

/** Refuses a node whose bindings or mode point at variables or modes the design does not have. */
/**
 * Refuses a node whose bindings or mode point at variables or modes the design does not have. Prototype links are
 * checked only when they are being set (`changed`): a link whose screen was deleted later is just broken, and must not
 * stop other edits to that layer.
 */
const checkLinks = (doc: DesignDocument, node: DesignNode, changed?: Record<string, unknown>) => {
  const linksChanged = !changed || "interactions" in changed || "flowStart" in changed;
  const problem = linkProblem(doc, node) ?? (linksChanged ? interactionProblem(doc, node) : null);
  if (problem) throw new DesignError(`"${node.name}": ${problem}.`);
};

const nodeOf = (doc: DesignDocument, id: unknown, what = "Objek"): DesignNode => {
  const node = typeof id === "string" ? doc.nodes[id] : undefined;
  if (!node) throw new DesignError(`${what} "${String(id)}" tidak ada di desain ini.`);
  return node;
};

const TYPES: NodeType[] = ["page", "screen", "frame", "rect", "ellipse", "text", "image", "icon", "component", "instance", "componentSet"];
/** What a page holds directly; everything else sits inside one of these. */
const ON_PAGE: NodeType[] = ["screen", "frame", "component", "componentSet"];

const insertAt = (list: string[], id: string, index: unknown) => {
  const at = typeof index === "number" && Number.isInteger(index) && index >= 0 && index <= list.length ? index : list.length;
  return [...list.slice(0, at), id, ...list.slice(at)];
};

export const COMMANDS: Record<string, CommandSpec> = {
  "node.create": {
    label: "Buat objek",
    run(doc, params) {
      const type = params.type as NodeType;
      if (!TYPES.includes(type)) throw new DesignError(`Jenis objek "${String(params.type)}" tidak dikenal. Pilihan: ${TYPES.join(", ")}.`);
      const id = typeof params.id === "string" && params.id ? safeId(params.id) : newNodeId(doc.nodes);
      if (doc.nodes[id]) throw new DesignError(`Id "${id}" sudah dipakai.`);
      const d = draft(doc);
      /** The new node: BWA's defaults for its type, then the given properties, checked like node.update. */
      const made = (parentId: string | null) => {
        try {
          return applyProps(defaultNode(type, id, parentId), (params.props ?? {}) as Record<string, unknown>);
        } catch (err) {
          throw new DesignError(`${type} baru: ${(err as Error).message}.`);
        }
      };
      if (type === "page") {
        d.set(made(null));
        d.setPages(insertAt(doc.pages, id, params.index));
      } else {
        const parent = nodeOf(doc, params.parent, "Induk");
        checkHolder(doc.nodes, parent, { type });
        if (!CONTAINERS.includes(parent.type)) throw new DesignError(`"${parent.name}" (${parent.type}) tidak bisa berisi objek lain.`);
        if (parent.type === "page" && !ON_PAGE.includes(type)) {
          throw new DesignError(`Halaman hanya berisi layar, bingkai, komponen, atau kumpulan varian; ${type} harus di dalam salah satunya.`);
        }
        let node = made(parent.id);
        if (type === "instance") {
          // A copy starts as its component (runCommand fills it in); what was given besides where it goes is its own.
          checkCopyOf(doc.nodes, node.componentId, parent.id);
          const own = overrideKeys(node, (params.props ?? {}) as Record<string, unknown>);
          if (own.length) node = { ...node, overrides: own };
        }
        checkLinks(doc, node);
        d.set(node);
        d.set({ ...parent, children: insertAt(parent.children, id, params.index) });
      }
      return { doc: d.done(), inverse: { name: "node.delete", params: { id } }, command: { name: "node.create", params: { ...params, id } }, touched: d.touched };
    },
  },
  "node.delete": {
    label: "Hapus objek",
    run(doc, params) {
      const node = nodeOf(doc, params.id);
      checkRemovable(doc.nodes, node);
      const d = draft(doc);
      const gone: string[] = [];
      const collect = (id: string) => {
        gone.push(id);
        for (const child of doc.nodes[id].children) collect(child);
      };
      collect(node.id);
      for (const id of gone) d.remove(id);
      let index: number;
      if (node.parent === null) {
        index = doc.pages.indexOf(node.id);
        d.setPages(doc.pages.filter((p) => p !== node.id));
      } else {
        const parent = doc.nodes[node.parent];
        index = parent.children.indexOf(node.id);
        d.set({ ...parent, children: parent.children.filter((c) => c !== node.id) });
      }
      return {
        doc: d.done(),
        inverse: { name: "node.restore", params: { nodes: gone.map((id) => doc.nodes[id]), index } },
        command: { name: "node.delete", params: { id: node.id } },
        touched: d.touched,
      };
    },
  },
};

/**
 * node.restore puts back what node.delete removed: the nodes as they were (the first is the top one), at its old place
 * among its parent's children (or among the pages). It is the undo of node.delete, and is undone by node.delete.
 */
COMMANDS["node.restore"] = {
  label: "Kembalikan objek",
  run(doc, params) {
    const nodes = Array.isArray(params.nodes) ? (params.nodes as DesignNode[]) : [];
    const top = nodes[0];
    if (!top || typeof top.id !== "string") throw new DesignError("Tidak ada objek untuk dikembalikan.");
    for (const node of nodes) if (doc.nodes[safeId(String(node.id))]) throw new DesignError(`Id "${node.id}" sudah dipakai.`);
    const d = draft(doc);
    for (const node of nodes) d.set(node);
    if (top.parent === null) {
      d.setPages(insertAt(doc.pages, top.id, params.index));
    } else {
      const parent = nodeOf(doc, top.parent, "Induk");
      d.set({ ...parent, children: insertAt(parent.children, top.id, params.index) });
    }
    return { doc: d.done(), inverse: { name: "node.delete", params: { id: top.id } }, command: { name: "node.restore", params }, touched: d.touched };
  },
};

/**
 * node.move puts a node under another parent, or at another place among the same parent's children (`index` counts
 * the parent's children without the moved node). Pages only move among the pages.
 */
COMMANDS["node.move"] = {
  label: "Pindahkan objek",
  run(doc, params) {
    const node = nodeOf(doc, params.id);
    const d = draft(doc);
    if (node.type === "page") {
      if (params.parent !== null && params.parent !== undefined) throw new DesignError("Halaman tidak bisa dipindah ke dalam objek lain; halaman hanya bisa diurutkan.");
      const from = doc.pages.indexOf(node.id);
      d.setPages(insertAt(doc.pages.filter((p) => p !== node.id), node.id, params.index));
      return { doc: d.done(), inverse: { name: "node.move", params: { id: node.id, parent: null, index: from } }, command: { name: "node.move", params } };
    }
    if (node.source) checkRemovable(doc.nodes, node);
    const target = nodeOf(doc, params.parent, "Induk");
    if (target.id !== node.parent) checkHolder(doc.nodes, target, node);
    if (!CONTAINERS.includes(target.type)) throw new DesignError(`"${target.name}" (${target.type}) tidak bisa berisi objek lain.`);
    if (target.type === "page" && !ON_PAGE.includes(node.type)) {
      throw new DesignError(`Halaman hanya berisi layar, bingkai, komponen, atau kumpulan varian; ${node.type} harus di dalam salah satunya.`);
    }
    for (let up: string | null = target.id; up; up = doc.nodes[up].parent) {
      if (up === node.id) throw new DesignError(`"${node.name}" tidak bisa dipindah ke dalam dirinya sendiri atau ke dalam isinya.`);
    }
    const oldParent = doc.nodes[node.parent as string];
    const from = oldParent.children.indexOf(node.id);
    const without = oldParent.children.filter((c) => c !== node.id);
    if (oldParent.id === target.id) {
      d.set({ ...oldParent, children: insertAt(without, node.id, params.index) });
    } else {
      d.set({ ...oldParent, children: without });
      d.set({ ...target, children: insertAt(target.children, node.id, params.index) });
      d.set({ ...node, parent: target.id });
    }
    return {
      doc: d.done(),
      inverse: { name: "node.move", params: { id: node.id, parent: oldParent.id, index: from } },
      command: { name: "node.move", params },
      touched: d.touched,
    };
  },
};

/**
 * node.duplicate copies a node and everything inside it, with new ids, right after the original. The completed
 * command carries the old-to-new id map, so running it again (Ctrl+Y) makes the very same ids.
 */
COMMANDS["node.duplicate"] = {
  label: "Gandakan objek",
  run(doc, params) {
    const node = nodeOf(doc, params.id);
    if (node.source) throw new DesignError(`"${node.name}" ada di dalam salinan komponen dan tidak bisa digandakan sendiri; gandakan salinannya, atau ubah komponennya.`);
    const given = (params.ids && typeof params.ids === "object" ? params.ids : {}) as Record<string, string>;
    const ids: Record<string, string> = {};
    // Inherits the document's ids instead of copying 20,000 keys: `in` and lookups see both, new ids land on top.
    const taken: Record<string, unknown> = Object.create(doc.nodes);
    const order: string[] = [];
    const collect = (id: string) => {
      order.push(id);
      const fresh = typeof given[id] === "string" && !taken[given[id]] ? safeId(given[id]) : newNodeId(taken);
      ids[id] = fresh;
      taken[fresh] = true;
      for (const child of doc.nodes[id].children) collect(child);
    };
    collect(node.id);
    const d = draft(doc);
    for (const id of order) {
      const source = doc.nodes[id];
      d.set({ ...source, id: ids[id], parent: id === node.id ? source.parent : ids[source.parent as string], children: source.children.map((c) => ids[c]) });
    }
    const copyId = ids[node.id];
    if (node.parent === null) {
      d.setPages(insertAt(doc.pages, copyId, doc.pages.indexOf(node.id) + 1));
    } else {
      const parent = doc.nodes[node.parent];
      d.set({ ...parent, children: insertAt(parent.children, copyId, parent.children.indexOf(node.id) + 1) });
    }
    return {
      doc: d.done(),
      inverse: { name: "node.delete", params: { id: copyId } },
      command: { name: "node.duplicate", params: { id: node.id, ids } },
      touched: d.touched,
    };
  },
};

/**
 * node.update changes properties of one node. Its undo puts the old values back as they were (replace). On a copy or
 * a layer inside one, what it changes is remembered as overrides, so later changes to the component do not undo it.
 */
COMMANDS["node.update"] = {
  label: "Ubah properti",
  run(doc, params) {
    const node = nodeOf(doc, params.id);
    const props = { ...((params.props ?? {}) as Record<string, unknown>) };
    const replace = params.replace === true;
    // Only an undo sets overrides directly (back to what they were); [] means none.
    const givenOverrides = replace && Array.isArray(props.overrides) ? (props.overrides as string[]) : null;
    if (replace) delete props.overrides;
    // A colour, corner or gap set by hand cuts that property loose from its variable (unless bindings are sent too).
    if (!replace && !("bindings" in props)) {
      const freed = bindingsReplacedBy(node, props);
      if (freed.length) props.bindings = Object.fromEntries(Object.entries(node.bindings ?? {}).filter(([path]) => !freed.includes(path)));
    }
    let next: DesignNode;
    try {
      next = applyProps(node, props, replace);
    } catch (err) {
      throw new DesignError(`"${node.name}": ${(err as Error).message}.`);
    }
    if (next.bindings && !Object.keys(next.bindings).length) delete next.bindings;
    checkLinks(doc, next, props);
    if ("componentId" in props) checkCopyOf(doc.nodes, props.componentId, node.parent);
    if ("variant" in props && props.variant !== undefined && doc.nodes[node.parent ?? ""]?.type !== "componentSet") {
      throw new DesignError(`"${node.name}": nilai varian hanya untuk komponen di dalam kumpulan varian. Gabungkan dulu komponennya sebagai varian.`);
    }
    const added = inCopy(node) && !replace ? overrideKeys(node, props).filter((k) => !node.overrides?.includes(k)) : [];
    const overrides = givenOverrides ?? (added.length ? [...(node.overrides ?? []), ...added] : node.overrides);
    if (overrides !== node.overrides) {
      if (overrides?.length) next = { ...next, overrides };
      else delete (next as Partial<DesignNode>).overrides;
    }
    const old: Record<string, unknown> = Object.fromEntries(Object.keys(props).map((key) => [key, (node as unknown as Record<string, unknown>)[key]]));
    if (overrides !== node.overrides) old.overrides = node.overrides ?? [];
    const d = draft(doc);
    d.set(next);
    return {
      doc: d.done(),
      inverse: { name: "node.update", params: { id: node.id, props: old, replace: true } },
      command: { name: "node.update", params },
      touched: d.touched,
    };
  },
};

/**
 * batch runs several commands as one step: one Ctrl+Z undoes them all, newest first. A step that fails refuses the
 * whole batch (the document only ever changes as a whole), naming the step.
 */
COMMANDS.batch = {
  label: "Beberapa perubahan",
  // Each step brings the copies in step itself (it runs through runCommand).
  raw: true,
  run(doc, params) {
    const commands = Array.isArray(params.commands) ? (params.commands as Command[]) : [];
    if (!commands.length) throw new DesignError("batch butuh daftar perintah.");
    let current = doc;
    const inverses: Command[] = [];
    const completed: Command[] = [];
    for (const [i, command] of commands.entries()) {
      try {
        const result = runCommand(current, command);
        current = result.doc;
        inverses.unshift(result.inverse);
        completed.push(result.command);
      } catch (err) {
        throw new DesignError(`batch langkah ${i + 1} (${String(command?.name)}): ${(err as Error).message}`);
      }
    }
    return { doc: current, inverse: { name: "batch", params: { commands: inverses } }, command: { name: "batch", params: { commands: completed } } };
  },
};

Object.assign(COMMANDS, COPY_COMMANDS, VARIABLE_COMMANDS);

/**
 * variable.delete removes a variable. Every layer tied to it keeps how it looks: the variable's first-mode value is
 * written into it and the tie is cut. Copies that follow their component get this through the component.
 */
COMMANDS["variable.delete"] = {
  label: "Hapus variabel",
  raw: true,
  run(doc, params) {
    const variable = typeof params.id === "string" ? doc.variables[params.id] : undefined;
    if (!variable) throw new DesignError(`Variabel "${String(params.id)}" tidak ada di desain ini.`);
    const steps: Command[] = [];
    for (const node of Object.values(doc.nodes)) {
      const paths = Object.entries(node.bindings ?? {}).filter(([, id]) => id === variable.id).map(([path]) => path);
      // A copy layer whose ties came from its component changes with the component.
      if (!paths.length || (inCopy(node) && !node.overrides?.includes("bindings"))) continue;
      let props: Record<string, unknown> = {};
      for (const path of paths) props = { ...props, ...writtenValue({ ...node, ...props } as DesignNode, path, variable, doc.modes[0].id) };
      const rest = Object.fromEntries(Object.entries(node.bindings ?? {}).filter(([, id]) => id !== variable.id));
      steps.push(update(node.id, { ...props, bindings: rest }));
    }
    const { [variable.id]: _gone, ...variables } = doc.variables;
    steps.push({ name: "variables.put", params: { modes: doc.modes, variables } });
    return asOne(doc, steps, { name: "variable.delete", params: { id: variable.id } });
  },
};

/** mode.delete removes a mode and its values; screens that showed it show the first mode again. */
COMMANDS["mode.delete"] = {
  label: "Hapus mode",
  raw: true,
  run(doc, params) {
    const mode = doc.modes.find((m) => m.id === params.id);
    if (!mode) throw new DesignError(`Mode "${String(params.id)}" tidak ada di desain ini.`);
    if (doc.modes.length === 1) throw new DesignError(`Mode "${mode.name}" adalah satu-satunya mode; desain butuh paling sedikit satu.`);
    const steps: Command[] = Object.values(doc.nodes)
      .filter((n) => n.mode === mode.id)
      .map((n) => ({ name: "node.update", params: { id: n.id, props: { mode: undefined }, replace: true } }));
    const variables = Object.fromEntries(
      Object.values(doc.variables).map((v) => {
        const { [mode.id]: _gone, ...values } = v.values;
        return [v.id, { ...v, values }];
      }),
    );
    steps.push({ name: "variables.put", params: { modes: doc.modes.filter((m) => m.id !== mode.id), variables } });
    return asOne(doc, steps, { name: "mode.delete", params: { id: mode.id } });
  },
};

/** Runs steps as one batch, but answers as `command` (so Ctrl+Y runs this command again, with the same ids). */
const asOne = (doc: DesignDocument, steps: Command[], command: Command): CommandResult => {
  const result = COMMANDS.batch.run(doc, { commands: steps });
  return { ...result, command };
};

/**
 * variant.combine puts components into one variant set (Figma's "Combine as variants"), where it stood on the canvas.
 * The set lays its variants out itself (a column that hugs them), so it always wraps them, whatever size they grow to.
 * Each gets a starting variant value from its name.
 */
const SET_LAYOUT = { mode: "column", gap: 16, padding: [16, 16, 16, 16], align: "start", justify: "start", wrap: false };
COMMANDS["variant.combine"] = {
  label: "Gabungkan sebagai varian",
  raw: true,
  run(doc, params) {
    const ids = Array.isArray(params.ids) ? (params.ids as unknown[]).filter((id): id is string => typeof id === "string") : [];
    const parts = ids.map((id) => nodeOf(doc, id, "Komponen"));
    if (!parts.length) throw new DesignError("Pilih satu atau beberapa komponen untuk digabungkan sebagai varian.");
    const parentId = parts[0].parent;
    for (const p of parts) {
      if (p.type !== "component" || p.source) throw new DesignError(`"${p.name}" bukan komponen; jadikan komponen dulu (Ctrl+Alt+K).`);
      if (p.parent !== parentId) throw new DesignError("Komponen yang digabungkan harus berada di tempat yang sama (induk yang sama).");
      if (doc.nodes[p.parent ?? ""]?.type === "componentSet") throw new DesignError(`"${p.name}" sudah ada di kumpulan varian.`);
    }
    const parent = nodeOf(doc, parentId, "Induk");
    const id = typeof params.id === "string" && params.id ? safeId(params.id) : newNodeId(doc.nodes);
    const PAD = 16;
    const left = Math.min(...parts.map((p) => p.x)) - PAD;
    const top = Math.min(...parts.map((p) => p.y)) - PAD;
    const right = Math.max(...parts.map((p) => p.x + p.width)) + PAD;
    const bottom = Math.max(...parts.map((p) => p.y + p.height)) + PAD;
    const name = typeof params.name === "string" && params.name.trim() ? params.name.trim() : commonStart(parts.map((p) => p.name));
    // "Tombol sekunder" in the set "Tombol" is the variant "Sekunder"; a name that is just the set's stays whole.
    const valueOf = (partName: string) => {
      const rest = partName.toLowerCase().startsWith(`${name.toLowerCase()} `) ? partName.slice(name.length).trim() : "";
      return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : partName;
    };
    const steps: Command[] = [
      { name: "node.create", params: { type: "componentSet", parent: parent.id, id, index: Math.min(...parts.map((p) => parent.children.indexOf(p.id))), props: { name, x: left, y: top, width: right - left, height: bottom - top, layout: SET_LAYOUT, sizing: { horizontal: "hug", vertical: "hug" } } } },
      ...parts.map((p) => ({ name: "node.move", params: { id: p.id, parent: id } })),
      ...parts.map((p) => update(p.id, { x: p.x - left, y: p.y - top, variant: p.variant ?? { Varian: valueOf(p.name) } })),
    ];
    return asOne(doc, steps, { name: "variant.combine", params: { ...params, ids, id } });
  },
};

const update = (id: string, props: Record<string, unknown>): Command => ({ name: "node.update", params: { id, props } });

/** The words every name starts with ("Lencana lunas", "Lencana belum" → "Lencana"), or the first name when none. */
function commonStart(names: string[]): string {
  const words = names.map((n) => n.trim().split(/\s+/));
  const common: string[] = [];
  for (let i = 0; words.every((w) => w[i] !== undefined && w[i].toLowerCase() === words[0][i].toLowerCase()); i++) common.push(words[0][i]);
  return common.join(" ") || names[0];
}

/**
 * instance.variant switches a copy to another variant of its set: the one with the given values (and as many of its
 * other current values as possible). Changes made on the copy stay where the layers share a name.
 */
COMMANDS["instance.variant"] = {
  label: "Ganti varian",
  run(doc, params) {
    const copy = nodeOf(doc, params.id, "Salinan");
    const current = doc.nodes[copy.componentId ?? ""];
    const set = doc.nodes[current?.parent ?? ""];
    if (copy.type !== "instance" || set?.type !== "componentSet") throw new DesignError(`"${copy.name}" bukan salinan dari komponen yang punya varian.`);
    const values = (params.values && typeof params.values === "object" ? params.values : {}) as Record<string, string>;
    const want = { ...(current.variant ?? {}), ...values };
    const options = set.children.map((id) => doc.nodes[id]).filter((n) => n?.type === "component");
    const matches = (n: DesignNode, wanted: Record<string, string>) => Object.entries(wanted).filter(([k, v]) => n.variant?.[k] === v).length;
    const fitting = options.filter((n) => matches(n, values) === Object.keys(values).length);
    if (!fitting.length) {
      const asked = Object.entries(values).map(([k, v]) => `${k}=${v}`).join(", ");
      throw new DesignError(`Tidak ada varian "${set.name}" dengan ${asked || "nilai itu"}.`);
    }
    const target = fitting.reduce((best, n) => (matches(n, want) > matches(best, want) ? n : best));
    const result = COMMANDS["node.update"].run(doc, { id: copy.id, props: { componentId: target.id } });
    return { ...result, command: { name: "instance.variant", params: { id: copy.id, values } } };
  },
};

/**
 * Runs one command: a new document, its undo, and the command as it ran. Refuses with a DesignError. Afterwards every
 * component copy the command reached is brought in step with its component (instances.ts).
 */
export function runCommand(doc: DesignDocument, command: Command): CommandResult {
  const spec = COMMANDS[command?.name];
  if (!spec) throw new DesignError(`Perintah "${String(command?.name)}" tidak dikenal.`);
  const result = spec.run(doc, command.params ?? {});
  if (spec.raw) carryCopyIndex(doc.nodes, result.doc.nodes, result.touched);
  const { touched: _touched, ...plain } = spec.raw ? result : syncCopies(doc, result);
  return plain;
}
