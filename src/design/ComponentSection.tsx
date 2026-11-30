// The properties panel's component part, as in Figma: a frame can become a component; a component shows its copies
// and, in a variant set, its variant values; a copy shows its component, switches variants, resets its changes or is
// cut loose; a layer inside a copy says that what changes there stays on that copy. Every action is a command.
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Component, RotateCcw, Unlink } from "lucide-react";
import { copiesOf, inCopy, isMainComponent, type Command, type DesignDocument, type DesignNode } from "../../shared/design/index";
import { COMPONENT_COLOR } from "./NodeView";

interface Props {
  doc: DesignDocument;
  node: DesignNode;
  run: (commands: Command[]) => Promise<boolean>;
  /** shows a layer (the main component), on its own page */
  onGoTo: (id: string) => void;
  /** Jadikan komponen for the selected frame (the screen measures it first) */
  onMakeComponent: () => void;
}

function Part({ title, action, children }: { title: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section className="prop-section">
      <div className="prop-section-head">
        <span style={{ color: COMPONENT_COLOR }}>{title}</span>
        {action}
      </div>
      {children && <div className="space-y-1.5">{children}</div>}
    </section>
  );
}

/** Every variant property of a set, with the values its variants use, in order of first appearance. */
export function variantProperties(doc: DesignDocument, setId: string): [string, string[]][] {
  const props = new Map<string, string[]>();
  for (const id of doc.nodes[setId]?.children ?? []) {
    for (const [key, value] of Object.entries(doc.nodes[id]?.variant ?? {})) {
      const values = props.get(key) ?? [];
      if (!values.includes(value)) values.push(value);
      props.set(key, values);
    }
  }
  return [...props];
}

const insideComponent = (doc: DesignDocument, node: DesignNode) => {
  for (let at = node.parent; at; at = doc.nodes[at]?.parent ?? null) if (isMainComponent(doc.nodes[at])) return true;
  return false;
};
const hasChanges = (doc: DesignDocument, id: string): boolean => !!doc.nodes[id]?.overrides?.length || (doc.nodes[id]?.children ?? []).some((c) => hasChanges(doc, c));

