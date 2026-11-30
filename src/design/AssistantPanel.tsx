// Making a design with AI, in two steps (the plan's way): first the design system (colours, type, spacing and base
// components on a "Sistem desain" page), which the user checks and approves; then the screens the AI proposes from
// the project, ticked by the user, made with that system. Changes between steps go through the command bar.
import { useEffect, useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import type { Project } from "../../shared/types";
import { cx } from "../lib/format";

interface Props {
  project: Project;
  busy: boolean;
  onRun: (label: string, path: string, body?: unknown) => void;
  onApprove: () => void;
  onClose: () => void;
}

export function AssistantPanel({ project, busy, onRun, onApprove, onClose }: Props) {
  const design = project.design;
  const system = design?.system ?? null;
  const proposal = design?.proposal ?? null;
  const [wishes, setWishes] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  // A new proposal starts with every screen ticked.
  useEffect(() => setTicked(new Set((proposal ?? []).map((s) => s.name))), [proposal]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const step = (n: number, title: string, state: "todo" | "now" | "done") => (
    <div className="flex items-center gap-2">
      <span className={cx("design-step-dot", state === "done" && "is-done", state === "now" && "is-now")}>{state === "done" ? <Check size={12} /> : n}</span>
      <span className="text-[13px] font-semibold text-ink">{title}</span>
    </div>
  );
  const stop = (e: React.KeyboardEvent) => e.stopPropagation();

  return (
    <div className="design-assistant" role="dialog" aria-label="Buat desain dengan AI">
      <div className="flex items-center gap-2 border-b border-rule px-4 py-3">
        <Sparkles size={16} className="text-brand" />
        <h2 className="flex-1 text-[14px] font-semibold">Buat desain dengan AI</h2>
        <button type="button" className="design-icon-btn" onClick={onClose} aria-label="Tutup">
          <X size={15} />
        </button>
      </div>
      <div className="space-y-4 overflow-y-auto px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">
        <section className="space-y-2">
          {step(1, "Sistem desain", system === "approved" ? "done" : "now")}
          {system === null && (
            <>
              <p>AI membuat warna, huruf, jarak, dan komponen dasar (tombol, kolom isian, kartu, navigasi) di halaman "Sistem desain". Anda periksa dulu sebelum layar dibuat.</p>
              <textarea
                className="prop-input min-h-[72px] w-full rounded-[8px] bg-wash px-2.5 py-2"
                placeholder="Keinginan (boleh kosong): warna, kesan, gaya, perlu mode gelap…"
                value={wishes}
                onChange={(e) => setWishes(e.target.value)}
                onKeyDown={stop}
                aria-label="Keinginan untuk sistem desain"
              />
              <button type="button" className="btn btn-primary btn-sm w-full" disabled={busy} onClick={() => onRun("Sistem desain", "/agents/design/system", { wishes })}>
                Buat sistem desain
              </button>
            </>
          )}
          {system === "draft" && (
            <>
              <p>Periksa halaman "Sistem desain". Minta perubahan lewat kolom AI di bawah kanvas, lalu setujui.</p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary btn-sm flex-1" disabled={busy} onClick={onApprove}>
                  Setujui
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onRun("Sistem desain", "/agents/design/system", { wishes })} title="Buat sistem desain lagi dari awal">
                  Buat ulang
                </button>
              </div>
            </>
          )}
          {system === "approved" && <p>Disetujui. Perubahan berikutnya tetap bisa lewat kolom AI atau langsung di kanvas.</p>}
        </section>

        <section className={cx("space-y-2", system !== "approved" && "opacity-50")}>
          {step(2, "Layar", system === "approved" ? "now" : "todo")}
          {system !== "approved" ? (
            <p>Setelah sistem desain disetujui, AI mengusulkan daftar layar dari proyek ini.</p>
          ) : !proposal ? (
            <>
              <p>AI mengusulkan layar yang dibutuhkan proyek ini; Anda mencentang yang mau dibuat.</p>
              <button type="button" className="btn btn-primary btn-sm w-full" disabled={busy} onClick={() => onRun("Usulan layar", "/agents/design/proposal")}>
                Usulkan layar
              </button>
            </>
          ) : (
            <>
              <ul className="space-y-1">
                {proposal.map((s) => (
                  <li key={s.name}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-[6px] px-1 py-1 hover:bg-wash">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={ticked.has(s.name)}
                        onChange={(e) =>
                          setTicked((old) => {
                            const next = new Set(old);
                            if (e.target.checked) next.add(s.name);
                            else next.delete(s.name);
                            return next;
                          })
                        }
                      />
                      <span>
                        <b className="text-ink">{s.name}</b>
                        <span className="block text-steel">{s.purpose}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-primary btn-sm flex-1"
                  disabled={busy || !ticked.size}
                  onClick={() => onRun("Layar", "/agents/design/screens", { screens: proposal.filter((s) => ticked.has(s.name)) })}
                >
                  Buat {ticked.size} layar
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => onRun("Usulan layar", "/agents/design/proposal")}>
                  Usulkan lagi
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
