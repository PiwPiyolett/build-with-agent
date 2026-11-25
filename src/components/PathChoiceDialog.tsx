import { useEffect, useState } from "react";
import { ArrowRight, Check, PenTool, Router } from "lucide-react";
import type { HandoverMode, Project } from "../../shared/types";
import { useApp } from "../App";
import { api } from "../lib/api";
import { HANDOVER_HINT, HANDOVER_OPTIONS } from "../lib/bridgeConfig";
import { timeAgo } from "../lib/format";
import { Modal, Segmented, useToast } from "./ui";

interface Props {
  open: boolean;
  project: Project;
  busy: boolean;
  onClose: () => void;
  onBuildTasks: () => void;
  onOpenTasks: () => void;
  onWritePrd: () => void;
  onOpenPrd: () => void;
  /** makes the website folder the first time, then opens the Website screen */
  onOpenWebsite: () => void;
  /** Desain dulu: the optional BWADesain step before tasks (app) or the website; opens the design when there is one */
  onDesign: (kind: "app" | "website") => void;
}

/** The optional design step on the Task and Website paths. The card's own buttons are the way to skip it. */
function DesignFirst({ project, kind, busy, onDesign }: { project: Project; kind: "app" | "website"; busy: boolean; onDesign: Props["onDesign"] }) {
  return (
    <button className="btn btn-ghost gap-1.5" onClick={() => onDesign(kind)} disabled={busy} title="Opsional: rancang layarnya di BWADesain sebelum lanjut">
      <PenTool size={14} /> {project.design ? "Buka desain" : "Desain dulu"}
    </button>
  );
}

