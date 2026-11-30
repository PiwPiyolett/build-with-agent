// Undo and redo (Ctrl+Z, Ctrl+Y) on top of runCommand: each step keeps the command as it ran and its inverse, so
// undoing runs the inverse and redoing runs the completed command again (with the same ids).
import { COMMANDS, runCommand, type Command } from "./commands.ts";
import type { DesignDocument } from "./model.ts";

interface Step {
  command: Command;
  inverse: Command;
}

export interface History {
  readonly doc: DesignDocument;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** the label of what Ctrl+Z would undo, e.g. "Ubah properti"; "" when there is nothing */
  readonly undoLabel: string;
  readonly redoLabel: string;
  /** runs a command and records it; a refused command throws and leaves the document and history as they were */
  run(command: Command): DesignDocument;
  /** false when there is nothing to undo */
  undo(): boolean;
  redo(): boolean;
}

const labelOf = (step: Step | undefined) => (step ? (COMMANDS[step.command.name]?.label ?? step.command.name) : "");

export function createHistory(start: DesignDocument, opts: { limit?: number } = {}): History {
  const limit = opts.limit ?? 200;
  let doc = start;
  const past: Step[] = [];
  let future: Step[] = [];
  return {
    get doc() {
      return doc;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
    get undoLabel() {
      return labelOf(past.at(-1));
    },
    get redoLabel() {
      return labelOf(future.at(-1));
    },
    run(command) {
      const result = runCommand(doc, command);
      doc = result.doc;
      past.push({ command: result.command, inverse: result.inverse });
      if (past.length > limit) past.shift();
      future = [];
      return doc;
    },
    undo() {
      const step = past.pop();
      if (!step) return false;
      doc = runCommand(doc, step.inverse).doc;
      future.push(step);
      return true;
    },
    redo() {
      const step = future.pop();
      if (!step) return false;
      const result = runCommand(doc, step.command);
      doc = result.doc;
      past.push({ command: result.command, inverse: result.inverse });
      return true;
    },
  };
}