export function ComponentSection({ doc, node, run, onGoTo, onMakeComponent }: Props) {
  const one = (name: string, params: Record<string, unknown>) => void run([{ name, params }]);

  if (node.type === "instance") {
    const component = doc.nodes[node.componentId ?? ""];
    const set = component && doc.nodes[component.parent ?? ""]?.type === "componentSet" ? doc.nodes[component.parent!] : null;
    return (
      <Part
        title="Salinan komponen"
        action={
          <div className="flex gap-0.5">
            {hasChanges(doc, node.id) && (
              <button type="button" className="design-icon-btn" onClick={() => one("instance.reset", { id: node.id })} aria-label="Atur ulang salinan" title="Atur ulang: samakan lagi dengan komponennya">
                <RotateCcw size={13} />
              </button>
            )}
            {!node.source && (
              <button type="button" className="design-icon-btn" onClick={() => one("node.convert", { id: node.id, to: "frame" })} aria-label="Lepas salinan" title="Lepas salinan (Ctrl+Alt+B): jadi bingkai biasa">
                <Unlink size={13} />
              </button>
            )}
          </div>
        }
      >
        {component && (
          <button type="button" className="asset-row !m-0 !w-full" onClick={() => onGoTo(component.id)} title="Buka komponen utamanya">
            <Component size={14} style={{ color: COMPONENT_COLOR }} />
            <span className="min-w-0 flex-1 truncate">{set ? set.name : component.name}</span>
            <span className="text-[11.5px] text-steel">Buka</span>
          </button>
        )}
        {set &&
          variantProperties(doc, set.id).map(([key, values]) => (
            <label key={key} className="prop-field">
              <span className="prop-label max-w-[72px] truncate">{key}</span>
              <select className="prop-input" value={component?.variant?.[key] ?? ""} onChange={(e) => one("instance.variant", { id: node.id, values: { [key]: e.target.value } })}>
                {values.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
      </Part>
    );
  }

  if (node.source) {
    return (
      <Part
        title="Di dalam salinan"
        action={
          node.overrides?.length ? (
            <button type="button" className="design-icon-btn" onClick={() => one("instance.reset", { id: node.id })} aria-label="Atur ulang lapisan" title="Atur ulang lapisan ini">
              <RotateCcw size={13} />
            </button>
          ) : null
        }
      >
        <p className="px-1 text-[11.5px] leading-relaxed text-steel">Perubahan di sini hanya untuk salinan ini. Untuk mengubah semua salinan, ubah komponennya.</p>
      </Part>
    );
  }

  if (isMainComponent(node)) {
    const copies = copiesOf(doc.nodes, node.id).length;
    const inSet = doc.nodes[node.parent ?? ""]?.type === "componentSet";
    return (
      <Part
        title="Komponen"
        action={
          !copies && !inSet ? (
            <button type="button" className="text-[11.5px] font-semibold text-steel hover:text-ink" onClick={() => one("node.convert", { id: node.id, to: "frame" })}>
              Jadikan bingkai
            </button>
          ) : null
        }
      >
        <p className="px-1 text-[11.5px] text-steel">{copies ? `Dipakai ${copies} salinan. Perubahan di sini sampai ke semuanya.` : "Belum ada salinan. Taruh salinan dari tab Aset."}</p>
        {inSet && <VariantEditor node={node} run={run} />}
      </Part>
    );
  }

  if (node.type === "componentSet") {
    const props = variantProperties(doc, node.id);
    return (
      <Part title="Kumpulan varian">
        <p className="px-1 text-[11.5px] text-steel">{node.children.length} varian.</p>
        {props.map(([key, values]) => (
          <p key={key} className="px-1 text-[12px]">
            <span className="font-semibold">{key}:</span> {values.join(", ")}
          </p>
        ))}
      </Part>
    );
  }

  if (node.type === "frame" && !inCopy(node) && !insideComponent(doc, node)) {
    return (
      <Part
        title="Komponen"
        action={
          <button type="button" className="text-[11.5px] font-semibold hover:underline" style={{ color: COMPONENT_COLOR }} onClick={onMakeComponent} title="Jadikan komponen (Ctrl+Alt+K)">
            Jadikan komponen
          </button>
        }
      />
    );
  }
  return null;
}

/** A variant's values, one field each, and a way to add a property. Values are sent when confirmed. */
function VariantEditor({ node, run }: { node: DesignNode; run: (commands: Command[]) => Promise<boolean> }) {
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const variant = node.variant ?? {};
  const save = (next: Record<string, string>) => void run([{ name: "node.update", params: { id: node.id, props: { variant: next } } }]);
  const stop = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter") (e.target as HTMLInputElement).blur();
  };
  return (
    <>
      {Object.entries(variant).map(([k, v]) => (
        <label key={k} className="prop-field">
          <span className="prop-label max-w-[72px] truncate">{k}</span>
          <input
            className="prop-input"
            defaultValue={v}
            key={v}
            onKeyDown={stop}
            onBlur={(e) => {
              const next = e.target.value.trim();
              if (next && next !== v) save({ ...variant, [k]: next });
              else e.target.value = v;
            }}
          />
        </label>
      ))}
      <div className="flex items-center gap-1.5">
        <input className="prop-field prop-input min-w-0 flex-1" placeholder="Properti" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={stop} aria-label="Nama properti varian baru" />
        <input className="prop-field prop-input min-w-0 flex-1" placeholder="Nilai" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={stop} aria-label="Nilai properti varian baru" />
        <button
          type="button"
          className="design-icon-btn"
          disabled={!key.trim() || !value.trim()}
          onClick={() => {
            save({ ...variant, [key.trim()]: value.trim() });
            setKey("");
            setValue("");
          }}
          aria-label="Tambah properti varian"
          title="Tambah properti varian"
        >
          +
        </button>
      </div>
    </>
  );
}
