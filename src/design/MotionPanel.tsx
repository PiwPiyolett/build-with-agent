// The Gerak tab: per layer, how it moves with BWA's own motion library: when it appears, when the pointer is over it,
// when it scrolls into view, its text letter by letter or word by word, and its fills as a moving gradient. Each slot
// has a preset, a length, a wait and a curve, and a preview that plays it on the canvas. Play shows them all.
import { Play } from "lucide-react";
import type { Command, DesignNode, MotionStep } from "../../shared/design/index";
import { EASINGS, MOTION_PRESETS } from "../../shared/design/model";
import type { MotionSlot } from "../../shared/design/motion";
import { playMotion, reducedMotion } from "./animate";

const SLOTS: { slot: MotionSlot; title: string; hint?: string }[] = [
  { slot: "enter", title: "Saat muncul" },
  { slot: "hover", title: "Saat kursor di atasnya" },
  { slot: "scroll", title: "Saat digulir ke layar", hint: "Untuk layar yang lebih panjang dari HP atau jendela." },
  { slot: "text", title: "Efek teks" },
  { slot: "loop", title: "Gerak terus-menerus", hint: "Gradien bergerak memakai 2–3 warna isi lapisan ini." },
];

export const PRESET_LABEL: Record<string, string> = {
  fade: "Pudar",
  "fade-up": "Pudar naik",
  "fade-down": "Pudar turun",
  "slide-left": "Geser dari kanan",
  "slide-right": "Geser dari kiri",
  "scale-in": "Membesar",
  "blur-in": "Dari buram",
  lift: "Terangkat",
  grow: "Membesar",
  glow: "Bercahaya",
  dim: "Meredup",
  "reveal-up": "Naik",
  "reveal-fade": "Muncul",
  "reveal-scale": "Membesar",
  letters: "Per huruf",
  words: "Per kata",
  typewriter: "Mesin tik",
  gradient: "Gradien bergerak",
};
const EASING_LABEL: Record<string, string> = { "ease-out": "Melambat di akhir", "ease-in-out": "Halus", linear: "Rata", spring: "Memantul" };
/** A step's length when first chosen: quick for hover, slow for a gradient. */
const FIRST: Record<MotionSlot, number> = { enter: 400, hover: 200, scroll: 500, text: 400, loop: 6000 };

const stop = (e: React.KeyboardEvent) => e.stopPropagation();

export function MotionPanel({ node, run, onRefuse }: { node: DesignNode; run: (commands: Command[]) => Promise<boolean>; onRefuse: (message: string) => void }) {
  const set = (slot: MotionSlot, step: MotionStep | null) => void run([{ name: "node.update", params: { id: node.id, props: { motion: { [slot]: step } } } }]);
  const slots = SLOTS.filter(({ slot }) => (slot === "text" ? node.type === "text" : slot === "loop" ? node.type !== "text" && node.type !== "page" : node.type !== "page"));
  const preview = (slot: MotionSlot, step: MotionStep) => {
    if (reducedMotion()) return onRefuse("Windows sedang diatur untuk mengurangi animasi, jadi gerak tidak diputar.");
    const el = document.querySelector<HTMLElement>(`[data-node="${node.id}"]`);
    if (!el) return;
    const played = playMotion(el, slot, step);
    // A preview leaves nothing behind: a finished animation that stayed on would hide later edits to the layer
    // (its last frame would win over a new opacity, say). A hover goes there and back; a gradient shows two rounds.
    const away = (a: Animation) => a.finished.then(() => a.cancel(), () => undefined);
    if (slot === "hover") played.forEach((a) => a.finished.then(() => (a.reverse(), away(a)), () => undefined));
    else if (slot === "loop") setTimeout(() => played.forEach((a) => a.cancel()), step.duration * 2);
    else played.forEach(away);
  };
  return (
    <>
      {slots.map(({ slot, title, hint }) => {
        const step = node.motion[slot];
        const lacksFills = slot === "loop" && node.fills.length < 2;
        return (
          <section key={slot} className="prop-section">
            <div className="prop-section-head">
              <span>{title}</span>
              {step && (
                <button type="button" className="design-icon-btn" onClick={() => preview(slot, step)} aria-label={`Pratinjau ${title.toLowerCase()}`} title="Pratinjau di kanvas">
                  <Play size={13} />
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="prop-field">
                <span className="prop-label">Gerak</span>
                <select
                  className="prop-input"
                  value={step?.preset ?? ""}
                  onKeyDown={stop}
                  onChange={(e) => set(slot, e.target.value ? { preset: e.target.value, duration: step?.duration ?? FIRST[slot], delay: step?.delay ?? 0, ...(step?.easing ? { easing: step.easing } : {}) } : null)}
                >
                  <option value="">Tidak ada</option>
                  {MOTION_PRESETS[slot].map((p) => (
                    <option key={p} value={p}>
                      {PRESET_LABEL[p] ?? p}
                    </option>
                  ))}
                </select>
              </label>
              {step && (
                <>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Ms label="Lama" value={step.duration} max={60000} onCommit={(duration) => set(slot, { ...step, duration })} />
                    <Ms label="Jeda" value={step.delay} max={10000} onCommit={(delay) => set(slot, { ...step, delay })} />
                  </div>
                  {!(slot === "text" && step.preset === "typewriter") && (
                    <label className="prop-field">
                      <span className="prop-label">Kurva</span>
                      <select className="prop-input" value={step.easing ?? (slot === "loop" ? "ease-in-out" : "ease-out")} onKeyDown={stop} onChange={(e) => set(slot, { ...step, easing: e.target.value as MotionStep["easing"] })}>
                        {EASINGS.map((ease) => (
                          <option key={ease} value={ease}>
                            {EASING_LABEL[ease]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              {(hint && (step || lacksFills)) && <p className="px-1 text-[11.5px] leading-relaxed text-steel">{lacksFills ? "Tambah 2–3 warna isi dulu (panel Desain), lalu pilih Gradien bergerak." : hint}</p>}
            </div>
          </section>
        );
      })}
      <p className="px-3 py-3 text-[11.5px] leading-relaxed text-steel">Gerak terlihat di mode Putar dan ikut ke website hasil. Bila Windows diatur mengurangi animasi, semua gerak berhenti.</p>
    </>
  );
}

function Ms({ label, value, max, onCommit }: { label: string; value: number; max: number; onCommit: (n: number) => void }) {
  return (
    <label className="prop-field">
      <span className="prop-label">{label}</span>
      <input
        className="prop-input"
        defaultValue={value}
        key={value}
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
