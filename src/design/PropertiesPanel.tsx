// The right panel, Desain tab: the selected layer's position and size, auto layout, paint, and text, image or icon
// settings. Each field sends a node.update when it is confirmed (Enter or leaving the field), so every edit is one
// Ctrl+Z step, like any other command.
import { useEffect, useState, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, Minus, Plus } from "lucide-react";
import type { AutoLayout, Command, DesignDocument, DesignNode, Paint, SizeMode } from "../../shared/design/index";
import { cx } from "../lib/format";
import { isMainComponent } from "../../shared/design/index";
import { ComponentSection } from "./ComponentSection";
import { MotionPanel } from "./MotionPanel";
import { PrototypePanel } from "./PrototypePanel";
import { shownSize } from "./geometry";
import { modeOf, tieProps, untieProps, VarChip, VarPicker } from "./VariableBits";
import type { Rect } from "./viewport";

const FONTS = ["Inter", "Plus Jakarta Sans", "Poppins", "Montserrat", "Nunito", "Roboto", "Open Sans", "Lato", "Playfair Display", "Merriweather", "system-ui"];
const SIZE_LABEL: Record<SizeMode, string> = { fixed: "Tetap", hug: "Mengikuti isi", fill: "Mengisi" };
const NEW_LAYOUT: AutoLayout = { mode: "column", gap: 12, padding: [16, 16, 16, 16], align: "start", justify: "start", wrap: false };

/** A number that is sent when confirmed, not on every keystroke. */
function NumberField({ label, value, onCommit, min, max, disabled, suffix, className }: { label: string; value: number; onCommit: (n: number) => void; min?: number; max?: number; disabled?: boolean; suffix?: string; className?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(Math.round(value * 100) / 100)), [value]);
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
      setText(String(value));
      return;
    }
    if (n !== value) onCommit(n);
  };
  return (
    <label className={cx("prop-field", disabled && "opacity-50", className)}>
      <span className="prop-label">{label}</span>
      <input
        className="prop-input"
        value={text}
        disabled={disabled}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
      />
      {suffix && <span className="prop-suffix">{suffix}</span>}
    </label>
  );
}

/** A colour as a swatch (the system picker) and its hex code. */
function ColorField({ value, onCommit }: { value: string; onCommit: (hex: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (hex: string) => {
    const clean = hex.trim().toLowerCase();
    const full = /^#?[0-9a-f]{6}([0-9a-f]{2})?$/.test(clean) ? (clean.startsWith("#") ? clean : `#${clean}`) : null;
    if (full && full !== value) onCommit(full);
    else setText(value);
  };
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5">
      <input type="color" className="prop-swatch" value={value.slice(0, 7)} onChange={(e) => commit(e.target.value + value.slice(7))} aria-label="Pilih warna" />
      <input
        className="prop-input min-w-0 flex-1 font-mono text-[11.5px]"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label="Kode warna"
      />
    </div>
  );
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <label className="prop-field">
      <span className="prop-label">{label}</span>
      <select className="prop-input" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section className="prop-section">
      <div className="prop-section-head">
        <span>{title}</span>
        {action}
      </div>
      {children && <div className="space-y-1.5">{children}</div>}
    </section>
  );
}

interface Props {
  doc: DesignDocument;
  selection: string[];
  /** the selected layer's laid-out box from the canvas: hugging and filling layers show this size */
  measured: Rect | null;
  run: (commands: Command[]) => Promise<boolean>;
  onReplaceImage: (id: string) => void;
  /** shows a layer on its own page (the main component of a copy) */
  onGoTo: (id: string) => void;
  /** Jadikan komponen (Ctrl+Alt+K) for the selection */
  onMakeComponent: () => void;
  tab: RightTab;
  onTab: (tab: RightTab) => void;
  pageId: string;
  onPlay: () => void;
  onRefuse: (message: string) => void;
}

export type RightTab = "design" | "prototype" | "motion";
const RIGHT_TABS: [RightTab, string][] = [
  ["design", "Desain"],
  ["prototype", "Prototipe"],
  ["motion", "Gerak"],
];

