import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Paperclip, Trash2, Upload, X } from "lucide-react";
import { MAX_REFERENCES } from "../../shared/importFiles";
import type { Project, ReferenceDoc } from "../../shared/types";
import { api } from "../lib/api";
import { cx, nf, sizeLabel } from "../lib/format";
import { ACCEPT_ATTRIBUTE, checkImportFile } from "../lib/imports";
import { pendingFromFile, uploadReference, type ConflictChoice } from "../lib/referenceUpload";
import { Modal, useConfirm, useToast } from "./ui";

/**
 * Dokumen acuan: the project's imported PRDs, briefs and pictures, reachable from every stage, because every agent
 * reads them. Add (drop or pick), remove, and describe pictures for assistants that cannot see them.
 */
export function ReferencesPanel({
  project,
  setProject,
  onClose: finishClosing,
}: {
  project: Project;
  setProject: (p: Project) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  // Slides out first, then tells the page it is gone. The wait matches the drawer's leaving animation in index.css.
  const [closing, setClosing] = useState(false);
  const onClose = useCallback(() => {
    setClosing(true);
    setTimeout(finishClosing, 180);
  }, [finishClosing]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ existing: ReferenceDoc; resolve: (c: ConflictChoice) => void } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !conflict && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, conflict]);

  const refresh = async () => setProject(await api.project(project.id));

  /** Asks the user what to do with a taken name, through the small dialog below. */
  const askConflict = (existing: ReferenceDoc) =>
    new Promise<ConflictChoice>((resolve) => setConflict({ existing, resolve }));
  const answerConflict = (choice: ConflictChoice) => {
    conflict?.resolve(choice);
    setConflict(null);
  };

  const addFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (!files.length || busy) return;
    let added = 0;
    try {
      for (const [i, file] of files.entries()) {
        const problem = checkImportFile(file);
        if (problem) {
          toast(problem, "error");
          continue;
        }
        setBusy(files.length > 1 ? `Mengimpor ${i + 1} dari ${files.length}…` : `Mengimpor ${file.name}…`);
        try {
          if (await uploadReference(project.id, pendingFromFile(file), askConflict)) added++;
        } catch (err) {
          toast((err as Error).message, "error");
        }
      }
    } finally {
      setBusy(null);
      await refresh().catch(() => {});
    }
    if (added) toast(added === 1 ? "Dokumen acuan disimpan." : `${added} dokumen acuan disimpan.`, "success");
  };

  const remove = async (ref: ReferenceDoc) => {
    const ok = await confirm({
      title: `Hapus ${ref.name}?`,
      body: "Agen tidak akan membacanya lagi. Hasil yang sudah dibuat dari dokumen ini tetap ada.",
      confirmLabel: "Hapus",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.removeReference(project.id, ref.id);
      await refresh();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const refs = project.references;
  const full = refs.length >= MAX_REFERENCES;

  return (
    <div className={cx("modal-backdrop fixed inset-0 z-40 flex justify-end bg-ink/25", closing && "is-leaving")} onMouseDown={onClose}>
      <aside
        className={cx("drawer-panel flex h-full w-full max-w-[460px] flex-col bg-panel shadow-2xl", closing && "is-leaving")}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label="Dokumen acuan"
      >
        <div className="flex items-center gap-2.5 border-b border-rule-2 px-5 py-3">
          <Paperclip size={17} className="text-ink-2" />
          <h2 className="display text-[18px] leading-tight text-ink">Dokumen acuan</h2>
          <span className="text-[12.5px] text-steel">
            {refs.length} dari {MAX_REFERENCES}
          </span>
          <button className="btn btn-ghost btn-sm btn-icon ml-auto" onClick={onClose} aria-label="Tutup">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-[13.5px] leading-relaxed text-ink-2">
            Semua agen membaca dokumen ini. Gambar dipakai agen Website sebagai contoh tampilan yang kamu mau.
          </p>

          <label
            className={cx(
              "flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-5 text-center text-[12.5px] text-steel transition-colors",
              dragging ? "border-brand bg-[var(--brand-tint)]" : "border-rule hover:bg-wash",
              (full || busy) && "pointer-events-none opacity-50",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void addFiles(e.dataTransfer.files);
            }}
          >
            <Upload size={18} className={dragging ? "text-brand-deep" : undefined} />
            <span>
              {busy ?? (
                <>
                  <b className="text-ink">Seret PRD, brief, atau gambar ke sini</b> atau klik untuk memilih
                </>
              )}
            </span>
            <span className="text-[11px]">
              {full ? `Sudah ${MAX_REFERENCES} acuan. Hapus yang tidak dipakai dulu.` : "PDF, Word, ODT, RTF, HTML, MD, TXT, PNG, JPG, WebP · paling besar 20 MB"}
            </span>
            <input
              type="file"
              accept={ACCEPT_ATTRIBUTE}
              multiple
              className="sr-only"
              disabled={full || !!busy}
              onChange={(e) => {
                void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>

          {refs.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-steel">Belum ada dokumen acuan di proyek ini.</p>
          ) : (
            <ul className="space-y-2" aria-label="Daftar dokumen acuan">
              {refs.map((ref) => (
                <ReferenceRow key={ref.id} project={project} reference={ref} onRemove={() => void remove(ref)} />
              ))}
            </ul>
          )}
        </div>
      </aside>

      <Modal
        open={!!conflict}
        onClose={() => answerConflict(null)}
        eyebrow="Dokumen acuan"
        title={`Sudah ada "${conflict?.existing.name ?? ""}"`}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => answerConflict(null)}>
              Batal
            </button>
            <button className="btn btn-secondary" onClick={() => answerConflict("keep")}>
              Simpan keduanya
            </button>
            <button className="btn btn-primary" onClick={() => answerConflict("replace")}>
              Ganti yang lama
            </button>
          </>
        }
      >
        <p className="text-[14px] leading-relaxed text-ink-2">
          Ganti yang lama kalau ini versi barunya: agen akan membaca versi baru saja. Simpan keduanya kalau isinya berbeda: yang baru diberi
          nomor, misalnya "PRD (2).docx".
        </p>
      </Modal>
    </div>
  );
}

function ReferenceRow({ project, reference: ref, onRemove }: { project: Project; reference: ReferenceDoc; onRemove: () => void }) {
  const toast = useToast();
  const [caption, setCaption] = useState(ref.caption);
  const saved = useRef(ref.caption);
  useEffect(() => {
    setCaption(ref.caption);
    saved.current = ref.caption;
  }, [ref.caption]);

  const saveCaption = async () => {
    const text = caption.trim();
    if (text === saved.current) return;
    try {
      const updated = await api.setReferenceCaption(project.id, ref.id, text);
      saved.current = updated.caption;
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  const image = ref.kind === "image";
  return (
    <li className="rounded-xl border border-rule-2 px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 shrink-0 text-ink-2">{image ? <ImageIcon size={17} /> : <FileText size={17} />}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-ink" title={ref.name}>
            {ref.name}
          </div>
          <div className="text-[12px] text-steel">
            {image ? "Gambar" : `Teks · ${nf.format(ref.chars)} huruf`} · {sizeLabel(ref.size)}
            {ref.summary && " · sudah diringkas"}
          </div>
        </div>
        <button className="btn btn-ghost btn-sm btn-icon -mr-1.5" onClick={onRemove} aria-label={`Hapus ${ref.name}`} title="Hapus">
          <Trash2 size={15} />
        </button>
      </div>
      {image && (
        <textarea
          className="field mt-2 min-h-[60px] resize-y text-[13px]"
          placeholder="Jelaskan gambarnya singkat: warna, gaya, susunan. Dipakai kalau asistenmu tidak bisa melihat gambar."
          value={caption}
          maxLength={500}
          onChange={(e) => setCaption(e.target.value)}
          onBlur={() => void saveCaption()}
          aria-label={`Keterangan ${ref.name}`}
        />
      )}
    </li>
  );
}
