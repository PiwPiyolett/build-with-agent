// The left panel: the design's pages, then two tabs like Figma's. Lapisan: the layers of the current page as a tree
// (clicking selects, double-clicking renames, the eye and lock buttons hide or lock). Aset: the design's components to
// place as copies, and the Variabel window. Every change is a command.
import { useState } from "react";
import { Boxes, ChevronDown, ChevronRight, Circle, Component, Diamond, Eye, EyeOff, Frame, Hexagon, Image, Lock, Plus, Smartphone, Square, Star, Type, Unlock } from "lucide-react";
import type { Command, DesignDocument, NodeType } from "../../shared/design/index";
import { inCopy, isMainComponent, newNodeId } from "../../shared/design/index";
import { cx } from "../lib/format";
import { COMPONENT_COLOR } from "./NodeView";

const TYPE_ICON: Record<NodeType, typeof Square> = {
  page: Square,
  screen: Smartphone,
  frame: Frame,
  component: Component,
  instance: Diamond,
  componentSet: Boxes,
  rect: Square,
  ellipse: Circle,
  text: Type,
  image: Image,
  icon: Star,
};

export type LeftTab = "layers" | "assets";

interface Props {
  doc: DesignDocument;
  pageId: string;
  onPage: (id: string) => void;
  selection: string[];
  onSelect: (ids: string[]) => void;
  run: (commands: Command[]) => Promise<boolean>;
  tab: LeftTab;
  onTab: (tab: LeftTab) => void;
  /** places a copy of this component (in the selected screen or frame) */
  onPlace: (componentId: string) => void;
  onOpenVariables: () => void;
}

