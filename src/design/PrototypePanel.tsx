// The Prototipe tab, as in Figma: where Play starts on this page, and per layer what a click does (go to a screen, or
// back) and how the next screen comes in; a screen can also move on by itself after a wait (a splash screen). Links can
// also be dragged on the canvas. Every change is a node.update of `interactions` (or the page's `flowStart`).
import { Play } from "lucide-react";
import type { Command, DesignDocument, DesignNode, Interaction } from "../../shared/design/index";
import { TRANSITIONS } from "../../shared/design/model";
import { isScreen } from "../../shared/design/prototype";
import { screensOf } from "./play";

export const TRANSITION_LABEL: Record<Interaction["transition"], string> = {
  instant: "Instan",
  fade: "Pudar",
  "slide-left": "Geser ke kiri",
  "slide-right": "Geser ke kanan",
  "slide-up": "Geser ke atas",
  "slide-down": "Geser ke bawah",
};
/** A new link's look, until changed: slides in from the right, like most apps. */
export const NEW_LINK = { transition: "slide-left", duration: 300 } as const;

const BACK = "__back";

interface Props {
  doc: DesignDocument;
  pageId: string;
  node: DesignNode | null;
  run: (commands: Command[]) => Promise<boolean>;
  onPlay: () => void;
}

const stop = (e: React.KeyboardEvent) => e.stopPropagation();

export function PrototypePanel({ doc, pageId, node, run, onPlay }: Props) {
  const screens = screensOf(doc, pageId);
  const page = doc.nodes[pageId];
  const start = page?.flowStart && screens.includes(page.flowStart) ? page.flowStart : screens[0];
  const setPage = (props: Record<string, unknown>) => void run([{ name: "node.update", params: { id: pageId, props } }]);

  const flow = (
    <section className="prop-section">
      <div className="prop-section-head">
        <span>Alur halaman</span>
        <button type="button" className="design-icon-btn" onClick={onPlay} aria-label="Putar prototipe" title="Putar (Ctrl+Alt+Enter)">
          <Play size={13} />
        </button>
      </div>
      {screens.length ? (
        <label className="prop-field">
          <span className="prop-label">Awal</span>
          <select className="prop-input" value={start} onKeyDown={stop} onChange={(e) => setPage({ flowStart: e.target.value })}>
            {screens.map((id) => (
              <option key={id} value={id}>
                {doc.nodes[id].name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="px-1 text-[11.5px] text-steel">Buat layar dulu, lalu sambungkan tombolnya ke layar lain.</p>
      )}
    </section>
  );
  if (!node || node.type === "page") return flow;

  const steps = node.interactions ?? [];
  const click = steps.find((s) => s.trigger === "click");
  const wait = steps.find((s) => s.trigger === "after-delay");
  const save = (next: Interaction[]) => void run([{ name: "node.update", params: { id: node.id, props: { interactions: next.length ? next : null } } }]);
  const replace = (trigger: Interaction["trigger"], step: Interaction | null) => save([...steps.filter((s) => s.trigger !== trigger), ...(step ? [step] : [])]);
  const others = screens.filter((id) => id !== node.id);

  /** One interaction's fields: where to, how it comes in, how long. */
  const editor = (trigger: Interaction["trigger"], step: Interaction | undefined, allowBack: boolean) => {
    const where = step ? (step.action === "back" ? BACK : (step.target ?? "")) : "";
    const broken = step?.action === "navigate" && !isScreen(doc, step.target);
    const base = { transition: step?.transition ?? NEW_LINK.transition, duration: step?.duration ?? NEW_LINK.duration, ...(trigger === "after-delay" ? { delay: step?.delay ?? 2000 } : {}) };
    const choose = (value: string) => {
      if (!value) return replace(trigger, null);
      replace(trigger, value === BACK ? { trigger, action: "back", ...base } : { trigger, action: "navigate", target: value, ...base });
    };
    return (
      <>
        <label className="prop-field">
          <span className="prop-label">Ke</span>
          <select className="prop-input" value={broken ? "" : where} onKeyDown={stop} onChange={(e) => choose(e.target.value)}>
            <option value="">Tidak ada</option>
            {allowBack && <option value={BACK}>← Kembali</option>}
            {others.map((id) => (
              <option key={id} value={id}>
                {doc.nodes[id].name}
              </option>
            ))}
          </select>
        </label>
        {broken && <p className="px-1 text-[11.5px] text-red-600">Layar tujuannya sudah dihapus. Pilih layar lain.</p>}
        {step && (
          <div className="grid grid-cols-[1fr_76px] gap-1.5">
            <label className="prop-field">
              <span className="prop-label">Transisi</span>
              <select className="prop-input" value={step.transition} onKeyDown={stop} onChange={(e) => replace(trigger, { ...step, transition: e.target.value as Interaction["transition"] })}>
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>
                    {TRANSITION_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <MsField value={step.duration} max={5000} label="Lama transisi" onCommit={(duration) => replace(trigger, { ...step, duration })} disabled={step.transition === "instant"} />
          </div>
        )}
        {step && trigger === "after-delay" && (
          <MsField value={step.delay ?? 0} max={60000} label="Jeda" wide onCommit={(delay) => replace(trigger, { ...step, delay })} />
        )}
      </>
    );
  };

  return (
    <>
      <section className="prop-section">
        <div className="prop-section-head">
          <span>Saat diklik</span>
        </div>
        <div className="space-y-1.5">{editor("click", click, true)}</div>
        {!click && <p className="mt-1.5 px-1 text-[11.5px] leading-relaxed text-steel">Atau tarik bulatan biru di kanvas ke layar tujuan.</p>}
      </section>
      {isScreen(doc, node.id) && (
        <section className="prop-section">
          <div className="prop-section-head">
            <span>Setelah jeda</span>
          </div>
          <div className="space-y-1.5">{editor("after-delay", wait, false)}</div>
          {start !== node.id && (
            <button type="button" className="btn btn-secondary btn-sm mt-2 w-full" onClick={() => setPage({ flowStart: node.id })}>
              Jadikan layar awal
            </button>
          )}
        </section>
      )}
      {flow}
    </>
  );
}

/** Milliseconds, sent when confirmed. */
function MsField({ value, max, label, onCommit, disabled, wide }: { value: number; max: number; label: string; onCommit: (n: number) => void; disabled?: boolean; wide?: boolean }) {
  return (
    <label className={`prop-field${disabled ? " opacity-50" : ""}`}>
      {wide && <span className="prop-label">{label}</span>}
      <input
        className="prop-input"
        defaultValue={value}
        key={value}
        disabled={disabled}
        inputMode="numeric"
        aria-label={`${label} (milidetik)`}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        onBlur={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n) && n >= 0 && n <= max && n !== value) onCommit(n);
          else e.target.value = String(value);
        }}
      />
      <span className="prop-suffix">ms</span>
    </label>
  );
}
