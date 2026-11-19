// Moving and resizing on the canvas, in canvas units, and the commands they become: the canvas never edits the
// design itself, it sends the same node.update the palette and the AI would. Pure math, tested in design-test.
import type { Command } from "../../shared/design/index.ts";
import type { Rect } from "./viewport.ts";

/** The eight handles: corners and sides, by compass direction. */
export type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

const MIN_SIZE = 1;

/** Whole pixels, as Figma snaps to its pixel grid. */
const whole = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });

export function moveRect(r: Rect, dx: number, dy: number): Rect {
  return whole({ ...r, x: r.x + dx, y: r.y + dy });
}

/**
 * The rectangle after dragging `handle` by (dx, dy). The opposite side stays put, sizes stop at 1 px instead of
 * flipping, and with keepRatio (Shift) the width-to-height ratio stays, led by the larger change.
 */
export function resizeRect(r: Rect, handle: Handle, dx: number, dy: number, opts: { keepRatio?: boolean } = {}): Rect {
  let left = r.x;
  let top = r.y;
  let right = r.x + r.width;
  let bottom = r.y + r.height;
  if (handle.includes("w")) left = Math.min(left + dx, right - MIN_SIZE);
  if (handle.includes("e")) right = Math.max(right + dx, left + MIN_SIZE);
  if (handle.includes("n")) top = Math.min(top + dy, bottom - MIN_SIZE);
  if (handle.includes("s")) bottom = Math.max(bottom + dy, top + MIN_SIZE);
  let next: Rect = { x: left, y: top, width: right - left, height: bottom - top };
  if (opts.keepRatio && r.width > 0 && r.height > 0) {
    const ratio = r.width / r.height;
    const scaleW = next.width / r.width;
    const scaleH = next.height / r.height;
    const horizontalOnly = handle === "e" || handle === "w";
    const verticalOnly = handle === "n" || handle === "s";
    const useWidth = horizontalOnly || (!verticalOnly && Math.abs(scaleW - 1) >= Math.abs(scaleH - 1));
    const width = useWidth ? next.width : next.height * ratio;
    const height = useWidth ? next.width / ratio : next.height;
    next = {
      x: handle.includes("w") ? r.x + r.width - width : r.x,
      y: handle.includes("n") ? r.y + r.height - height : r.y,
      width: Math.max(width, MIN_SIZE),
      height: Math.max(height, MIN_SIZE),
    };
  }
  return whole(next);
}

/**
 * The width and height the properties panel shows. A layer that hugs its content or fills its parent is as large as
 * the browser lays it out, so that axis shows the measured size (the stored one is only a leftover). A fixed axis shows
 * the stored size, and without a measurement yet both do.
 */
export function shownSize(
  node: { width: number; height: number; sizing: { horizontal: string; vertical: string } },
  measured: Rect | null,
): { width: number; height: number } {
  const neat = (n: number) => Math.round(n * 100) / 100;
  return {
    width: measured && node.sizing.horizontal !== "fixed" ? neat(measured.width) : node.width,
    height: measured && node.sizing.vertical !== "fixed" ? neat(measured.height) : node.height,
  };
}

/**
 * What a drag on the canvas becomes: one node.update per node with only the values that changed, a batch for several
 * (one Ctrl+Z step), or null when nothing changed.
 */
export function geometryCommand(changes: { id: string; from: Rect; to: Rect }[]): Command | null {
  const commands: Command[] = [];
  for (const { id, from, to } of changes) {
    const props: Record<string, number> = {};
    for (const key of ["x", "y", "width", "height"] as const) if (to[key] !== from[key]) props[key] = to[key];
    if (Object.keys(props).length) commands.push({ name: "node.update", params: { id, props } });
  }
  if (!commands.length) return null;
  return commands.length === 1 ? commands[0] : { name: "batch", params: { commands } };
}
