// The one list of commands (the heart of FigCraft's way of working): every change to a design is a command, run the
// same way by the user's hands, the Ctrl+K palette and the AI. Each command checks its parameters, makes a new
// document without touching the old one, and returns the command that undoes it.
import { CONTAINERS, defaultNode, newNodeId, type DesignDocument, type DesignNode, type NodeType } from "./model.ts";
import { applyProps } from "./props.ts";

export interface Command {
  name: string;
  params: Record<string, unknown>;
}

export interface CommandResult {
  doc: DesignDocument;
  /** the command that undoes this one */
  inverse: Command;
  /** this command with everything it chose filled in (e.g. a new id), so running it again gives the same document */
  command: Command;
}

/** A refusal the user or the AI can act on: a command, parameter or document that is not right. */
export class DesignError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DesignError";
  }
}

interface CommandSpec {
  /** what the palette and the history show, in Indonesian */
  label: string;
  run: (doc: DesignDocument, params: Record<string, unknown>) => CommandResult;
}

/** Copy-on-write: the nodes map is copied once per command, and only the nodes a command touches are new objects. */
function draft(doc: DesignDocument) {
  const nodes = { ...doc.nodes };
  let pages = doc.pages;
  return {
    nodes,
    get: (id: string) => nodes[id],
    set: (node: DesignNode) => {
      nodes[node.id] = node;
    },
    remove: (id: string) => {
      delete nodes[id];
    },
    setPages: (next: string[]) => {
      pages = next;
    },
    done: (): DesignDocument => ({ ...doc, pages, nodes }),
  };
}

const nodeOf = (doc: DesignDocument, id: unknown, what = "Objek"): DesignNode => {
  const node = typeof id === "string" ? doc.nodes[id] : undefined;
  if (!node) throw new DesignError(`${what} "${String(id)}" tidak ada di desain ini.`);
  return node;
};

const TYPES: NodeType[] = ["page", "screen", "frame", "rect", "ellipse", "text", "image", "icon", "component", "instance"];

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
      const id = typeof params.id === "string" && params.id ? params.id : newNodeId(doc.nodes);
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
        if (!CONTAINERS.includes(parent.type)) throw new DesignError(`"${parent.name}" (${parent.type}) tidak bisa berisi objek lain.`);
        if (parent.type === "page" && type !== "screen" && type !== "frame" && type !== "component") {
          throw new DesignError(`Halaman hanya berisi layar, bingkai, atau komponen; ${type} harus di dalam salah satunya.`);
        }
        d.set(made(parent.id));
        d.set({ ...parent, children: insertAt(parent.children, id, params.index) });
      }
      return { doc: d.done(), inverse: { name: "node.delete", params: { id } }, command: { name: "node.create", params: { ...params, id } } };
    },
  },
  "node.delete": {
    label: "Hapus objek",
    run(doc, params) {
      const node = nodeOf(doc, params.id);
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
    for (const node of nodes) if (doc.nodes[node.id]) throw new DesignError(`Id "${node.id}" sudah dipakai.`);
    const d = draft(doc);
    for (const node of nodes) d.set(node);
    if (top.parent === null) {
      d.setPages(insertAt(doc.pages, top.id, params.index));
    } else {
      const parent = nodeOf(doc, top.parent, "Induk");
      d.set({ ...parent, children: insertAt(parent.children, top.id, params.index) });
    }
    return { doc: d.done(), inverse: { name: "node.delete", params: { id: top.id } }, command: { name: "node.restore", params } };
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
    const target = nodeOf(doc, params.parent, "Induk");
    if (!CONTAINERS.includes(target.type)) throw new DesignError(`"${target.name}" (${target.type}) tidak bisa berisi objek lain.`);
    if (target.type === "page" && !["screen", "frame", "component"].includes(node.type)) {
      throw new DesignError(`Halaman hanya berisi layar, bingkai, atau komponen; ${node.type} harus di dalam salah satunya.`);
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
    const given = (params.ids && typeof params.ids === "object" ? params.ids : {}) as Record<string, string>;
    const ids: Record<string, string> = {};
    // Inherits the document's ids instead of copying 20,000 keys: `in` and lookups see both, new ids land on top.
    const taken: Record<string, unknown> = Object.create(doc.nodes);
    const order: string[] = [];
    const collect = (id: string) => {
      order.push(id);
      const fresh = typeof given[id] === "string" && !taken[given[id]] ? given[id] : newNodeId(taken);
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
    };
  },
};

/** node.update changes properties of one node. Its undo puts the old values back as they were (replace). */
COMMANDS["node.update"] = {
  label: "Ubah properti",
  run(doc, params) {
    const node = nodeOf(doc, params.id);
    const props = (params.props ?? {}) as Record<string, unknown>;
    let next: DesignNode;
    try {
      next = applyProps(node, props, params.replace === true);
    } catch (err) {
      throw new DesignError(`"${node.name}": ${(err as Error).message}.`);
    }
    const old = Object.fromEntries(Object.keys(props).map((key) => [key, (node as unknown as Record<string, unknown>)[key]]));
    const d = draft(doc);
    d.set(next);
    return {
      doc: d.done(),
      inverse: { name: "node.update", params: { id: node.id, props: old, replace: true } },
      command: { name: "node.update", params },
    };
  },
};

/**
 * batch runs several commands as one step: one Ctrl+Z undoes them all, newest first. A step that fails refuses the
 * whole batch (the document only ever changes as a whole), naming the step.
 */
COMMANDS.batch = {
  label: "Beberapa perubahan",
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

/** Runs one command: a new document, its undo, and the command as it ran. Refuses with a DesignError. */
export function runCommand(doc: DesignDocument, command: Command): CommandResult {
  const spec = COMMANDS[command?.name];
  if (!spec) throw new DesignError(`Perintah "${String(command?.name)}" tidak dikenal.`);
  return spec.run(doc, command.params ?? {});
}
