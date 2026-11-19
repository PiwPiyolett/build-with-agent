// Audit desain: BWA's own checks on this page's screens, with the sizes the canvas measured (so hug and fill count as
// they really are), each finding a click away from its layer; then "Tinjau dengan AI" for what code cannot judge.
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ShieldCheck, Sparkles, X } from "lucide-react";
import { auditDesign, type AuditFinding } from "../../shared/design/audit";
import type { DesignDocument } from "../../shared/design/index";
import type { Project } from "../../shared/types";

interface Props {
  project: Project;
  doc: DesignDocument;
  pageId: string;
  zoom: number;
  busy: boolean;
  onGoTo: (id: string) => void;
  onReview: (findings: AuditFinding[]) => void;
  onClose: () => void;
}

const RULE_WORD: Record<AuditFinding["rule"], string> = { contrast: "Kontras", target: "Target sentuh", "text-size": "Ukuran huruf", "line-length": "Panjang baris" };

export function AuditPanel({ project, doc, pageId, zoom, busy, onGoTo, onReview, onClose }: Props) {
  const [round, setRound] = useState(0);
  const findings = useMemo(() => {
    // The canvas's own measurements for the screens it draws; off-screen ones fall back to their stored sizes.
    const sizeOf = (id: string) => {
      const el = document.querySelector<HTMLElement>(`.design-canvas [data-node="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { width: r.width / zoom, height: r.height / zoom };
    };
    return doc.nodes[pageId].children.flatMap((screen) => auditDesign(doc, { screen, sizeOf }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pageId, round]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const review = project.design?.lastJob?.kind === "review" ? project.design.lastJob : null;

  return (
    <div className="design-assistant" role="dialog" aria-label="Audit desain">
      <div className="flex items-center gap-2 border-b border-rule px-4 py-3">
        <ShieldCheck size={16} className="text-brand" />
        <h2 className="flex-1 text-[14px] font-semibold">Audit desain</h2>
        <button type="button" className="design-icon-btn" onClick={onClose} aria-label="Tutup">
          <X size={15} />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[12.5px] leading-relaxed">
        <p className="mb-2 text-steel">Kontras teks, target sentuh (44 px di HP, 24 px di desktop), huruf di bawah 12 px, dan baris lebih dari 80 huruf, di layar halaman ini.</p>
        {findings.length === 0 ? (
          <p className="rounded-[8px] bg-wash px-3 py-2 text-ink">Tidak ada temuan. Bagus!</p>
        ) : (
          <ul className="space-y-1">
            {findings.map((f, i) => (
              <li key={`${f.nodeId}-${f.rule}-${i}`}>
                <button type="button" className="flex w-full items-start gap-2 rounded-[6px] px-1.5 py-1.5 text-left hover:bg-wash" onClick={() => onGoTo(f.nodeId)}>
                  <AlertTriangle size={14} className={f.severity === "error" ? "mt-0.5 shrink-0 text-red-600" : "mt-0.5 shrink-0 text-amber-600"} />
                  <span>
                    <b className="text-ink">{RULE_WORD[f.rule]}</b> · {doc.nodes[f.screenId]?.name}
                    <span className="block text-ink-2">{f.message}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {review && (
          <div className="mt-3 rounded-[8px] bg-wash px-3 py-2">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-ink">
              <Sparkles size={13} className="text-brand" /> Tinjauan AI
            </div>
            <p className="whitespace-pre-wrap text-ink-2">{review.status === "done" ? review.summary : `Gagal: ${review.error ?? ""}`}</p>
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t border-rule px-4 py-3">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRound((r) => r + 1)}>
          Periksa lagi
        </button>
        <button type="button" className="btn btn-primary btn-sm flex-1 gap-1" disabled={busy} onClick={() => onReview(findings)}>
          <Sparkles size={13} /> Tinjau dengan AI
        </button>
      </div>
    </div>
  );
}