/** The panel's tabs, like Figma's Design and Prototype (plus BWA's Gerak). */
function Tabs({ tab, onTab, name }: { tab: RightTab; onTab: (tab: RightTab) => void; name?: string }) {
  return (
    <>
      <div className="design-tabs" role="tablist" aria-label="Panel properti">
        {RIGHT_TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={cx("design-tab", tab === key && "is-active")} onClick={() => onTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {name && <div className="truncate px-3 pb-1 pt-1.5 text-[11.5px] text-steel">{name}</div>}
    </>
  );
}

/** Several main components side by side, not in a set yet: they can become one variant set. */
const combinable = (doc: DesignDocument, ids: string[]) => {
  const nodes = ids.map((id) => doc.nodes[id]);
  return (
    nodes.length > 1 &&
    nodes.every((n) => n && isMainComponent(n) && n.parent === nodes[0].parent) &&
    doc.nodes[nodes[0].parent ?? ""]?.type !== "componentSet"
  );
};

export function PropertiesPanel({ doc, selection, measured, run, onReplaceImage, onGoTo, onMakeComponent, tab, onTab, pageId, onPlay, onRefuse }: Props) {
  const one = selection.length === 1 ? doc.nodes[selection[0]] : undefined;
  if (tab === "prototype") {
    return (
      <aside className="design-panel design-right" aria-label="Properti">
        <Tabs tab={tab} onTab={onTab} name={one?.name} />
        <PrototypePanel doc={doc} pageId={pageId} node={one ?? null} run={run} onPlay={onPlay} />
      </aside>
    );
  }
  if (tab === "motion") {
    return (
      <aside className="design-panel design-right" aria-label="Properti">
        <Tabs tab={tab} onTab={onTab} name={one?.name} />
        {one ? <MotionPanel node={one} run={run} onRefuse={onRefuse} /> : <p className="px-3 pt-2 text-[12.5px] leading-relaxed text-steel">Pilih satu lapisan untuk mengatur geraknya: saat muncul, saat kursor di atasnya, saat digulir, efek teks, atau gradien bergerak.</p>}
      </aside>
    );
  }
  if (selection.length !== 1) {
    return (
      <aside className="design-panel design-right" aria-label="Properti">
        <Tabs tab={tab} onTab={onTab} />
        <p className="px-3 pt-2 text-[12.5px] leading-relaxed text-steel">
          {selection.length ? `${selection.length} objek dipilih. Geser bersama-sama, atau pilih satu untuk mengubah propertinya.` : "Pilih objek di kanvas untuk mengubah propertinya. Tekan Ctrl+K untuk mencari perintah."}
        </p>
        {combinable(doc, selection) && (
          <div className="px-3 pt-3">
            <button type="button" className="btn btn-secondary btn-sm w-full" onClick={() => void run([{ name: "variant.combine", params: { ids: selection } }])}>
              Gabungkan sebagai varian
            </button>
          </div>
        )}
      </aside>
    );
  }
  const node = doc.nodes[selection[0]];
  if (!node) return null;
  const parent = node.parent ? doc.nodes[node.parent] : null;
  const inFlow = !!parent?.layout;
  const shown = shownSize(node, measured);
  const set = (props: Partial<DesignNode> | Record<string, unknown>) => void run([{ name: "node.update", params: { id: node.id, props } }]);
  const isContainer = node.type === "screen" || node.type === "frame" || node.type === "component";
  const paintable = node.type !== "text" && node.type !== "componentSet";
  const fills = node.fills;
  const setFill = (i: number, patch: Partial<Paint>) => set({ fills: fills.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const bound = (path: string) => !!node.bindings?.[path];
  const tie = (path: string) => (id: string) => set(tieProps(node, path, id));
  const untie = (path: string) => () => set(untieProps(doc, node, path));
  const chip = (path: string) => <VarChip doc={doc} node={node} path={path} onUntie={untie(path)} />;
  const hasMode = ["screen", "frame", "component", "instance"].includes(node.type) && doc.modes.length > 1;

  return (
    <aside className="design-panel design-right" aria-label="Properti">
      <Tabs tab={tab} onTab={onTab} name={node.name} />

      <ComponentSection doc={doc} node={node} run={run} onGoTo={onGoTo} onMakeComponent={onMakeComponent} />

      <Section title="Posisi dan ukuran">
        <div className="grid grid-cols-2 gap-1.5">
          <NumberField label="X" value={node.x} disabled={inFlow || node.type === "page"} onCommit={(x) => set({ x })} />
          <NumberField label="Y" value={node.y} disabled={inFlow || node.type === "page"} onCommit={(y) => set({ y })} />
          {/* Typing a size fixes that axis, as in Figma, so the number typed is the size kept. */}
          <NumberField label="L" value={shown.width} min={0} onCommit={(width) => set({ width, sizing: { horizontal: "fixed" } })} />
          <NumberField label="T" value={shown.height} min={0} onCommit={(height) => set({ height, sizing: { vertical: "fixed" } })} />
        </div>
        {(inFlow || node.layout || node.type === "text") && (
          <div className="grid grid-cols-2 gap-1.5">
            {(["horizontal", "vertical"] as const).map((axis) => (
              <Select<SizeMode>
                key={axis}
                label={axis === "horizontal" ? "↔" : "↕"}
                value={node.sizing[axis]}
                options={(["fixed", "hug", "fill"] as SizeMode[]).filter((m) => m !== "fill" || inFlow).map((m) => [m, SIZE_LABEL[m]])}
                onChange={(mode) => set({ sizing: { [axis]: mode } })}
              />
            ))}
          </div>
        )}
      </Section>

      {isContainer && (
        <Section
          title="Auto layout"
          action={
            node.layout ? (
              <button type="button" className="design-icon-btn" onClick={() => set({ layout: null })} aria-label="Lepas auto layout" title="Lepas auto layout">
                <Minus size={13} />
              </button>
            ) : (
              <button type="button" className="design-icon-btn" onClick={() => set({ layout: NEW_LAYOUT })} aria-label="Tambah auto layout" title="Tambah auto layout (Shift+A)">
                <Plus size={13} />
              </button>
            )
          }
        >
          {node.layout && (
            <>
              <Select label="Arah" value={node.layout.mode} options={[["row", "Baris"], ["column", "Kolom"]]} onChange={(mode) => set({ layout: { mode } })} />
              <div className="flex items-center gap-1.5">
                {bound("layout.gap") ? chip("layout.gap") : <NumberField label="Jarak" className="flex-1" value={node.layout.gap} min={0} onCommit={(gap) => set({ layout: { gap } })} />}
                {!bound("layout.gap") && <VarPicker doc={doc} kind="number" onPick={tie("layout.gap")} />}
              </div>
              <div className="flex items-center gap-1.5">
                {bound("layout.padding") ? (
                  chip("layout.padding")
                ) : (
                  <NumberField label="Padding" className="flex-1" value={node.layout.padding[0]} min={0} onCommit={(p) => set({ layout: { padding: [p, p, p, p] } })} />
                )}
                {!bound("layout.padding") && <VarPicker doc={doc} kind="number" onPick={tie("layout.padding")} />}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Select label="Rata" value={node.layout.align} options={[["start", "Awal"], ["center", "Tengah"], ["end", "Akhir"], ["stretch", "Penuh"]]} onChange={(align) => set({ layout: { align } })} />
                <Select label="Sebar" value={node.layout.justify} options={[["start", "Awal"], ["center", "Tengah"], ["end", "Akhir"], ["space-between", "Merata"]]} onChange={(justify) => set({ layout: { justify } })} />
              </div>
              <label className="flex items-center gap-2 px-1 text-[12px] text-ink-2">
                <input type="checkbox" checked={node.layout.wrap} onChange={(e) => set({ layout: { wrap: e.target.checked } })} /> Bungkus ke baris baru
              </label>
            </>
          )}
        </Section>
      )}

      <Section title="Tampilan">
        <NumberField label="Buram" value={Math.round(node.opacity * 100)} min={0} max={100} suffix="%" onCommit={(o) => set({ opacity: o / 100 })} />
        {paintable && node.type !== "ellipse" && (
          <div className="flex items-center gap-1.5">
            {bound("radius") ? (
              chip("radius")
            ) : (
              <NumberField label="Sudut" className="flex-1" value={Array.isArray(node.radius) ? node.radius[0] : node.radius} min={0} onCommit={(radius) => set({ radius })} />
            )}
            {!bound("radius") && <VarPicker doc={doc} kind="number" onPick={tie("radius")} />}
          </div>
        )}
        {hasMode && (
          <Select
            label="Mode"
            value={node.mode ?? ""}
            options={[
              ["", `Ikut induk (${doc.modes.find((m) => m.id === (node.parent ? modeOf(doc, node.parent) : doc.modes[0].id))?.name ?? doc.modes[0].name})`],
              ...doc.modes.map((m): [string, string] => [m.id, m.name]),
            ]}
            onChange={(mode) => set({ mode: mode || null })}
          />
        )}
      </Section>

      {paintable && (
        <Section
          title={node.type === "icon" ? "Warna ikon" : "Isi"}
          action={
            node.type !== "icon" || !fills.length ? (
              <button type="button" className="design-icon-btn" onClick={() => set({ fills: [...fills, { color: "#d9d9d9", opacity: 1 }] })} aria-label="Tambah isi">
                <Plus size={13} />
              </button>
            ) : null
          }
        >
          {fills.map((f, i) => (
            <div key={i} className="flex items-center gap-1.5">
              {bound(`fills.${i}`) ? chip(`fills.${i}`) : <ColorField value={f.color} onCommit={(color) => setFill(i, { color })} />}
              {!bound(`fills.${i}`) && <VarPicker doc={doc} kind="color" onPick={tie(`fills.${i}`)} />}
              <NumberField label="" className="w-[64px] shrink-0" value={Math.round(f.opacity * 100)} min={0} max={100} suffix="%" onCommit={(o) => setFill(i, { opacity: o / 100 })} />
              <button type="button" className="design-icon-btn" onClick={() => set({ fills: fills.filter((_, j) => j !== i) })} aria-label="Hapus isi">
                <Minus size={13} />
              </button>
            </div>
          ))}
        </Section>
      )}

      {paintable && node.type !== "icon" && (
        <Section
          title="Garis"
          action={
            node.strokes.length ? null : (
              <button type="button" className="design-icon-btn" onClick={() => set({ strokes: [{ color: "#1d1d1f", width: 1 }] })} aria-label="Tambah garis">
                <Plus size={13} />
              </button>
            )
          }
        >
          {node.strokes.map((s, i) => (
            <div key={i} className="flex items-center gap-1.5">
              {bound(`strokes.${i}`) ? chip(`strokes.${i}`) : <ColorField value={s.color} onCommit={(color) => set({ strokes: [{ ...s, color }] })} />}
              {!bound(`strokes.${i}`) && <VarPicker doc={doc} kind="color" onPick={tie(`strokes.${i}`)} />}
              <NumberField label="" className="w-[52px] shrink-0" value={s.width} min={0} onCommit={(width) => set({ strokes: [{ ...s, width }] })} />
              <button type="button" className="design-icon-btn" onClick={() => set({ strokes: [] })} aria-label="Hapus garis">
                <Minus size={13} />
              </button>
            </div>
          ))}
        </Section>
      )}

      {paintable && node.type !== "icon" && (
        <Section
          title="Bayangan"
          action={
            node.shadows.length ? (
              <button type="button" className="design-icon-btn" onClick={() => set({ shadows: [] })} aria-label="Hapus bayangan">
                <Minus size={13} />
              </button>
            ) : (
              <button type="button" className="design-icon-btn" onClick={() => set({ shadows: [{ x: 0, y: 4, blur: 12, spread: 0, color: "#0000001f" }] })} aria-label="Tambah bayangan">
                <Plus size={13} />
              </button>
            )
          }
        >
          {node.shadows[0] && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField label="X" value={node.shadows[0].x} onCommit={(x) => set({ shadows: [{ ...node.shadows[0], x }] })} />
                <NumberField label="Y" value={node.shadows[0].y} onCommit={(y) => set({ shadows: [{ ...node.shadows[0], y }] })} />
                <NumberField label="Blur" value={node.shadows[0].blur} min={0} onCommit={(blur) => set({ shadows: [{ ...node.shadows[0], blur }] })} />
                <NumberField label="Sebar" value={node.shadows[0].spread} onCommit={(spread) => set({ shadows: [{ ...node.shadows[0], spread }] })} />
              </div>
              <ColorField value={node.shadows[0].color} onCommit={(color) => set({ shadows: [{ ...node.shadows[0], color }] })} />
            </>
          )}
        </Section>
      )}

      {node.type === "text" && node.text && (
        <Section title="Teks" action={bound("text.font") ? null : <VarPicker doc={doc} kind="font" onPick={tie("text.font")} />}>
          {bound("text.font") ? (
            <div className="flex">{chip("text.font")}</div>
          ) : (
            <>
              <Select label="Huruf" value={node.text.fontFamily} options={[...new Set([node.text.fontFamily, ...FONTS])].map((f) => [f, f])} onChange={(fontFamily) => set({ text: { fontFamily } })} />
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField label="Ukuran" value={node.text.fontSize} min={1} onCommit={(fontSize) => set({ text: { fontSize } })} />
                <Select
                  label="Tebal"
                  value={String(node.text.fontWeight)}
                  options={["300", "400", "500", "600", "700", "800"].map((w) => [w, w])}
                  onChange={(w) => set({ text: { fontWeight: Number(w) } })}
                />
                <NumberField label="Baris" value={node.text.lineHeight} min={0.5} max={10} onCommit={(lineHeight) => set({ text: { lineHeight } })} />
                <NumberField label="Spasi" value={node.text.letterSpacing} onCommit={(letterSpacing) => set({ text: { letterSpacing } })} />
              </div>
            </>
          )}
          <div className="flex items-center gap-1.5">
            {bound("text.color") ? chip("text.color") : <ColorField value={node.text.color} onCommit={(color) => set({ text: { color } })} />}
            {!bound("text.color") && <VarPicker doc={doc} kind="color" onPick={tie("text.color")} />}
            {(["left", "center", "right"] as const).map((align) => {
              const Icon = align === "left" ? AlignLeft : align === "center" ? AlignCenter : AlignRight;
              return (
                <button key={align} type="button" className={cx("design-icon-btn", node.text!.align === align && "is-active")} onClick={() => set({ text: { align } })} aria-label={`Rata ${align}`}>
                  <Icon size={13} />
                </button>
              );
            })}
          </div>
        </Section>
      )}

      {node.type === "image" && node.image && (
        <Section title="Gambar">
          <Select label="Isi" value={node.image.fit} options={[["cover", "Penuh, terpotong"], ["contain", "Utuh"], ["fill", "Direntang"]]} onChange={(fit) => set({ image: { fit } })} />
          <button type="button" className="btn btn-secondary btn-sm w-full" onClick={() => onReplaceImage(node.id)}>
            {node.image.src ? "Ganti gambar" : "Pilih gambar"}
          </button>
        </Section>
      )}

      {node.type === "icon" && node.icon && (
        <Section title="Ikon">
          <label className="prop-field">
            <span className="prop-label">Nama</span>
            <input
              className="prop-input"
              defaultValue={node.icon.name}
              key={node.icon.name}
              onBlur={(e) => {
                const name = e.target.value.trim().toLowerCase();
                if (/^[a-z0-9-]+$/.test(name) && name !== node.icon!.name) set({ icon: { name } });
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <p className="px-1 text-[11px] text-steel">Nama ikon Lucide, misalnya shopping-cart, house, user.</p>
        </Section>
      )}
    </aside>
  );
}
