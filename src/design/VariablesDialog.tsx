// The Variabel window, like Figma's Variables: one row per variable (colours, numbers, fonts), one column per mode
// (Terang, Gelap, ...). Every edit is a command, so Ctrl+Z undoes it like any other.
import { useEffect, useState, type KeyboardEvent } from "react";
import { Minus, Plus, X } from "lucide-react";
import type { Command, DesignDocument, DesignVariable, FontValue, VariableKind } from "../../shared/design/index";

const KIND_LABEL: Record<VariableKind, string> = { color: "Warna", number: "Angka (jarak, sudut)", font: "Huruf" };
const NEW_NAME: Record<VariableKind, string> = { color: "Warna", number: "Jarak", font: "Huruf" };
const NEW_VALUE: Record<VariableKind, unknown> = {
  color: "#1d1d1f",
  number: 16,
  font: { fontFamily: "Inter", fontSize: 16, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0 },
};
const FONTS = ["Inter", "Plus Jakarta Sans", "Poppins", "Montserrat", "Nunito", "Roboto", "Open Sans", "Lato", "Playfair Display", "Merriweather", "system-ui"];

const stop = (e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
  e.stopPropagation();
  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
};

/** A text field that sends its value when confirmed (Enter or leaving it), and goes back when the value is refused. */
function Field({ value, onCommit, className, label, inputMode }: { value: string; onCommit: (v: string) => void; className?: string; label: string; inputMode?: "decimal" }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className={`prop-input rounded-[6px] bg-wash px-2 py-1 ${className ?? ""}`}
      value={text}
      inputMode={inputMode}
      aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={stop}
      onBlur={() => (text.trim() && text !== value ? onCommit(text.trim()) : setText(value))}
    />
  );
}

