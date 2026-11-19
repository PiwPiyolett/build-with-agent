// The BWADesain canvas: pan and zoom, drawing only the screens in view, selecting like Figma, moving and resizing,
// drawing new objects with the tools, and editing text in place. It never changes the design itself: every change is
// a command (shared/design), sent through `run`, exactly like the palette and the AI.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { CONTAINERS, inCopy, newNodeId, type Command, type DesignDocument, type DesignNode, type NodeType } from "../../shared/design/index";
import { variableStyle } from "../../shared/design/css";
import { isScreen } from "../../shared/design/prototype";
import { playStart, prototypeLinks } from "./play";
import { cx } from "../lib/format";
import { geometryCommand, moveRect, resizeRect, type Handle } from "./geometry";
import { clickTarget, doubleClickTarget } from "./picking";
import { NodeView, type DrawOptions } from "./NodeView";
import { toCanvas, toScreen, visibleIds, zoomAt, type Point, type Rect, type Viewport } from "./viewport";

export type Tool = "select" | "hand" | "screen" | "frame" | "rect" | "ellipse" | "text" | "image" | "icon";

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const DRAG_START_PX = 3;
const CREATES: Partial<Record<Tool, NodeType>> = { screen: "screen", frame: "frame", rect: "rect", ellipse: "ellipse", text: "text", icon: "icon" };

type Drag =
  | { kind: "pan"; startScreen: Point; startView: Viewport }
  | { kind: "move"; startCanvas: Point; ids: string[]; started: boolean; startScreen: Point }
  | { kind: "resize"; id: string; handle: Handle; startCanvas: Point; start: Rect }
  | { kind: "draw"; type: NodeType; container: string; startCanvas: Point; current: Point };

interface Props {
  doc: DesignDocument;
  pageId: string;
  selection: string[];
  onSelect: (ids: string[]) => void;
  tool: Tool;
  onToolDone: () => void;
  run: (commands: Command[]) => Promise<boolean>;
  view: Viewport;
  setView: (v: Viewport | ((old: Viewport) => Viewport)) => void;
  onSize: (size: { width: number; height: number }) => void;
  assetUrl: (src: string) => string;
  editingText: string | null;
  setEditingText: (id: string | null) => void;
  /** space held: dragging pans, as in Figma */
  spaceDown: boolean;
  /** the image tool asks for a picture first; the stage opens the file picker and creates the node (at: in the container) */
  onPlaceImage: (container: string, at: Point) => void;
  /** objects that cannot sit on a page alone */
  onRefuse: (message: string) => void;
  /** the one selected layer's laid-out box, so the panel can show the real size of hugging and filling layers */
  onMeasure: (rect: Rect | null) => void;
  /** the Prototipe tab is open: links show as arrows, and the selection gets a handle to drag a new one */
  prototype: boolean;
  /** a link dragged from a layer onto a screen */
  onLink: (from: string, screen: string) => void;
}

/** Figma's prototype blue, in both editions. */
const LINK_COLOR = "#0d99ff";

const rectOf = (n: DesignNode): Rect => ({ x: n.x, y: n.y, width: n.width, height: n.height });

