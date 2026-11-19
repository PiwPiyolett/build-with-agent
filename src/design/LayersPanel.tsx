// The left panel: the design's pages, and the layers of the current page as a tree, like Figma's. Clicking selects,
// double-clicking renames, and the eye and lock buttons hide or lock a layer. Every change is a command.
import { useState } from "react";
import { ChevronDown, ChevronRight, Circle, Component, Eye, EyeOff, Frame, Image, Lock, Plus, Smartphone, Square, Star, Type, Unlock } from "lucide-react";
import type { Command, DesignDocument, NodeType } from "../../shared/design/index";
import { newNodeId } from "../../shared/design/index";
import { cx } from "../lib/format";

const TYPE_ICON: Record<NodeType, typeof Square> = {
  page: Square,
  screen: Smartphone,
  frame: Frame,
  component: Component,
  instance: Component,
  rect: Square,
  ellipse: Circle,
  text: Type,
  image: Image,
  icon: Star,
};

interface Props {
  doc: DesignDocument;
  pageId: string;
  onPage: (id: string) => void;
  selection: string[];
  onSelect: (ids: string[]) => void;
  run: (commands: Command[]) => Promise<boolean>;
}

export function LayersPanel({ doc, pageId, onPage, selection, onSelect, run }: Props) {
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
          className={cx("layer-row group", selected && "is-selected", !node.visible && "is-hidden")}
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
      <div className="design-panel-head border-t border-rule-2 pt-2">
        <span>Lapisan</span>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto pb-4">
        {page?.children.length ? (
          [...page.children].reverse().map((id) => row(id, 0))
        ) : (
          <li className="px-3 py-2 text-[12px] text-steel">Belum ada layar. Pilih alat Layar (atau tekan /) lalu klik di kanvas.</li>
        )}
      </ul>
    </aside>
  );
}