function ValueCell({ variable, value, onCommit }: { variable: DesignVariable; value: unknown; onCommit: (v: unknown) => void }) {
  if (variable.kind === "color") {
    const hex = String(value ?? "#000000");
    return (
      <div className="flex items-center gap-1.5">
        <input type="color" className="prop-swatch" value={hex.slice(0, 7)} onChange={(e) => onCommit(e.target.value + hex.slice(7))} aria-label={`Warna ${variable.name}`} />
        <Field value={hex} label={`Kode warna ${variable.name}`} className="w-[92px] font-mono text-[11.5px]" onCommit={(v) => onCommit((v.startsWith("#") ? v : `#${v}`).toLowerCase())} />
      </div>
    );
  }
  if (variable.kind === "number") {
    return <Field value={String(value ?? 0)} label={`Nilai ${variable.name}`} inputMode="decimal" className="w-[72px]" onCommit={(v) => onCommit(Number(v.replace(",", ".")))} />;
  }
  const f = value as FontValue;
  const change = (patch: Partial<FontValue>) => onCommit({ ...f, ...patch });
  return (
    <div className="flex flex-wrap items-center gap-1">
      <select className="prop-input w-[118px] rounded-[6px] bg-wash px-1.5 py-1" value={f.fontFamily} onChange={(e) => change({ fontFamily: e.target.value })} onKeyDown={stop} aria-label={`Huruf ${variable.name}`}>
        {[...new Set([f.fontFamily, ...FONTS])].map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <Field value={String(f.fontSize)} label={`Ukuran ${variable.name}`} inputMode="decimal" className="w-[44px]" onCommit={(v) => change({ fontSize: Number(v) })} />
      <select className="prop-input w-[56px] rounded-[6px] bg-wash px-1 py-1" value={String(f.fontWeight)} onChange={(e) => change({ fontWeight: Number(e.target.value) })} onKeyDown={stop} aria-label={`Tebal ${variable.name}`}>
        {["300", "400", "500", "600", "700", "800"].map((w) => (
          <option key={w}>{w}</option>
        ))}
      </select>
      <Field value={String(f.lineHeight)} label={`Tinggi baris ${variable.name}`} inputMode="decimal" className="w-[44px]" onCommit={(v) => change({ lineHeight: Number(v.replace(",", ".")) })} />
    </div>
  );
}

export function VariablesDialog({ doc, run, onClose }: { doc: DesignDocument; run: (commands: Command[]) => Promise<boolean>; onClose: () => void }) {
  const one = (name: string, params: Record<string, unknown>) => void run([{ name, params }]);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const all = Object.values(doc.variables);
  const add = (kind: VariableKind) => {
    const taken = new Set(all.map((v) => v.name.toLowerCase()));
    let n = 1;
    while (taken.has(`${NEW_NAME[kind]}/baru ${n}`.toLowerCase())) n++;
    one("variable.create", { name: `${NEW_NAME[kind]}/Baru ${n}`, kind, value: NEW_VALUE[kind] });
  };
  const addMode = () => {
    const names = new Set(doc.modes.map((m) => m.name.toLowerCase()));
    const name = !names.has("gelap") ? "Gelap" : `Mode ${doc.modes.length + 1}`;
    one("mode.create", { name });
  };

  return (
    <div className="design-dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="design-dialog" role="dialog" aria-modal="true" aria-label="Variabel">
        <div className="flex items-center gap-2 border-b border-rule px-4 py-3">
          <h2 className="flex-1 text-[15px] font-semibold">Variabel</h2>
          {(["color", "number", "font"] as VariableKind[]).map((kind) => (
            <button key={kind} type="button" className="btn btn-secondary btn-sm gap-1" onClick={() => add(kind)}>
              <Plus size={13} /> {NEW_NAME[kind]}
            </button>
          ))}
          <button type="button" className="btn btn-secondary btn-sm gap-1" onClick={addMode} title="Tambah mode, misalnya Gelap">
            <Plus size={13} /> Mode
          </button>
          <button type="button" className="design-icon-btn" onClick={onClose} aria-label="Tutup">
            <X size={15} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {all.length === 0 ? (
            <p className="px-5 py-8 text-center text-[13px] leading-relaxed text-steel">
              Belum ada variabel. Buat warna, jarak, atau huruf di sini, lalu ikat properti lapisan ke variabel itu lewat tombol segi enam di panel properti.
              Tambah mode Gelap untuk memberi tiap warna nilai gelapnya.
            </p>
          ) : (
            <table className="var-table">
              <thead>
                <tr>
                  <th className="w-[220px]">Nama</th>
                  {doc.modes.map((m) => (
                    <th key={m.id}>
                      <div className="flex items-center gap-1">
                        <Field value={m.name} label={`Nama mode ${m.name}`} className="w-[110px] font-semibold" onCommit={(name) => one("mode.update", { id: m.id, name })} />
                        {doc.modes.length > 1 && (
                          <button type="button" className="design-icon-btn" onClick={() => one("mode.delete", { id: m.id })} aria-label={`Hapus mode ${m.name}`} title="Hapus mode">
                            <Minus size={12} />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                  <th className="w-[40px]" />
                </tr>
              </thead>
              <tbody>
                {(["color", "number", "font"] as VariableKind[]).map((kind) => {
                  const rows = all.filter((v) => v.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
                  if (!rows.length) return null;
                  return [
                    <tr key={`group-${kind}`} className="var-group">
                      <td colSpan={doc.modes.length + 2}>{KIND_LABEL[kind]}</td>
                    </tr>,
                    ...rows.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <Field value={v.name} label={`Nama variabel ${v.name}`} className="w-full" onCommit={(name) => one("variable.update", { id: v.id, name })} />
                        </td>
                        {doc.modes.map((m) => (
                          <td key={m.id}>
                            <ValueCell variable={v} value={v.values[m.id] ?? v.values[doc.modes[0].id]} onCommit={(value) => one("variable.update", { id: v.id, values: { [m.id]: value } })} />
                          </td>
                        ))}
                        <td>
                          <button type="button" className="design-icon-btn" onClick={() => one("variable.delete", { id: v.id })} aria-label={`Hapus variabel ${v.name}`} title="Hapus variabel (lapisan yang terikat memakai nilainya)">
                            <Minus size={12} />
                          </button>
                        </td>
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
