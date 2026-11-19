// BWADesain: the Figma-like design screen, full window. Top: back, name, tools, undo, zoom, export. Left: pages and
// layers. Middle: the canvas. Right: properties. Bottom: the command bar (the palette now; the AI in stage D-6).
// The design lives in BWA's back end on this computer; every change here is a command sent there.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  Circle,
  Download,
  Frame,
  Hand,
  Image as ImageIcon,
  MousePointer2,
  Redo2,
  Search,
  Smartphone,
  Square,
  Star,
  Type,
  Undo2,
} from "lucide-react";
import type { Command, DesignDocument } from "../../shared/design/index";
import type { DesignView, Project } from "../../shared/types";
import { useToast } from "../components/ui";
import { api, CLIENT_ID } from "../lib/api";
import { cx, downloadBlob, toBase64 } from "../lib/format";
import { projectHref } from "../lib/router";
import { Canvas, type Tool } from "./Canvas";
import { geometryCommand, moveRect } from "./geometry";
import { LayersPanel } from "./LayersPanel";
import { PaletteDialog } from "./PaletteDialog";
import { PropertiesPanel } from "./PropertiesPanel";
import { fitTo, zoomAt, type Point, type Rect, type Viewport } from "./viewport";

const TOOLS: { tool: Tool; label: string; key?: string; Icon: typeof Square }[] = [
  { tool: "select", label: "Pilih", key: "V", Icon: MousePointer2 },
  { tool: "hand", label: "Geser kanvas", key: "H", Icon: Hand },
  { tool: "screen", label: "Layar", key: "S", Icon: Smartphone },
  { tool: "frame", label: "Bingkai", key: "F", Icon: Frame },
  { tool: "rect", label: "Kotak", key: "R", Icon: Square },
  { tool: "ellipse", label: "Elips", key: "O", Icon: Circle },
  { tool: "text", label: "Teks", key: "T", Icon: Type },
  { tool: "image", label: "Gambar", Icon: ImageIcon },
  { tool: "icon", label: "Ikon", Icon: Star },
];
const KEY_TOOL: Record<string, Tool> = { v: "select", h: "hand", s: "screen", f: "frame", r: "rect", o: "ellipse", t: "text" };
const NEW_LAYOUT = { gap: 12, padding: [16, 16, 16, 16], align: "start", justify: "start", wrap: false };

