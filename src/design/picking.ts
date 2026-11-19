// Which layer a click on the canvas means, as in Figma. Pure, so it is tested in design-test; the canvas only finds
// the deepest layer under the pointer (`hit`) and asks these functions what to select.
//
// Locked layers, and everything inside them, cannot be picked on the canvas: a click goes through them to the layer
// around them, as if they were not there. They can still be selected in the layers panel (to unlock them, say).

interface PickNode {
  parent: string | null;
  type: string;
  locked: boolean;
}
type PickDoc = { nodes: Record<string, PickNode | undefined> };

/** The layers from the screen down to `hit`, cut just before the first locked one. Empty when the screen is locked. */
function pickablePath(doc: PickDoc, pageId: string, hit: string): string[] {
  const path: string[] = [];
  for (let at: string | null = hit; at && at !== pageId; at = doc.nodes[at]?.parent ?? null) path.unshift(at);
  const locked = path.findIndex((id) => doc.nodes[id]?.locked);
  return locked >= 0 ? path.slice(0, locked) : path;
}

/**
 * A single click: the layer just inside the screen, or the sibling level of what is selected when the click is
 * inside the selection's parent; deep (Ctrl or Cmd held) goes straight to the deepest pickable layer. Null: nothing.
 */
export function clickTarget(doc: PickDoc, pageId: string, hit: string, selection: string[], deep: boolean): string | null {
  const path = pickablePath(doc, pageId, hit);
  if (!path.length) return null;
  if (deep) return path[path.length - 1];
  const parentOfCurrent = selection[0] ? doc.nodes[selection[0]]?.parent : null;
  const at = parentOfCurrent ? path.indexOf(parentOfCurrent) : -1;
  if (at >= 0 && path[at + 1]) return path[at + 1];
  return path[1] ?? path[0];
}

/**
 * A double click goes one level deeper than the selection, and starts editing when it lands on a text layer (or on
 * the text already selected). Null when the click was on a locked screen.
 */
export function doubleClickTarget(doc: PickDoc, pageId: string, hit: string, selection: string[]): { id: string; editText: boolean } | null {
  const path = pickablePath(doc, pageId, hit);
  if (!path.length) return null;
  const deepest = path[path.length - 1];
  const isText = (id: string) => doc.nodes[id]?.type === "text";
  const current = selection[0];
  if (current === hit && deepest === hit && isText(hit)) return { id: hit, editText: true };
  const at = current ? path.indexOf(current) : -1;
  const deeper = path[at + 1] ?? deepest;
  return { id: deeper, editText: deeper === hit && isText(hit) };
}
