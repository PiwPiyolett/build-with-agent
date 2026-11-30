// BWADesain: the Figma-like design screen, full window. Top: back, name, tools, undo, zoom, export. Left: pages and
// layers. Middle: the canvas. Right: properties. Bottom: the command bar (the palette now; the AI in stage D-6).
// The design lives in BWA's back end on this computer; every change here is a command sent there.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronLeft,
  Circle,
  Frame,
  Hand,
  Image as ImageIcon,
  MousePointer2,
  Redo2,
  Smartphone,
  Square,
  Star,
  Type,
  Play,
  ShieldCheck,
  Sparkles,
  Undo2,
} from "lucide-react";
import { inCopy, isMainComponent, newNodeId, type Command, type DesignDocument } from "../../shared/design/index";
import type { DesignView, Project } from "../../shared/types";
import { useConfirm, useToast } from "../components/ui";
import { api, CLIENT_ID } from "../lib/api";
import { cx, downloadBlob, toBase64 } from "../lib/format";
import { navigate, projectHref } from "../lib/router";
import { Canvas, type Tool } from "./Canvas";
import { geometryCommand, moveRect } from "./geometry";
import { LayersPanel, type LeftTab } from "./LayersPanel";
import { PaletteDialog } from "./PaletteDialog";
import { PropertiesPanel } from "./PropertiesPanel";
import { VariablesDialog } from "./VariablesDialog";
import { PlayMode } from "./PlayMode";
import { AiBar } from "./AiBar";
import { AssistantPanel } from "./AssistantPanel";
import { AuditPanel } from "./AuditPanel";
import { useDesignAi } from "./useDesignAi";
import { ExportMenu, type ExportKind } from "./ExportMenu";
import { useApp } from "../App";
import { NEW_LINK } from "./PrototypePanel";
import type { RightTab } from "./PropertiesPanel";
import { isScreen } from "../../shared/design/prototype";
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

