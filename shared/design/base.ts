// What every command module shares: the command shapes, the refusal type, and the copy-on-write draft. Kept apart from
// commands.ts so the modules that add commands (copies, variables) can use them without importing each other.
import type { DesignDocument, DesignNode } from "./model.ts";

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
  /** ids of the nodes this command set or removed: runCommand keeps component copies in step with them */
  touched?: Set<string>;
}

export interface CommandSpec {
  /** what the palette and the history show, in Indonesian */
  label: string;
  run: (doc: DesignDocument, params: Record<string, unknown>) => CommandResult;
  /** true: runCommand does not bring copies in step afterwards (the command does, or must not) */
  raw?: boolean;
}

/** A refusal the user or the AI can act on: a command, parameter or document that is not right. */
export class DesignError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DesignError";
  }
}

/** Copy-on-write: the nodes map is copied once per command, and only the nodes a command touches are new objects. */
export function draft(doc: DesignDocument) {
  const nodes = { ...doc.nodes };
  let pages = doc.pages;
  const touched = new Set<string>();
  return {
    nodes,
    touched,
    get: (id: string) => nodes[id],
    set: (node: DesignNode) => {
      nodes[node.id] = node;
      touched.add(node.id);
    },
    remove: (id: string) => {
      delete nodes[id];
      touched.add(id);
    },
    setPages: (next: string[]) => {
      pages = next;
    },
    done: (): DesignDocument => ({ ...doc, pages, nodes }),
  };
}

/** A node and everything inside it, the node first. */
export function subtreeOf(nodes: Record<string, DesignNode>, id: string): DesignNode[] {
  const out: DesignNode[] = [];
  const walk = (at: string) => {
    const node = nodes[at];
    if (!node) return;
    out.push(node);
    for (const child of node.children) walk(child);
  };
  walk(id);
  return out;
}

/**
 * Ids end up in CSS custom properties, HTML and SVG, and a design can come from someone else, so an id is only letters,
 * digits and underscores.
 */
export const SAFE_ID = /^[A-Za-z0-9_]{1,80}$/;
/** The id, or a refusal when it is not a safe one. */
export function safeId(id: string): string {
  if (!SAFE_ID.test(id)) throw new DesignError(`Id "${id.slice(0, 40)}" hanya boleh berisi huruf, angka, dan garis bawah.`);
  return id;
}