export function LayersPanel({ doc, pageId, onPage, selection, onSelect, run, tab, onTab, onPlace, onOpenVariables }: Props) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);

  const toggle = (id: string) =>
    setClosed((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rename = (id: string, name: string) => {
    setRenaming(null);
    const clean = name.trim();
    if (clean && clean !== doc.nodes[id]?.name) void run([{ name: "node.update", params: { id, props: { name: clean } } }]);
  };

  const addPage = () => {
    const id = newNodeId(doc.nodes);
    void run([{ name: "node.create", params: { type: "page", parent: null, id, props: { name: `Halaman ${doc.pages.length + 1}` } } }]).then((ok) => ok && onPage(id));
  };

  /** Figma lists the frontmost layer first, so children are shown last-to-first. */
  const row = (id: string, depth: number) => {
    const node = doc.nodes[id];
    if (!node) return null;
    const Icon = TYPE_ICON[node.type];
    const open = !closed.has(id);
    const selected = selection.includes(id);
    const kids = [...node.children].reverse();
    return (
      <li key={id}>
        <div
          className={cx("layer-row group", selected && "is-selected", !node.visible && "is-hidden", (node.type === "component" || node.type === "componentSet" || node.type === "instance") && "is-component")}
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={(e) => onSelect(e.shiftKey ? (selected ? selection.filter((s) => s !== id) : [...selection, id]) : [id])}
          onDoubleClick={() => setRenaming(id)}
        >
          <button type="button" className={cx("layer-caret", !kids.length && "invisible")} onClick={(e) => (e.stopPropagation(), toggle(id))} aria-label={open ? "Tutup" : "Buka"}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <Icon size={13} className="shrink-0 opacity-70" />
          {renaming === id ? (
            <input
              autoFocus
              defaultValue={node.name}
              className="layer-rename"
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => rename(id, e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                if (e.key === "Escape") setRenaming(null);
              }}
            />
          ) : (
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
          )}
          <button
            type="button"
            className={cx("layer-toggle", node.locked ? "opacity-100" : "opacity-0 group-hover:opacity-100")}
            onClick={(e) => (e.stopPropagation(), void run([{ name: "node.update", params: { id, props: { locked: !node.locked } } }]))}
            aria-label={node.locked ? "Buka kunci" : "Kunci"}
          >
            {node.locked ? <Lock size={12} /> : <Unlock size={12} />}
          </button>
          <button
            type="button"
            className={cx("layer-toggle", node.visible ? "opacity-0 group-hover:opacity-100" : "opacity-100")}
            onClick={(e) => (e.stopPropagation(), void run([{ name: "node.update", params: { id, props: { visible: !node.visible } } }]))}
            aria-label={node.visible ? "Sembunyikan" : "Tampilkan"}
          >
            {node.visible ? <Eye size={12} /> : <EyeOff size={12} />}
          </button>
        </div>
        {open && kids.length > 0 && <ul>{kids.map((child) => row(child, depth + 1))}</ul>}
      </li>
    );
  };

  const page = doc.nodes[pageId];
  return (
    <aside className="design-panel design-left" aria-label="Halaman dan lapisan">
      <div className="design-panel-head">
        <span>Halaman</span>
        <button type="button" className="design-icon-btn" onClick={addPage} aria-label="Tambah halaman" title="Tambah halaman">
          <Plus size={14} />
        </button>
      </div>
      <ul className="mb-2">
        {doc.pages.map((id) => (
          <li key={id}>
            <button type="button" className={cx("page-row", id === pageId && "is-selected")} onClick={() => onPage(id)}>
              {doc.nodes[id]?.name}
            </button>
          </li>
        ))}
      </ul>
      <div className="design-tabs border-t border-rule-2 pt-[2px]" role="tablist" aria-label="Panel kiri">
        {(
          [
            ["layers", "Lapisan"],
            ["assets", "Aset"],
          ] as [LeftTab, string][]
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={cx("design-tab", tab === key && "is-active")} onClick={() => onTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "layers" ? (
        <ul className="min-h-0 flex-1 overflow-y-auto pb-4 pt-1">
          {page?.children.length ? (
            [...page.children].reverse().map((id) => row(id, 0))
          ) : (
            <li className="px-3 py-2 text-[12px] text-steel">Belum ada layar. Pilih alat Layar (atau tekan /) lalu klik di kanvas.</li>
          )}
        </ul>
      ) : (
        <Assets doc={doc} onPlace={onPlace} onOpenVariables={onOpenVariables} />
      )}
    </aside>
  );
}

/** The Aset tab: components by page (a variant set as one entry), and the way to the Variabel window. */
function Assets({ doc, onPlace, onOpenVariables }: { doc: DesignDocument; onPlace: (componentId: string) => void; onOpenVariables: () => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const groups = doc.pages.map((pageId) => {
    const found: { id: string; name: string; variants: number; place: string }[] = [];
    const walk = (id: string) => {
      const n = doc.nodes[id];
      if (!n || inCopy(n)) return;
      if (n.type === "componentSet") {
        const first = n.children.find((c) => isMainComponent(doc.nodes[c]));
        if (first) found.push({ id: n.id, name: n.name, variants: n.children.length, place: first });
        return;
      }
      if (isMainComponent(n)) {
        found.push({ id: n.id, name: n.name, variants: 0, place: n.id });
        return;
      }
      for (const child of n.children) walk(child);
    };
    for (const child of doc.nodes[pageId]?.children ?? []) walk(child);
    return { pageId, items: found.filter((f) => !q || f.name.toLowerCase().includes(q)) };
  });
  const variableCount = Object.keys(doc.variables).length;
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <button type="button" className="asset-row mt-2" onClick={onOpenVariables}>
        <Hexagon size={14} className="text-steel" />
        <span className="flex-1">Variabel</span>
        <span className="asset-variants">{variableCount ? `${variableCount} · ${doc.modes.length} mode` : "Buat"}</span>
      </button>
      <div className="px-2 pb-1 pt-2">
        <input
          className="prop-input w-full rounded-[6px] bg-wash px-2 py-1 text-[12.5px]"
          placeholder="Cari komponen"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Cari komponen"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {total === 0 ? (
          <p className="px-3 py-2 text-[12px] leading-relaxed text-steel">
            {q ? "Tidak ada komponen dengan nama itu." : "Belum ada komponen. Pilih sebuah bingkai, lalu Jadikan komponen (Ctrl+Alt+K)."}
          </p>
        ) : (
          groups.map(
            (g) =>
              g.items.length > 0 && (
                <div key={g.pageId}>
                  {doc.pages.length > 1 && <div className="design-panel-head">{doc.nodes[g.pageId]?.name}</div>}
                  {g.items.map((item) => (
                    <button key={item.id} type="button" className="asset-row" onClick={() => onPlace(item.place)} title="Taruh salinannya di layar atau bingkai yang dipilih">
                      {item.variants ? <Boxes size={14} style={{ color: COMPONENT_COLOR }} /> : <Component size={14} style={{ color: COMPONENT_COLOR }} />}
                      <span className="min-w-0 flex-1 truncate">{item.name}</span>
                      {item.variants > 0 && <span className="asset-variants">{item.variants} varian</span>}
                    </button>
                  ))}
                </div>
              ),
          )
        )}
      </div>
    </div>
  );
}