export default function DesignStage({ project, setProject }: { project: Project; setProject: (p: Project) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  /** PNG, SVG and PDF are drawn by the desktop app's hidden window. */
  const { desktop } = useApp();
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
  const [leftTab, setLeftTab] = useState<LeftTab>("layers");
  const [variablesOpen, setVariablesOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>("design");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const ai = useDesignAi(project.id, setProject);
  /** Play mode, from this screen (or the page's start screen when undefined) */
  const [playing, setPlaying] = useState<{ from?: string } | null>(null);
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

  /** Shows a layer on its own page, selected and in view (the main component of a copy, say). */
  const goTo = (nodeId: string) => {
    if (!doc) return;
    let page = nodeId;
    while (doc.nodes[page]?.parent) page = doc.nodes[page].parent as string;
    let top = nodeId;
    while (doc.nodes[top]?.parent && doc.nodes[top].parent !== page) top = doc.nodes[top].parent as string;
    const n = doc.nodes[top];
    setPageId(page);
    setSelection([nodeId]);
    setLeftTab("layers");
    if (n) setViewport(fitTo({ x: n.x, y: n.y, width: n.width, height: n.height }, size, 96));
  };

  /** The screen or frame a new copy goes into: the selection's, never a copy or a variant set. */
  const holderForCopy = (): string | null => {
    if (!doc) return null;
    for (let at: string | null = selection[0] ?? null; at; at = doc.nodes[at]?.parent ?? null) {
      const n = doc.nodes[at];
      if (n && ["screen", "frame", "component"].includes(n.type) && !inCopy(n)) return at;
    }
    return null;
  };

  /** Places a copy of a component (from the Aset tab) in the selected screen or frame, and selects it. */
  const placeCopy = async (componentId: string) => {
    if (!doc) return;
    const holder = holderForCopy();
    const component = doc.nodes[componentId];
    if (!holder || !component) {
      toast("Pilih dulu layar atau bingkai tujuannya, lalu klik komponennya.", "error");
      return;
    }
    const box = doc.nodes[holder];
    const copyId = newNodeId(doc.nodes);
    // A component that fills its auto layout row has no size of its own (only a leftover number): outside auto
    // layout the copy takes the size the component shows on the canvas, fixed on that axis.
    const sized: Record<string, unknown> = {};
    const shown = document.querySelector(`[data-node="${componentId}"]`)?.getBoundingClientRect();
    if (!box.layout && shown) {
      const sizing = { ...component.sizing };
      if (sizing.horizontal === "fill") (sized.width = Math.round(shown.width / viewport.zoom)), (sizing.horizontal = "fixed");
      if (sizing.vertical === "fill") (sized.height = Math.round(shown.height / viewport.zoom)), (sizing.vertical = "fixed");
      if (Object.keys(sized).length) sized.sizing = sizing;
    }
    const width = (sized.width as number | undefined) ?? component.width;
    const height = (sized.height as number | undefined) ?? component.height;
    const at = box.layout ? {} : { x: Math.max(0, Math.round((box.width - width) / 2)), y: Math.max(0, Math.round((box.height - height) / 2)) };
    if (await run([{ name: "node.create", params: { type: "instance", parent: holder, id: copyId, props: { componentId, ...sized, ...at } } }])) setSelection([copyId]);
  };

  /**
   * Ctrl+Alt+K: a frame becomes a component; other objects (or several) are wrapped in a new component around them,
   * as Figma does, in one Ctrl+Z step.
   */
  const makeComponent = async () => {
    if (!doc) return;
    const picked = selection.map((s) => doc.nodes[s]).filter(Boolean);
    if (!picked.length) return toast("Pilih bingkai atau objek yang mau dijadikan komponen.", "error");
    if (picked.length === 1 && picked[0].type === "frame") {
      // A frame that hugs or fills has only a leftover stored size; the size it shows becomes the component's own, so
      // its copies (and a copy that is reset) look the same as the component.
      const f = picked[0];
      const shown = f.sizing.horizontal !== "fixed" || f.sizing.vertical !== "fixed" ? document.querySelector(`[data-node="${f.id}"]`)?.getBoundingClientRect() : null;
      const seen = shown ? { width: Math.round(shown.width / viewport.zoom), height: Math.round(shown.height / viewport.zoom) } : null;
      const refresh = seen && (seen.width !== f.width || seen.height !== f.height) ? [{ name: "node.update", params: { id: f.id, props: seen } }] : [];
      return void run([...refresh, { name: "node.convert", params: { id: f.id, to: "component" } }]);
    }
    const parent = doc.nodes[picked[0].parent ?? ""];
    if (!parent || picked.some((n) => n.parent !== parent.id) || parent.layout || picked.some((n) => inCopy(n) || n.type === "screen")) {
      return toast("Pilih satu bingkai, atau objek-objek dalam bingkai yang sama (bukan di dalam auto layout atau salinan).", "error");
    }
    const left = Math.min(...picked.map((n) => n.x));
    const top = Math.min(...picked.map((n) => n.y));
    const width = Math.max(...picked.map((n) => n.x + n.width)) - left;
    const height = Math.max(...picked.map((n) => n.y + n.height)) - top;
    const id = newNodeId(doc.nodes);
    const ordered = parent.children.filter((c) => picked.some((n) => n.id === c));
    const ok = await run([
      { name: "node.create", params: { type: "frame", parent: parent.id, id, index: parent.children.indexOf(ordered[0]), props: { name: picked.length === 1 ? picked[0].name : "Komponen", x: left, y: top, width, height, fills: [] } } },
      ...ordered.map((c) => ({ name: "node.move", params: { id: c, parent: id } })),
      ...ordered.map((c) => ({ name: "node.update", params: { id: c, props: { x: doc.nodes[c].x - left, y: doc.nodes[c].y - top } } })),
      { name: "node.convert", params: { id, to: "component" } },
    ]);
    if (ok) setSelection([id]);
  };

  // The AI's changes reach the canvas as they happen: BWA announces each one, and the design is loaded again (one load
  // at a time; a change during a load loads once more afterwards).
  useEffect(() => {
    const events = new EventSource(`/api/projects/${id}/events`);
    let loading = false;
    let again = false;
    const reload = async () => {
      if (loading) return void (again = true);
      loading = true;
      try {
        do {
          again = false;
          setData(await api.design(id));
        } while (again);
      } catch {
        // The next change loads it again.
      } finally {
        loading = false;
      }
    };
    events.addEventListener("design", () => void reload());
    return () => events.close();
  }, [id]);

  /** An AI job from the command bar, the assistant or the audit; the design is loaded again when it ends. */
  const runAi = async (label: string, path: string, body?: unknown) => {
    await ai.start(label, path, body);
    try {
      setData(await api.design(id));
    } catch {
      // The live updates bring it.
    }
  };
  /** Batalkan: back to the version saved just before an AI job. Whether it worked, so the bar can drop its note. */
  const undoJob = async (n: number): Promise<boolean> => {
    try {
      const view = await api.restoreDesign(id, n);
      setData(view);
      // Our own request does not come back as a project event: the job's "undone" mark and the assistant's steps
      // come with the answer instead.
      setProject({ ...project, design: view.design });
      toast("Desain dikembalikan ke sebelum pekerjaan AI.", "success");
      return true;
    } catch (err) {
      toast((err as Error).message, "error");
      return false;
    }
  };

  /** Play from the selected screen (the one the selection is on), else from the page's start screen. */
  const play = () => {
    if (!doc || !pageId) return;
    const first = selection[0] ? topLevel(selection[0]) : undefined;
    setPlaying({ from: first && isScreen(doc, first) ? first : undefined });
  };

  /** A link dragged on the canvas: a click on `from` now leads to `screen` (keeping its transition if it had one). */
  const link = (from: string, screen: string) => {
    const node = doc?.nodes[from];
    if (!node) return;
    const steps = node.interactions ?? [];
    const old = steps.find((s) => s.trigger === "click");
    const step = { trigger: "click", action: "navigate", target: screen, transition: old?.transition ?? NEW_LINK.transition, duration: old?.duration ?? NEW_LINK.duration };
    void run([{ name: "node.update", params: { id: from, props: { interactions: [...steps.filter((s) => s.trigger !== "click"), step] } } }]);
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
      case "component.create":
        return void makeComponent();
      case "component.detach": {
        const copies = selected.filter((n) => n.type === "instance" && !n.source);
        if (!copies.length) return toast("Pilih salinan komponen yang mau dilepas.", "error");
        return void run(copies.map((n) => ({ name: "node.convert", params: { id: n.id, to: "frame" } })));
      }
      case "component.reset": {
        const inCopies = selected.filter((n) => inCopy(n));
        if (!inCopies.length) return toast("Pilih salinan komponen (atau lapisan di dalamnya) yang mau diatur ulang.", "error");
        return void run(inCopies.map((n) => ({ name: "instance.reset", params: { id: n.id } })));
      }
      case "component.combine": {
        const parts = selected.filter((n) => isMainComponent(n));
        if (parts.length < 1 || parts.length !== selected.length) return toast("Pilih komponen-komponen yang mau digabungkan sebagai varian.", "error");
        return void run([{ name: "variant.combine", params: { ids: parts.map((n) => n.id) } }]);
      }
      case "component.main": {
        const copy = selected.find((n) => n.type === "instance");
        if (!copy?.componentId) return toast("Pilih salinan komponen dulu.", "error");
        return goTo(copy.componentId);
      }
      case "ai.assistant":
        return setAssistantOpen(true);
      case "ai.audit":
        return setAuditOpen(true);
      case "view.play":
        return play();
      case "view.prototype":
        return setRightTab("prototype");
      case "view.motion":
        return setRightTab("motion");
      case "view.assets":
        return setLeftTab("assets");
      case "view.variables":
        return setVariablesOpen(true);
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
      if (typing(e) || palette || variablesOpen || playing) return;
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
      if (mod && e.altKey && key === "enter") return act("view.play");
      if (mod && e.altKey && key === "k") return act("component.create");
      if (mod && e.altKey && key === "b") return act("component.detach");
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

  /** Ekspor: PNG and SVG of one screen (the selected one, else the page's first), every screen as PDF, or .bwadesain. */
  const [exporting, setExporting] = useState(false);
  const exportScreen = (() => {
    if (!doc || !pageId) return null;
    const picked = selection[0] ? topLevel(selection[0]) : null;
    const sid = picked && doc.nodes[picked]?.type === "screen" ? picked : doc.nodes[pageId]?.children.find((c) => doc.nodes[c]?.type === "screen");
    return sid ? { id: sid, name: doc.nodes[sid].name } : null;
  })();
  const exportAs = async (kind: ExportKind) => {
    const screenQuery = exportScreen ? `?screen=${encodeURIComponent(exportScreen.id)}` : "";
    const url =
      kind === "bwadesain"
        ? `/api/projects/${id}/design/export.bwadesain`
        : kind === "pdf"
          ? `/api/projects/${id}/design/export/pdf`
          : `/api/projects/${id}/design/export/${kind === "svg" ? "svg" : "png"}${screenQuery}${kind === "png2" ? "&scale=2" : ""}`;
    setExporting(true);
    try {
      const res = await fetch(url, { headers: { "x-bwa-client": CLIENT_ID } });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const disposition = res.headers.get("content-disposition") ?? "";
      const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1] ?? "desain");
      downloadBlob(name, await res.blob());
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setExporting(false);
    }
  };

  /** Jadikan website: BWA writes the pages from the design, then the assistant adds behaviour (one Batalkan undoes both). */
  const toWebsite = async () => {
    // "Desain dulu" makes an empty website folder; only pages that are already there are worth asking about.
    if (
      project.website?.versions.length &&
      !(await confirm({
        title: "Tulis halaman website dari desain?",
        body: "Halaman website ditulis ulang dari layar-layar desain ini, lalu asisten AI menambahkan menu HP, tampilan responsif, dan tautan. Versi website sebelumnya disimpan dulu, jadi bisa dibatalkan di layar Website.",
        confirmLabel: "Jadikan website",
      }))
    ) {
      return;
    }
    if (await ai.start("Website", "/agents/website/from-design")) navigate(projectHref(id, "website"));
  };
  /** Bagi jadi task on the App path: Agent 3 splits the work, and the tasks that build a screen point at it. */
  const toTasks = async () => {
    if (project.tasks.length) {
      const done = project.tasks.filter((t) => t.status === "done").length;
      const ok = await confirm({
        title: "Bagi ulang semua task?",
        body: `Backlog lama (${project.tasks.length} task${done ? `, ${done} sudah selesai` : ""}) akan diganti hasil baru dari Agent 3. Status centangnya ikut hilang.`,
        confirmLabel: "Bagi ulang",
        danger: done > 0,
      });
      if (!ok) return;
    }
    if (await ai.start("Task", "/agents/tasks/generate")) navigate(projectHref(id, "tasks"));
  };
  const kind = project.design?.kind;
  const next =
    kind === "website" || kind === "solo"
      ? { label: "Jadikan website", title: "BWA menulis halaman website dari desain ini, lalu asisten AI menambahkan menu HP, tampilan responsif, dan tautan", run: toWebsite }
      : kind === "app" && project.brief && project.topology
        ? { label: project.tasks.length ? "Bagi ulang task" : "Bagi jadi task", title: "Agent 3 membagi pekerjaan jadi task; task yang membangun layar merujuk ke layar desain ini", run: toTasks }
        : null;

  // A design on its own has no other step to go back to: Riwayat is where it was opened from.
  const back = project.design?.kind === "solo" ? "#/riwayat" : projectHref(id, project.topology ? "topology" : "idea");
  const backLabel = project.design?.kind === "solo" ? "Kembali ke Riwayat" : "Kembali ke proyek";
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
          <a href={back} className="design-icon-btn" aria-label={backLabel} title={backLabel}>
            <ChevronLeft size={18} />
          </a>
          <div className="min-w-0">
            <div className="truncate text-[10.5px] font-semibold uppercase tracking-[0.06em] text-brand">BWADesain</div>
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
          <button type="button" className={cx("design-icon-btn", assistantOpen && "is-active")} onClick={() => (setAuditOpen(false), setAssistantOpen((o) => !o))} title="Buat desain dengan AI" aria-label="Buat desain dengan AI">
            <Sparkles size={16} />
          </button>
          <button type="button" className={cx("design-icon-btn", auditOpen && "is-active")} onClick={() => (setAssistantOpen(false), setAuditOpen((o) => !o))} title="Audit desain" aria-label="Audit desain">
            <ShieldCheck size={16} />
          </button>
          <button type="button" className="design-icon-btn" onClick={play} title="Putar prototipe (Ctrl+Alt+Enter)" aria-label="Putar prototipe">
            <Play size={16} />
          </button>
          <button type="button" className="design-zoom" onClick={fit} title="Pas ke layar (Shift+1)">
            {Math.round(viewport.zoom * 100)}%
          </button>
          <ExportMenu screen={exportScreen} desktop={desktop} busy={exporting} onExport={(kind) => void exportAs(kind)} />
          {next && (
            <button type="button" className="btn btn-primary btn-sm gap-1" onClick={() => void next.run()} disabled={!!ai.running} title={next.title}>
              {next.label} <ArrowRight size={14} />
            </button>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <LayersPanel
          doc={doc}
          pageId={pageId}
          onPage={(p) => (setPageId(p), setSelection([]), (fitted.current = false))}
          selection={selection}
          onSelect={setSelection}
          run={run}
          tab={leftTab}
          onTab={setLeftTab}
          onPlace={(componentId) => void placeCopy(componentId)}
          onOpenVariables={() => setVariablesOpen(true)}
        />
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
          prototype={rightTab === "prototype"}
          onLink={link}
        />
        <PropertiesPanel
          doc={doc}
          selection={selection}
          measured={selectedBox}
          run={run}
          onReplaceImage={(nodeId) => pickImage({ replace: nodeId })}
          onGoTo={goTo}
          onMakeComponent={() => void makeComponent()}
          tab={rightTab}
          onTab={setRightTab}
          pageId={pageId}
          onPlay={play}
          onRefuse={(message) => toast(message, "error")}
        />
      </div>
      {variablesOpen && <VariablesDialog doc={doc} run={run} onClose={() => setVariablesOpen(false)} />}
      {playing && <PlayMode doc={doc} pageId={pageId} from={playing.from} assetUrl={(src) => `/api/projects/${id}/design/${src}`} onClose={() => setPlaying(null)} />}

      {/* The command bar: the palette now; in stage D-6 it also takes requests for the AI. */}
      <AiBar
        project={project}
        doc={doc}
        selection={selection}
        running={ai.running}
        error={ai.error}
        onClearError={ai.clearError}
        onSend={(body) => void runAi("Revisi", "/agents/design/revise", body)}
        onCancel={ai.cancel}
        onPalette={() => setPalette(true)}
        onUndoJob={undoJob}
        setProject={setProject}
        onRefuse={(message) => toast(message, "error")}
      />
      {assistantOpen && (
        <AssistantPanel
          project={project}
          busy={!!ai.running}
          onRun={(label, path, body) => void runAi(label, path, body)}
          onApprove={() => void api.approveDesignSystem(id).then(setProject, (err: Error) => toast(err.message, "error"))}
          onClose={() => setAssistantOpen(false)}
        />
      )}
      {auditOpen && (
        <AuditPanel
          project={project}
          doc={doc}
          pageId={pageId}
          zoom={viewport.zoom}
          busy={!!ai.running}
          onGoTo={goTo}
          onReview={(findings) => void runAi("Tinjauan", "/agents/design/review", { findings })}
          onClose={() => setAuditOpen(false)}
        />
      )}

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
