// The canvas view: where the canvas sits on the screen and how far it is zoomed. Pure math, tested in design-test.
// A canvas point p appears on the screen at view.x + p.x * zoom (and the same for y).

export interface Viewport {
  /** where the canvas origin appears, in screen pixels */
  x: number;
  y: number;
  zoom: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 32;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

export const toCanvas = (v: Viewport, p: Point): Point => ({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom });
export const toScreen = (v: Viewport, p: Point): Point => ({ x: v.x + p.x * v.zoom, y: v.y + p.y * v.zoom });

/** Zooms by `factor` around a screen point (the cursor), which keeps the same canvas point under it. */
export function zoomAt(v: Viewport, at: Point, factor: number): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  const anchor = toCanvas(v, at);
  return { zoom, x: at.x - anchor.x * zoom, y: at.y - anchor.y * zoom };
}

/** The view that shows a canvas rectangle whole and centred, with `padding` screen pixels around it. */
export function fitTo(rect: Rect, size: { width: number; height: number }, padding = 40): Viewport {
  const zoom = clampZoom(Math.min((size.width - padding * 2) / Math.max(rect.width, 1), (size.height - padding * 2) / Math.max(rect.height, 1)));
  return {
    zoom,
    x: size.width / 2 - (rect.x + rect.width / 2) * zoom,
    y: size.height / 2 - (rect.y + rect.height / 2) * zoom,
  };
}

/** The boxes that are at least partly on the screen: only these are drawn, which keeps 100 screens smooth. */
export function visibleIds(boxes: (Rect & { id: string })[], v: Viewport, size: { width: number; height: number }): string[] {
  const topLeft = toCanvas(v, { x: 0, y: 0 });
  const bottomRight = toCanvas(v, { x: size.width, y: size.height });
  return boxes
    .filter((b) => b.x < bottomRight.x && b.x + b.width > topLeft.x && b.y < bottomRight.y && b.y + b.height > topLeft.y)
    .map((b) => b.id);
}
