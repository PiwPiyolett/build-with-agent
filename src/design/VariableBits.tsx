// Tying a property to a design variable, as in Figma: a small hexagon button lists the variables that fit (colours for
// a colour, numbers for a corner or a gap, fonts for text), and a tied property shows the variable's name as a chip
// with a button to cut it loose (which writes the variable's value into the layer, so nothing jumps).
import { useEffect, useRef, useState } from "react";
import { Hexagon, Unlink } from "lucide-react";
import type { DesignDocument, DesignNode, DesignVariable, VariableKind } from "../../shared/design/model";
import { writtenValue } from "../../shared/design/variables";

/** The mode a layer shows: its own, else the nearest one above it, else the design's first. */
export function modeOf(doc: DesignDocument, id: string): string {
  for (let at: string | null = id; at; at = doc.nodes[at]?.parent ?? null) {
    const mode = doc.nodes[at]?.mode;
    if (mode && doc.modes.some((m) => m.id === mode)) return mode;
  }
  return doc.modes[0].id;
}

/** A variable's value in a mode (the first mode's when that mode has none), for showing it. */
export function valueIn(doc: DesignDocument, variable: DesignVariable, mode: string) {
  return variable.values[mode] ?? variable.values[doc.modes[0].id];
}

/** The props that tie `path` to a variable (all of the layer's other ties kept). */
export const tieProps = (node: DesignNode, path: string, variableId: string) => ({ bindings: { ...(node.bindings ?? {}), [path]: variableId } });

/** The props that cut `path` loose, writing in the value the layer shows now. */
export function untieProps(doc: DesignDocument, node: DesignNode, path: string) {
  const variable = doc.variables[node.bindings?.[path] ?? ""];
  const rest = Object.fromEntries(Object.entries(node.bindings ?? {}).filter(([p]) => p !== path));
  const written = variable ? writtenValue(node, path, { ...variable, values: { now: valueIn(doc, variable, modeOf(doc, node.id)) } }, "now") : {};
  return { ...written, bindings: rest };
}

const LIST_WIDTH = 200;

export function VarPicker({ doc, kind, onPick }: { doc: DesignDocument; kind: VariableKind; onPick: (id: string) => void }) {
  // Where the list shows, in window pixels: fixed, so the scrolling properties panel does not cut it off.
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const open = at !== null;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setAt(null);
    };
    const away = () => setAt(null);
    window.addEventListener("pointerdown", close);
    window.addEventListener("resize", away);
    window.addEventListener("wheel", away, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("resize", away);
      window.removeEventListener("wheel", away);
    };
  }, [open]);
  const toggle = (button: HTMLElement) => {
    if (open) return setAt(null);
    const r = button.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(r.right - LIST_WIDTH, window.innerWidth - LIST_WIDTH - 8)), top: r.bottom + 4 });
  };
  const options = Object.values(doc.variables)
    .filter((v) => v.kind === kind)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!options.length) return null;
  const first = doc.modes[0].id;
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" className={`design-icon-btn${open ? " is-active" : ""}`} onClick={(e) => toggle(e.currentTarget)} aria-label="Pakai variabel" title="Pakai variabel" aria-expanded={open}>
        <Hexagon size={13} />
      </button>
      {at && (
        <div className="fixed z-[60] max-h-[260px] overflow-y-auto rounded-[10px] bg-panel py-1 shadow-lift" style={{ left: at.left, top: at.top, width: LIST_WIDTH }} role="listbox" aria-label="Variabel">
          {options.map((v) => (
            <button
              key={v.id}
              type="button"
              role="option"
              aria-selected={false}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[12.5px] hover:bg-wash"
              onClick={() => {
                setAt(null);
                onPick(v.id);
              }}
            >
              {kind === "color" && <span className="var-swatch" style={{ background: String(v.values[first]) }} />}
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              {kind === "number" && <span className="text-steel">{String(v.values[first])}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A tied property: the variable's name (and colour), and a button to cut it loose. */
export function VarChip({ doc, node, path, onUntie }: { doc: DesignDocument; node: DesignNode; path: string; onUntie: () => void }) {
  const variable = doc.variables[node.bindings?.[path] ?? ""];
  if (!variable) return null;
  const value = valueIn(doc, variable, modeOf(doc, node.id));
  return (
    <div className="var-chip flex-1" title={`Terikat ke variabel ${variable.name}`}>
      {variable.kind === "color" ? <span className="var-swatch" style={{ background: String(value) }} /> : <Hexagon size={12} className="shrink-0 text-steel" />}
      <span>{variable.name}</span>
      <button type="button" className="design-icon-btn h-[22px] w-[22px]" onClick={onUntie} aria-label={`Lepas dari variabel ${variable.name}`} title="Lepas dari variabel">
        <Unlink size={12} />
      </button>
    </div>
  );
}