/** The whole of a page's screens, for "Pas ke layar". */
function pageBounds(doc: DesignDocument, pageId: string): Rect | null {
  const kids = doc.nodes[pageId]?.children.map((id) => doc.nodes[id]).filter(Boolean) ?? [];
  if (!kids.length) return null;
  const left = Math.min(...kids.map((n) => n.x));
  const top = Math.min(...kids.map((n) => n.y));
  const right = Math.max(...kids.map((n) => n.x + n.width));
  const bottom = Math.max(...kids.map((n) => n.y + n.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Is the keyboard busy typing somewhere (a field, or text being edited on the canvas)? */
const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

export default function DesignStage({ project }: { project: Project }) {
  const toast = useToast();
  const id = project.id;
  const [data, setData] = useState<DesignView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosenPage, setPageId] = useState<string | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [selectedBox, setSelectedBox] = useState<Rect | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [palette, setPalette] = useState(false);
  const [editingText, setEditingText] = useState<string | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const fitted = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const placing = useRef<{ container: string; at: Point } | { replace: string } | null>(null);
  const doc = data?.doc;
  // The page on show is worked out while rendering, not fixed later in an effect: an undo (or the AI) can delete the
  // page on show, and a single render with a missing page would crash the canvas before any effect could step in.
  const pageId = doc && chosenPage && doc.nodes[chosenPage] ? chosenPage : (doc?.pages[0] ?? null);

  useEffect(() => {
    api
      .design(id)
      .then((v) => {
        setData(v);
        setPageId(v.doc.pages[0]);
      })
      .catch((err) => setError((err as Error).message));
  }, [id]);

  // Layers that no longer exist (undone, deleted by the AI) leave the selection.
  useEffect(() => {
    if (doc) setSelection((sel) => sel.filter((s) => doc.nodes[s]));
    // The page that was on show is gone: remember the one shown instead, and fit the view to it.
    if (doc && chosenPage && !doc.nodes[chosenPage]) {
      setPageId(doc.pages[0]);
      fitted.current = false;
    }
  }, [doc, chosenPage]);

  const fit = useCallback(() => {
    if (!doc || !pageId || !size.width) return;
    const bounds = pageBounds(doc, pageId);
    setViewport(bounds ? fitTo(bounds, size, 64) : { x: size.width / 2 - 200, y: 80, zoom: 1 });
  }, [doc, pageId, size]);

  // The first time the canvas has a size: show the whole page.
  useEffect(() => {
    if (!fitted.current && doc && size.width) {
      fitted.current = true;
      fit();
    }
  }, [doc, size, fit]);

  const run = useCallback(
    async (commands: Command[]) => {
      try {
        setData(await api.designCommands(id, commands));
        return true;
      } catch (err) {
        toast((err as Error).message, "error");
        return false;
      }
    },
    [id, toast],
  );
  const undo = async (redo = false) => {
    try {
      setData(await (redo ? api.designRedo(id) : api.designUndo(id)));
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const center = () => ({ x: size.width / 2, y: size.height / 2 });
  const topLevel = (nodeId: string) => {
    let at = nodeId;
    while (doc && doc.nodes[at]?.parent && doc.nodes[at].parent !== pageId) at = doc.nodes[at].parent as string;
    return at;
  };

  /** Every palette action and shortcut lands here. */
  const perform = (action: string) => {
    if (!doc || !pageId) return;
    const [group, name] = action.split(".");
    const selected = selection.map((s) => doc.nodes[s]).filter(Boolean);
    if (group === "tool") return setTool(name as Tool);
    switch (action) {
      case "edit.undo":
        return void undo();
      case "edit.redo":
        return void undo(true);
      case "edit.duplicate":
        return selected.length && void run(selected.map((n) => ({ name: "node.duplicate", params: { id: n.id } })));
      case "edit.delete":
        if (selected.length) void run(selected.map((n) => ({ name: "node.delete", params: { id: n.id } })));
        return setSelection([]);
      case "edit.select-all": {
        const parent = selected[0]?.parent ?? pageId;
        return setSelection(doc.nodes[parent]?.children ?? []);
      }
      case "layout.row":
      case "layout.column": {
        const mode = action === "layout.row" ? "row" : "column";
        const containers = selected.filter((n) => ["screen", "frame", "component"].includes(n.type));
        return containers.length && void run(containers.map((n) => ({ name: "node.update", params: { id: n.id, props: { layout: { ...NEW_LAYOUT, ...(n.layout ?? {}), mode } } } })));
      }
      case "layout.remove":
        return void run(selected.filter((n) => n.layout).map((n) => ({ name: "node.update", params: { id: n.id, props: { layout: null } } })));
      case "arrange.front":
      case "arrange.back":
        return void run(
          selected
            .filter((n) => n.parent)
            .map((n) => ({ name: "node.move", params: { id: n.id, parent: n.parent, index: action === "arrange.front" ? doc.nodes[n.parent as string].children.length - 1 : 0 } })),
        );
      case "node.hide":
        return void run(selected.map((n) => ({ name: "node.update", params: { id: n.id, props: { visible: !n.visible } } })));
      case "node.lock":
        return void run(selected.map((n) => ({ name: "node.update", params: { id: n.id, props: { locked: !n.locked } } })));
      case "view.fit":
        return fit();
      case "view.selection": {
        if (!selected.length) return fit();
        const top = doc.nodes[topLevel(selected[0].id)];
        return setViewport(fitTo({ x: top.x, y: top.y, width: top.width, height: top.height }, size, 64));
      }
      case "view.100":
        return setViewport((v) => zoomAt(v, center(), 1 / v.zoom));
      case "view.zoom-in":
        return setViewport((v) => zoomAt(v, center(), 1.25));
      case "view.zoom-out":
        return setViewport((v) => zoomAt(v, center(), 0.8));
    }
  };

  // ---------- keyboard ----------
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (typing(e) || palette) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      const act = (action: string) => {
        e.preventDefault();
        perform(action);
      };
      if (key === " " && !spaceDown) {
        e.preventDefault();
        setSpaceDown(true);
        return;
      }
      if (mod && key === "k") return (e.preventDefault(), setPalette(true));
      if (!mod && key === "/") return (e.preventDefault(), setPalette(true));
      if (mod && key === "z") return act(e.shiftKey ? "edit.redo" : "edit.undo");
      if (mod && key === "y") return act("edit.redo");
      if (mod && key === "d") return act("edit.duplicate");
      if (mod && key === "a") return act("edit.select-all");
      if (mod && key === "0") return act("view.100");
      if (mod && (key === "=" || key === "+")) return act("view.zoom-in");
      if (mod && key === "-") return act("view.zoom-out");
      if (mod && key === "]") return act("arrange.front");
      if (mod && key === "[") return act("arrange.back");
      if (mod && e.shiftKey && key === "h") return act("node.hide");
      if (mod && e.shiftKey && key === "l") return act("node.lock");
      if (key === "delete" || key === "backspace") return act("edit.delete");
      if (e.shiftKey && e.code === "Digit1") return act("view.fit");
      if (e.shiftKey && e.code === "Digit2") return act("view.selection");
      if (e.shiftKey && key === "a") return act("layout.row");
      if (key === "escape") {
        if (tool !== "select") return setTool("select");
        return setSelection([]);
      }
      if (key.startsWith("arrow") && doc && selection.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        const changes = selection
          .map((s) => doc.nodes[s])
          .filter((n) => n && !n.locked && !doc.nodes[n.parent ?? ""]?.layout)
          .map((n) => ({ id: n.id, from: { x: n.x, y: n.y, width: n.width, height: n.height }, to: moveRect(n, dx, dy) }));
        const command = geometryCommand(changes);
        if (command) void run([command]);
        return;
      }
      if (!mod && !e.shiftKey && KEY_TOOL[key]) setTool(KEY_TOOL[key]);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === " ") setSpaceDown(false);
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  });

  // ---------- pictures ----------
  const pickImage = (target: { container: string; at: Point } | { replace: string }) => {
    placing.current = target;
    fileInput.current?.click();
  };
  const onFile = async (file: File | undefined) => {
    const target = placing.current;
    placing.current = null;
    if (!file || !target) return;
    try {
      const { src } = await api.addDesignImage(id, { name: file.name, data: await toBase64(file) });
      if ("replace" in target) {
        await run([{ name: "node.update", params: { id: target.replace, props: { image: { src } } } }]);
        return;
      }
      const container = doc?.nodes[target.container];
      const props: Record<string, unknown> = { name: file.name.replace(/\.[^.]+$/, ""), image: { src, fit: "cover" } };
      if (!container?.layout) Object.assign(props, target.at);
      await run([{ name: "node.create", params: { type: "image", parent: target.container, props } }]);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const exportFile = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/design/export.bwadesain`, { headers: { "x-bwa-client": CLIENT_ID } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const disposition = res.headers.get("content-disposition") ?? "";
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1] ?? "desain.bwadesain");
      downloadBlob(name, await res.blob());
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const back = projectHref(id, project.topology ? "topology" : "idea");
  if (error) {
    return (
      <div className="design-shell items-center justify-center p-6 text-center">
        <p className="max-w-[460px] text-[15px] text-ink">{error}</p>
        <a href={back} className="btn btn-secondary mt-4">
          Kembali ke proyek
        </a>
      </div>
    );
  }
  if (!data || !doc || !pageId) return <div className="design-shell items-center justify-center text-steel">Memuat desain…</div>;

  return (
    <div className="design-shell">
      <header className="design-top">
        <div className="flex min-w-0 items-center gap-2">
          <a href={back} className="design-icon-btn" aria-label="Kembali ke proyek" title="Kembali ke proyek">
            <ChevronLeft size={18} />
          </a>
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-brand">BWADesain</div>
            <div className="truncate text-[13.5px] font-semibold text-ink">{doc.name}</div>
          </div>
        </div>
        <div className="flex items-center gap-0.5" role="toolbar" aria-label="Alat">
          {TOOLS.map(({ tool: t, label, key, Icon }) => (
            <button key={t} type="button" className={cx("design-tool", tool === t && "is-active")} aria-pressed={tool === t} title={key ? `${label} (${key})` : label} aria-label={label} onClick={() => setTool(t)}>
              <Icon size={17} />
            </button>
          ))}
        </div>
        <div className="flex items-center justify-end gap-1">
          <button type="button" className="design-icon-btn" disabled={!data.canUndo} onClick={() => void undo()} title={data.canUndo ? `Batalkan ${data.undoLabel} (Ctrl+Z)` : "Tidak ada yang bisa dibatalkan"} aria-label="Batalkan">
            <Undo2 size={16} />
          </button>
          <button type="button" className="design-icon-btn" disabled={!data.canRedo} onClick={() => void undo(true)} title={data.canRedo ? `Ulangi ${data.redoLabel} (Ctrl+Y)` : "Tidak ada yang bisa diulangi"} aria-label="Ulangi">
            <Redo2 size={16} />
          </button>
          <button type="button" className="design-zoom" onClick={fit} title="Pas ke layar (Shift+1)">
            {Math.round(viewport.zoom * 100)}%
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void exportFile()} title="Unduh satu berkas .bwadesain untuk dibagikan">
            <Download size={14} /> Ekspor
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <LayersPanel doc={doc} pageId={pageId} onPage={(p) => (setPageId(p), setSelection([]), (fitted.current = false))} selection={selection} onSelect={setSelection} run={run} />
        <Canvas
          doc={doc}
          pageId={pageId}
          selection={selection}
          onSelect={setSelection}
          tool={tool}
          onToolDone={() => setTool("select")}
          run={run}
          view={viewport}
          setView={setViewport}
          onSize={setSize}
          assetUrl={(src) => `/api/projects/${id}/design/${src}`}
          editingText={editingText}
          setEditingText={setEditingText}
          spaceDown={spaceDown}
          onPlaceImage={(container, at) => pickImage({ container, at })}
          onRefuse={(message) => toast(message, "error")}
          onMeasure={setSelectedBox}
        />
        <PropertiesPanel doc={doc} selection={selection} measured={selectedBox} run={run} onReplaceImage={(nodeId) => pickImage({ replace: nodeId })} />
      </div>

      {/* The command bar: the palette now; in stage D-6 it also takes requests for the AI. */}
      <button type="button" className="design-command-bar" onClick={() => setPalette(true)}>
        <Search size={15} />
        <span>Cari perintah…</span>
        <span className="kbd">/</span>
        <span className="kbd">Ctrl+K</span>
      </button>

      <PaletteDialog open={palette} onClose={() => setPalette(false)} onRun={perform} />
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="sr-only"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