export function Canvas(props: Props) {
  const { doc, pageId, selection, onSelect, tool, view, setView } = props;
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Partial<DesignNode>>>({});
  const [hover, setHover] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Record<string, Rect>>({});
  const page = doc.nodes[pageId];

  // ---------- size and wheel ----------
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const report = () => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize(next);
      props.onSize(next);
    };
    // Measured right away too: the observer's first report can come late (a window in the background), and until
    // then nothing would count as visible and the first "fit" would not happen.
    report();
    const observer = new ResizeObserver(report);
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Not passive, so Ctrl+wheel zooms the canvas instead of the whole window.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (e.ctrlKey || e.metaKey) setView((v) => zoomAt(v, at, Math.exp(-e.deltaY * 0.0025)));
      else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setView]);

  // ---------- where things are ----------
  const local = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const elementOf = (id: string) => layer.current?.querySelector<HTMLElement>(`[data-node="${id}"]`) ?? null;
  /** A node's rectangle in canvas units, measured from the page (auto layout places children, not x and y). */
  const measured = useCallback(
    (id: string): Rect | null => {
      const el = elementOf(id);
      const outer = box.current?.getBoundingClientRect();
      if (!el || !outer) return null;
      const r = el.getBoundingClientRect();
      return { x: (r.left - outer.left - view.x) / view.zoom, y: (r.top - outer.top - view.y) / view.zoom, width: r.width / view.zoom, height: r.height / view.zoom };
    },
    [view],
  );

  // Selection and hover boxes follow every change: measured after the browser lays the design out.
  useLayoutEffect(() => {
    const next: Record<string, Rect> = {};
    for (const id of new Set([...selection, ...(hover ? [hover] : [])])) {
      const r = measured(id);
      if (r) next[id] = r;
    }
    if (JSON.stringify(next) !== JSON.stringify(boxes)) setBoxes(next);
  });

  // Reported only when the size changes, not on every render (the boxes object is new each time it is measured).
  const selectedBox = selection.length === 1 ? (boxes[selection[0]] ?? null) : null;
  const selectedKey = selectedBox ? `${selection[0]}:${selectedBox.width}x${selectedBox.height}` : "";
  useEffect(() => {
    props.onMeasure(selectedBox);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  /** Which layer a click means (picking.ts): Figma's levels, and locked layers are clicked through. */
  const target = (hit: string, deep: boolean) => clickTarget(doc, pageId, hit, selection, deep);
  const hitAt = (e: { target: EventTarget | null }) => (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-node]")?.dataset.node ?? null;
  /** Where a new object drawn over `hit` goes: the nearest screen or frame, never inside a copy or a variant set. */
  const containerFor = (hit: string | null): string => {
    for (let at = hit; at; at = doc.nodes[at]?.parent ?? null) {
      const n = doc.nodes[at];
      if (n && CONTAINERS.includes(n.type) && n.type !== "page" && n.type !== "componentSet" && !inCopy(n)) return at;
    }
    return pageId;
  };

  // ---------- pointer ----------
  const onPointerDown = (e: ReactPointerEvent) => {
    if (props.editingText) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const at = local(e);
    if (e.button === 1 || tool === "hand" || props.spaceDown) {
      setDrag({ kind: "pan", startScreen: at, startView: view });
      return;
    }
    if (e.button !== 0) return;
    const canvasAt = toCanvas(view, at);
    const hit = hitAt(e);
    const creates = CREATES[tool];
    if (tool === "image") {
      const container = containerFor(hit);
      if (container === pageId) props.onRefuse("Letakkan gambar di dalam layar atau bingkai.");
      else {
        // Relative to the container, which only the canvas can measure (auto layout may have placed it).
        const origin = measured(container) ?? { x: 0, y: 0 };
        props.onPlaceImage(container, { x: Math.round(canvasAt.x - origin.x), y: Math.round(canvasAt.y - origin.y) });
      }
      props.onToolDone();
      return;
    }
    if (creates) {
      const container = creates === "screen" ? pageId : containerFor(hit);
      if (container === pageId && !["screen", "frame"].includes(creates)) {
        props.onRefuse("Buat objek ini di dalam layar atau bingkai. Mulai dengan alat Layar.");
        props.onToolDone();
        return;
      }
      setDrag({ kind: "draw", type: creates, container, startCanvas: canvasAt, current: canvasAt });
      return;
    }
    const picked = hit ? target(hit, e.ctrlKey || e.metaKey) : null;
    if (!picked) {
      if (!e.shiftKey) onSelect([]);
      return;
    }
    const next = e.shiftKey ? (selection.includes(picked) ? selection.filter((s) => s !== picked) : [...selection, picked]) : selection.includes(picked) ? selection : [picked];
    onSelect(next);
    // Children of auto layout are placed by their parent, so they are selected but not dragged.
    const movable = next.filter((id) => {
      const n = doc.nodes[id];
      return n && !n.locked && !doc.nodes[n.parent ?? ""]?.layout;
    });
    if (movable.length) setDrag({ kind: "move", startCanvas: canvasAt, startScreen: at, ids: movable, started: false });
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const at = local(e);
    if (!drag) {
      if (tool === "select" && !props.spaceDown) {
        const hit = hitAt(e);
        setHover(hit ? target(hit, e.ctrlKey || e.metaKey) : null);
      }
      return;
    }
    const canvasAt = toCanvas(view, at);
    if (drag.kind === "pan") {
      setView({ ...drag.startView, x: drag.startView.x + at.x - drag.startScreen.x, y: drag.startView.y + at.y - drag.startScreen.y });
    } else if (drag.kind === "move") {
      if (!drag.started && Math.hypot(at.x - drag.startScreen.x, at.y - drag.startScreen.y) < DRAG_START_PX) return;
      if (!drag.started) setDrag({ ...drag, started: true });
      const dx = canvasAt.x - drag.startCanvas.x;
      const dy = canvasAt.y - drag.startCanvas.y;
      const next: Record<string, Partial<DesignNode>> = {};
      for (const id of drag.ids) {
        const moved = moveRect(rectOf(doc.nodes[id]), dx, dy);
        next[id] = { x: moved.x, y: moved.y };
      }
      setOverrides(next);
    } else if (drag.kind === "resize") {
      const next = resizeRect(drag.start, drag.handle, canvasAt.x - drag.startCanvas.x, canvasAt.y - drag.startCanvas.y, { keepRatio: e.shiftKey });
      const n = doc.nodes[drag.id];
      const inFlow = !!doc.nodes[n.parent ?? ""]?.layout;
      setOverrides({
        [drag.id]: {
          ...(inFlow ? {} : { x: next.x, y: next.y }),
          width: next.width,
          height: next.height,
          sizing: { horizontal: "fixed", vertical: "fixed" },
        },
      });
    } else if (drag.kind === "draw") {
      setDrag({ ...drag, current: canvasAt });
    }
  };

  const finish = async (commands: Command[], select?: string[]) => {
    const ok = commands.length ? await props.run(commands) : true;
    setOverrides({});
    if (ok && select) onSelect(select);
  };

  const onPointerUp = async (e: ReactPointerEvent) => {
    const current = drag;
    setDrag(null);
    if (!current) return;
    if (current.kind === "move" && current.started) {
      const changes = current.ids.map((id) => ({ id, from: rectOf(doc.nodes[id]), to: { ...rectOf(doc.nodes[id]), ...(overrides[id] as Rect) } }));
      const command = geometryCommand(changes);
      await finish(command ? [command] : []);
    } else if (current.kind === "resize") {
      const n = doc.nodes[current.id];
      const o = overrides[current.id] ?? {};
      const command = geometryCommand([{ id: current.id, from: rectOf(n), to: { ...rectOf(n), ...(o as Rect) } }]);
      const sizing = n.sizing.horizontal !== "fixed" || n.sizing.vertical !== "fixed" ? { sizing: { horizontal: "fixed", vertical: "fixed" } } : {};
      if (command && command.name === "node.update") command.params.props = { ...(command.params.props as object), ...sizing };
      await finish(command ? [command] : []);
    } else if (current.kind === "draw") {
      const container = doc.nodes[current.container];
      const origin = current.container === pageId ? { x: 0, y: 0 } : (measured(current.container) ?? { x: 0, y: 0 });
      const a = current.startCanvas;
      const b = toCanvas(view, local(e));
      const dragged = Math.abs(b.x - a.x) * view.zoom > DRAG_START_PX || Math.abs(b.y - a.y) * view.zoom > DRAG_START_PX;
      const id = newNodeId(doc.nodes);
      const fields: Record<string, unknown> = {};
      if (!container.layout) {
        fields.x = Math.round(Math.min(a.x, b.x) - origin.x);
        fields.y = Math.round(Math.min(a.y, b.y) - origin.y);
      }
      if (dragged && current.type !== "text") {
        fields.width = Math.max(1, Math.round(Math.abs(b.x - a.x)));
        fields.height = Math.max(1, Math.round(Math.abs(b.y - a.y)));
      }
      if (current.type === "screen") fields.name = `Layar ${page.children.filter((c) => doc.nodes[c].type === "screen").length + 1}`;
      await finish([{ name: "node.create", params: { type: current.type, parent: current.container, id, props: fields } }], [id]);
      props.onToolDone();
      if (current.type === "text") props.setEditingText(id);
    }
  };

  const onDoubleClick = (e: ReactMouseEvent) => {
    const hit = hitAt(e);
    const next = hit ? doubleClickTarget(doc, pageId, hit, selection) : null;
    if (!next) return;
    if (selection.length !== 1 || selection[0] !== next.id) onSelect([next.id]);
    if (next.editText) props.setEditingText(next.id);
  };

  // ---------- text editing in place ----------
  useEffect(() => {
    const id = props.editingText;
    if (!id) return;
    const el = elementOf(id);
    if (!el) return;
    const before = doc.nodes[id]?.text?.content ?? "";
    el.contentEditable = "plaintext-only";
    el.textContent = before;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    const done = () => {
      el.contentEditable = "false";
      const after = el.innerText.replace(/\n$/, "");
      // React drew no text while editing; empty what the keyboard typed so React's own text is the only one, and
      // show the new text until BWA answers, so the old text does not flash back.
      el.textContent = "";
      const old = doc.nodes[id]?.text;
      if (after !== before && old) setOverrides({ [id]: { text: { ...old, content: after } } });
      props.setEditingText(null);
      if (after !== before) void finish([{ name: "node.update", params: { id, props: { text: { content: after } } } }]);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") el.blur();
      ev.stopPropagation();
    };
    el.addEventListener("blur", done, { once: true });
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.editingText]);

  // ---------- drawing ----------
  const visible = new Set(
    visibleIds(
      page.children.map((id) => ({ id, ...rectOf(doc.nodes[id]) })),
      view,
      size,
    ),
  );
  const opts: DrawOptions = { assetUrl: props.assetUrl, overrides, editingText: props.editingText };
  const pageVariables = useMemo(() => variableStyle(doc), [doc.modes, doc.variables]);
  const [linking, setLinking] = useState<{ from: string; at: Point } | null>(null);
  const links = props.prototype ? prototypeLinks(doc, pageId) : [];
  const startScreen = props.prototype ? playStart(doc, pageId).screen : null;
  /** The screen (a screen or frame straight on the page) under a point in the window, if any. */
  const screenAtPoint = (x: number, y: number) => {
    let at = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-node]")?.dataset.node ?? null;
    while (at && doc.nodes[at]?.parent && doc.nodes[at].parent !== pageId) at = doc.nodes[at].parent;
    return at && isScreen(doc, at) ? at : null;
  };
  const startLink = (from: string, e: ReactPointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setLinking({ from, at: local(e) });
    const move = (ev: PointerEvent) => setLinking({ from, at: local(ev) });
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setLinking(null);
      const target = screenAtPoint(ev.clientX, ev.clientY);
      let own: string | null = from;
      while (own && doc.nodes[own]?.parent !== pageId) own = doc.nodes[own]?.parent ?? null;
      if (target && target !== own) props.onLink(from, target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  /** An arrow from a layer's side to a screen's side, in window pixels, curving like Figma's. */
  const arrow = (from: Rect, to: Rect | null, end?: Point) => {
    const a = screenBox(from);
    const b = to ? screenBox(to) : null;
    // Toward a screen on the left, the arrow leaves from the left side and arrives on the right, so it never loops.
    const leftward = b ? b.left + b.width / 2 < a.left + a.width / 2 : end!.x < a.left + a.width / 2;
    const sx = leftward ? a.left : a.left + a.width;
    const sy = a.top + a.height / 2;
    const ex = b ? (leftward ? b.left + b.width : b.left) : end!.x;
    const ey = b ? b.top + Math.min(b.height / 2, 40) : end!.y;
    const bend = Math.max(40, Math.abs(ex - sx) / 2);
    const dir = leftward ? -1 : 1;
    return `M ${sx} ${sy} C ${sx + dir * bend} ${sy}, ${ex - dir * bend} ${ey}, ${ex} ${ey}`;
  };
  /** Components, copies and variant sets (and layers inside copies) are marked in Figma's purple. */
  const componentish = (id: string) => {
    const n = doc.nodes[id];
    return !!n && (n.type === "component" || n.type === "componentSet" || inCopy(n));
  };
  const screenBox = (r: Rect) => {
    const p = toScreen(view, r);
    return { left: p.x, top: p.y, width: r.width * view.zoom, height: r.height * view.zoom };
  };
  const single = selection.length === 1 ? selection[0] : null;
  const drawRect =
    drag?.kind === "draw"
      ? screenBox({
          x: Math.min(drag.startCanvas.x, drag.current.x),
          y: Math.min(drag.startCanvas.y, drag.current.y),
          width: Math.abs(drag.current.x - drag.startCanvas.x),
          height: Math.abs(drag.current.y - drag.startCanvas.y),
        })
      : null;

  return (
    <div
      ref={box}
      className={cx("design-canvas relative min-h-0 flex-1 overflow-hidden", (tool === "hand" || props.spaceDown) && "cursor-grab", drag?.kind === "pan" && "cursor-grabbing", CREATES[tool] && "cursor-crosshair")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={onDoubleClick}
      aria-label="Kanvas desain"
    >
      {/* The design's first mode sets every variable for the whole page; a screen in another mode sets its own. */}
      <div
        ref={layer}
        style={{ position: "absolute", left: 0, top: 0, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`, transformOrigin: "0 0", ...(pageVariables as CSSProperties) }}
      >
        {page.children.filter((id) => visible.has(id)).map((id) => (
          <NodeView key={id} doc={doc} id={id} parent={page} opts={opts} />
        ))}
      </div>

      {/* Screen names above each screen, in screen pixels so they stay readable at any zoom. Clicking selects it. */}
      {page.children
        .filter((id) => visible.has(id))
        .map((id) => {
          const n = doc.nodes[id];
          const p = toScreen(view, { x: n.x + (overrides[id]?.x !== undefined ? (overrides[id].x as number) - n.x : 0), y: n.y + (overrides[id]?.y !== undefined ? (overrides[id].y as number) - n.y : 0) });
          return (
            <button
              key={`label-${id}`}
              type="button"
              className={cx("design-screen-label", selection.includes(id) && "is-selected", componentish(id) && "is-component")}
              style={{ left: p.x, top: p.y - 20, maxWidth: n.width * view.zoom }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelect([id]);
                setDrag({ kind: "move", startCanvas: toCanvas(view, local(e)), startScreen: local(e), ids: [id], started: false });
                box.current?.setPointerCapture(e.pointerId);
              }}
            >
              {n.name}
            </button>
          );
        })}

      {/* Hover and selection, drawn over the design in screen pixels. */}
      {hover && !selection.includes(hover) && boxes[hover] && <div className={cx("design-hover", componentish(hover) && "is-component")} style={screenBox(boxes[hover])} />}
      {selection.map((id) => boxes[id] && <div key={`sel-${id}`} className={cx("design-selection", componentish(id) && "is-component")} style={screenBox(boxes[id])} />)}
      {single && boxes[single] && !props.editingText && (
        <>
          {HANDLES.map((h) => {
            const r = screenBox(boxes[single]);
            const x = h.includes("w") ? r.left : h.includes("e") ? r.left + r.width : r.left + r.width / 2;
            const y = h.includes("n") ? r.top : h.includes("s") ? r.top + r.height : r.top + r.height / 2;
            return (
              <div
                key={h}
                className={`design-handle handle-${h}`}
                style={{ left: x - 4, top: y - 4 }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (doc.nodes[single]?.locked) return;
                  box.current?.setPointerCapture(e.pointerId);
                  const n = doc.nodes[single];
                  setDrag({ kind: "resize", id: single, handle: h, startCanvas: toCanvas(view, local(e)), start: rectOf(n) });
                }}
              />
            );
          })}
          <div className={cx("design-size", componentish(single) && "is-component")} style={{ left: screenBox(boxes[single]).left + screenBox(boxes[single]).width / 2, top: screenBox(boxes[single]).top + screenBox(boxes[single]).height + 8 }}>
            {Math.round(boxes[single].width)} × {Math.round(boxes[single].height)}
          </div>
        </>
      )}
      {drawRect && <div className="design-selection" style={drawRect} />}

      {/* Prototipe tab: where Play starts, every link as an arrow, and a handle to drag a new one from the selection. */}
      {props.prototype && (
        <>
          {startScreen && visible.has(startScreen) && (() => {
            const n = doc.nodes[startScreen];
            const p = toScreen(view, { x: n.x, y: n.y });
            return (
              <div className="design-start-badge" style={{ left: p.x, top: p.y - 42 }} aria-label="Layar awal">
                ▶ Awal
              </div>
            );
          })()}
          <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <defs>
              <marker id="bwa-link-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill={LINK_COLOR} />
              </marker>
            </defs>
            {links.map((link, i) => {
              const from = measured(link.from);
              if (!from) return null;
              if (!link.to || link.broken) {
                const b = screenBox(from);
                return (
                  <g key={i}>
                    <circle cx={b.left + b.width} cy={b.top + b.height / 2} r={4} fill={link.broken ? "#f24822" : LINK_COLOR} />
                    <text x={b.left + b.width + 8} y={b.top + b.height / 2 + 4} fontSize={11} fontWeight={600} fill={link.broken ? "#f24822" : LINK_COLOR}>
                      {link.broken ? "tujuan dihapus" : "↩ kembali"}
                    </text>
                  </g>
                );
              }
              const to = measured(link.to);
              if (!to) return null;
              return <path key={i} d={arrow(from, to)} fill="none" stroke={LINK_COLOR} strokeWidth={2} strokeDasharray={link.trigger === "after-delay" ? "6 4" : undefined} markerEnd="url(#bwa-link-head)" />;
            })}
            {linking && measured(linking.from) && <path d={arrow(measured(linking.from)!, null, linking.at)} fill="none" stroke={LINK_COLOR} strokeWidth={2} markerEnd="url(#bwa-link-head)" />}
          </svg>
          {single && boxes[single] && doc.nodes[single]?.type !== "page" && (
            <div
              className="design-link-handle"
              style={{ left: screenBox(boxes[single]).left + screenBox(boxes[single]).width - 7, top: screenBox(boxes[single]).top + screenBox(boxes[single]).height / 2 - 7 }}
              onPointerDown={(e) => startLink(single, e)}
              title="Tarik ke layar tujuan"
              aria-label="Tarik ke layar tujuan untuk membuat sambungan"
            />
          )}
        </>
      )}
    </div>
  );
}
