// The command bar under the canvas: write to the AI ("Kirim" sends now, "Tambah ke daftar" collects requests for one
// job), with the selected layers as context; "/" opens the command palette instead. While a job runs it shows what the
// AI is doing (the canvas changes live meanwhile), and afterwards what it did, with a way to undo the whole job.
import { useEffect, useState } from "react";
import { ListPlus, Loader2, RotateCcw, Send, Sparkles, X } from "lucide-react";
import type { DesignDocument } from "../../shared/design/index";
import type { Project } from "../../shared/types";
import { api } from "../lib/api";
import { cx } from "../lib/format";
import type { DesignAiRun } from "./useDesignAi";

interface Props {
  project: Project;
  doc: DesignDocument;
  selection: string[];
  running: DesignAiRun | null;
  error: { message: string; hint?: string } | null;
  onClearError: () => void;
  onSend: (body: { request: string; selection: string[] } | { queue: true }) => void;
  onCancel: () => void;
  onPalette: () => void;
  /** resolves true when the design went back, so the note (and its button) can go */
  onUndoJob: (version: number) => Promise<boolean>;
  setProject: (p: Project) => void;
  onRefuse: (message: string) => void;
}

const JOB_WORD = { system: "Sistem desain", proposal: "Usulan layar", screens: "Layar", revise: "Revisi", review: "Tinjauan" } as const;

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((now - since) / 1000));
  return <span className="tabular-nums text-steel">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`}</span>;
}

export function AiBar({ project, doc, selection, running, error, onClearError, onSend, onCancel, onPalette, onUndoJob, setProject, onRefuse }: Props) {
  const [text, setText] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [seenJob, setSeenJob] = useState<string | null>(null);
  const revisions = project.design?.revisions ?? [];
  const last = project.design?.lastJob;
  const lastKey = last ? `${last.kind}-${last.at}` : null;
  const picked = selection.map((id) => doc.nodes[id]).filter(Boolean);

  const send = () => {
    const request = text.trim();
    if (!request) return;
    onSend({ request, selection });
    setText("");
  };
  const queue = async () => {
    const request = text.trim();
    if (!request) return;
    try {
      setProject(await api.addDesignRevision(project.id, { request, selection }));
      setText("");
    } catch (err) {
      onRefuse((err as Error).message);
    }
  };
  const unqueue = async (rid: string) => {
    try {
      setProject(await api.removeDesignRevision(project.id, rid));
    } catch (err) {
      onRefuse((err as Error).message);
    }
  };

  if (running) {
    return (
      <div className="design-ai-bar is-running" role="status" aria-live="polite">
        <Loader2 size={16} className="shrink-0 animate-spin text-brand" />
        <span className="shrink-0 font-semibold text-ink">{running.label}</span>
        <span className="min-w-0 flex-1 truncate">{running.status}</span>
        <Elapsed since={running.startedAt} />
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Hentikan
        </button>
      </div>
    );
  }

  return (
    <div className="design-ai-wrap">
      {/* How the last job ended: its summary (or the error), once, with a way to undo what it did. */}
      {error ? (
        <div className="design-ai-note is-error" role="alert">
          <span className="min-w-0 flex-1">
            {error.message}
            {error.hint && <span className="block text-steel">{error.hint}</span>}
          </span>
          <button type="button" className="design-icon-btn" onClick={onClearError} aria-label="Tutup pesan">
            <X size={14} />
          </button>
        </div>
      ) : (
        last &&
        lastKey !== seenJob &&
        !last.undone &&
        last.kind !== "proposal" &&
        last.kind !== "review" && (
          <div className="design-ai-note">
            <Sparkles size={14} className="mt-0.5 shrink-0 text-brand" />
            <span className="min-w-0 flex-1">
              <b>{JOB_WORD[last.kind]}:</b> {last.status === "done" ? last.summary : `gagal. ${last.error ?? ""}`}
            </span>
            {last.beforeVersion !== undefined && (
              <button
                type="button"
                className="btn btn-secondary btn-sm shrink-0 gap-1"
                onClick={async () => {
                  if (await onUndoJob(last.beforeVersion!)) setSeenJob(lastKey);
                }}
                title="Kembalikan desain ke sebelum pekerjaan AI ini"
              >
                <RotateCcw size={13} /> Batalkan
              </button>
            )}
            <button type="button" className="design-icon-btn" onClick={() => setSeenJob(lastKey)} aria-label="Tutup ringkasan">
              <X size={14} />
            </button>
          </div>
        )
      )}

      {listOpen && revisions.length > 0 && (
        <div className="design-ai-list" aria-label="Daftar permintaan">
          {revisions.map((r, i) => (
            <div key={r.id} className="flex items-start gap-2 px-3 py-1.5">
              <span className="tabular-nums text-steel">{i + 1}.</span>
              <span className="min-w-0 flex-1">
                {r.request}
                {r.selection.length > 0 && <span className="block text-[11.5px] text-steel">pada {r.selection.map((s) => s.name).join(", ")}</span>}
              </span>
              <button type="button" className="design-icon-btn" onClick={() => void unqueue(r.id)} aria-label={`Hapus permintaan ${i + 1}`}>
                <X size={13} />
              </button>
            </div>
          ))}
          <div className="border-t border-rule-2 px-3 py-2">
            <button type="button" className="btn btn-primary btn-sm w-full" onClick={() => (setListOpen(false), onSend({ queue: true }))}>
              Kirim semua ({revisions.length})
            </button>
          </div>
        </div>
      )}

      {picked.length > 0 && (
        <div className="design-ai-context" title="Lapisan ini ikut dikirim sebagai konteks">
          {picked.length === 1 ? `Untuk "${picked[0].name}"` : `Untuk ${picked.length} lapisan terpilih`}
        </div>
      )}
      <div className="design-ai-bar">
        <Sparkles size={16} className="shrink-0 text-brand" />
        <input
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-steel"
          value={text}
          placeholder="Minta AI mengubah desain…  (ketik / untuk perintah)"
          aria-label="Permintaan untuk AI"
          onChange={(e) => {
            if (e.target.value === "/") {
              setText("");
              onPalette();
              return;
            }
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        {revisions.length > 0 && (
          <button type="button" className={cx("design-ai-count", listOpen && "is-open")} onClick={() => setListOpen((o) => !o)} aria-label={`Daftar permintaan: ${revisions.length}`}>
            Daftar {revisions.length}
          </button>
        )}
        <button type="button" className="design-icon-btn" disabled={!text.trim()} onClick={() => void queue()} title="Tambah ke daftar: dikirim nanti bersama yang lain" aria-label="Tambah ke daftar">
          <ListPlus size={16} />
        </button>
        <button type="button" className="btn btn-primary btn-sm gap-1" disabled={!text.trim()} onClick={send} title="Kirim sekarang (Enter)">
          <Send size={13} /> Kirim
        </button>
      </div>
    </div>
  );
}