/** The fork after the feature map: build it with coding agents, write a PRD to share, or make a website. */
export function PathChoiceDialog({ open, project, busy, onClose, onBuildTasks, onOpenTasks, onWritePrd, onOpenPrd, onOpenWebsite, onDesign }: Props) {
  const tasks = project.tasks.length;
  const done = project.tasks.filter((t) => t.status === "done").length;
  const prd = project.prd;
  const website = project.website;

  return (
    <Modal open={open} onClose={onClose} eyebrow="Langkah berikutnya" title="Mau diapakan idenya?" width="max-w-6xl">
      <p className="text-[14.5px] text-ink-2">
        Topologi fiturnya sudah siap. Pilih jalurnya. Jalur lain tetap bisa diambil kapan saja.
      </p>

      <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <section className="path-card">
          <div className="path-art" aria-hidden>
            <div className="led-strip led-strip-lg">
              {["done", "done", "done", "in_progress", "todo", "todo", "todo", "todo", "todo", "todo"].map((s, i) => (
                <span key={i} data-s={s} />
              ))}
            </div>
            <span className="mono text-[10px] text-steel">claude-code · codex</span>
          </div>
          <div className="eyebrow mt-4">Dikerjakan AI</div>
          <h3 className="display mt-1 text-[21px] leading-tight text-ink">Kerjakan langsung dengan agent coding</h3>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
            Agent 3 membagi fitur jadi task berurutan. Claude, Codex, atau asisten lain yang terhubung ke BWA mengerjakan
            task di folder proyekmu, lalu mencentangnya di sini.
          </p>
          <ul className="mt-3 space-y-1.5 text-[13.5px] text-ink-2">
            {["Backlog task lengkap dengan kriteria selesai", "Progres terlihat langsung saat agent bekerja", "Cocok kalau mau dibangun sekarang"].map((x) => (
              <li key={x} className="flex gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-pair-green" /> {x}
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-5">
            {open && <HandoverChoice />}
            {tasks > 0 ? (
              <>
                <p className="mb-2.5 text-[12.5px] text-steel">
                  {tasks} task sudah dibagi · {done} selesai
                </p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-primary" onClick={onOpenTasks}>
                    Lihat task <ArrowRight size={16} />
                  </button>
                  <button className="btn btn-secondary" onClick={onBuildTasks} disabled={busy}>
                    <Router size={15} /> Bagi ulang
                  </button>
                  <DesignFirst project={project} kind="app" busy={busy} onDesign={onDesign} />
                </div>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary" onClick={onBuildTasks} disabled={busy}>
                  Bagi jadi task <ArrowRight size={16} />
                </button>
                <DesignFirst project={project} kind="app" busy={busy} onDesign={onDesign} />
              </div>
            )}
          </div>
        </section>

        <section className="path-card">
          <div className="path-art" aria-hidden>
            <div className="doc-glyph">
              <span className="mono text-[9px] font-semibold tracking-wider text-ink">PRD.md</span>
              <i style={{ width: "72%" }} />
              <i style={{ width: "90%" }} />
              <i style={{ width: "60%" }} />
              <i style={{ width: "84%" }} />
            </div>
          </div>
          <div className="eyebrow mt-4">Dibagikan ke orang lain</div>
          <h3 className="display mt-1 text-[21px] leading-tight text-ink">Jadikan PRD (.md)</h3>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
            Agent 3 menulis Product Requirements Document dari ide, brief, dan topologi fitur: tujuan, persona, user story,
            kebutuhan fungsional dan non-fungsional, rencana rilis, sampai risiko.
          </p>
          <ul className="mt-3 space-y-1.5 text-[13.5px] text-ink-2">
            {["Satu file Markdown, siap diunduh atau disalin", "Diagram fitur tampil otomatis di GitHub dan Notion", "Cocok untuk tim, klien, dosen, atau investor"].map((x) => (
              <li key={x} className="flex gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-pair-green" /> {x}
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-5">
            {prd ? (
              <>
                <p className="mb-2.5 text-[12.5px] text-steel">
                  PRD ditulis {timeAgo(prd.generatedAt)}
                  {prd.edited ? " · sudah kamu edit" : ""}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-primary" onClick={onOpenPrd}>
                    Lihat PRD <ArrowRight size={16} />
                  </button>
                  <button className="btn btn-secondary" onClick={onWritePrd} disabled={busy}>
                    <Router size={15} /> Tulis ulang
                  </button>
                </div>
              </>
            ) : (
              <button className="btn btn-primary" onClick={onWritePrd} disabled={busy}>
                Tulis PRD <ArrowRight size={16} />
              </button>
            )}
          </div>
        </section>

        <section className="path-card">
          <div className="path-art items-start" aria-hidden>
            <div className="site-glyph">
              <span />
              <i style={{ width: "58%" }} />
              <i style={{ width: "88%" }} />
              <i style={{ width: "70%" }} />
            </div>
          </div>
          <div className="eyebrow mt-4">Langsung terlihat</div>
          <h3 className="display mt-1 text-[21px] leading-tight text-ink">Jadikan website</h3>
          <p className="mt-2 text-[14px] leading-relaxed text-ink-2">
            Asisten AI membuat website tampilan (HTML, CSS, dan JavaScript) di satu folder di Documents. Hasilnya langsung
            tampil di BWA, dan bagian yang kurang pas tinggal diklik.
          </p>
          <ul className="mt-3 space-y-1.5 text-[13.5px] text-ink-2">
            {["Pratinjau ukuran HP, tablet, dan desktop", "Klik dua kali pada teks untuk mengeditnya", "Riwayat versi dengan tombol Batalkan"].map((x) => (
              <li key={x} className="flex gap-2">
                <Check size={15} className="mt-0.5 shrink-0 text-pair-green" /> {x}
              </li>
            ))}
          </ul>
          <div className="mt-auto pt-5">
            {website && (
              <p className="mb-2.5 text-[12.5px] text-steel">
                Folder dibuat {timeAgo(website.createdAt)}
                {website.versions.length ? ` · ${website.versions.length} versi` : ""}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" onClick={onOpenWebsite} disabled={busy}>
                {website ? "Buka website" : "Buat website"} <ArrowRight size={16} />
              </button>
              <DesignFirst project={project} kind="website" busy={busy} onDesign={onDesign} />
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}

/** MCP brain only: what the brain session does once Agent 3 has split the tasks. Saved on click. */
function HandoverChoice() {
  const toast = useToast();
  const mcp = useApp().status?.provider === "mcp";
  const [mode, setMode] = useState<HandoverMode | null>(null);

  useEffect(() => {
    if (mcp) api.settings().then((s) => setMode(s.handover)).catch(() => setMode("wait"));
  }, [mcp]);

  if (!mcp || !mode) return null;

  const change = async (next: HandoverMode) => {
    setMode(next);
    try {
      await api.saveSettings({ handover: next });
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <div className="mb-4 space-y-1.5 rounded-lg bg-wash px-3 py-2.5">
      <div className="text-[12.5px] font-semibold text-ink-2">Setelah task jadi, asisten AI:</div>
      <Segmented<HandoverMode> label="Yang dilakukan asisten setelah task jadi" value={mode} onChange={change} options={HANDOVER_OPTIONS} />
      <p className="text-[12px] leading-snug text-steel">{HANDOVER_HINT[mode]}</p>
    </div>
  );
}
