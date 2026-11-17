import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Download,
  ExternalLink,
  Eye,
  FolderOpen,
  History,
  ImagePlus,
  ListPlus,
  Monitor,
  MousePointerClick,
  RotateCcw,
  Send,
  Smartphone,
  Sparkles,
  Tablet,
  Undo2,
  X,
} from "lucide-react";
import type { Project, WebsiteElement, WebsiteVersion, WebsiteView } from "../../shared/types";
import type { AgentRunner, RunStep } from "../components/AgentRun";
import { ErrorNote, Led, Segmented, useConfirm, useToast } from "../components/ui";
import { WishesDialog, WishesField } from "../components/WebsiteWishes";
import { api, exportWebsite } from "../lib/api";
import { cx, downloadBlob, nf, timeAgo } from "../lib/format";
import { PREVIEW_WIDTH, readPickerMessage, type PickedElement, type PickerMessage, type PreviewSize } from "../lib/websitePreview";

interface Props {
  project: Project;
  setProject: (p: Project) => void;
  runner: AgentRunner;
}

type Mode = "view" | "revise";

/** Bangun website / Bangun ulang, for the run overlay. Also used by the quick path on the Idea stage. */
export const websiteBuildStep = (projectId: string, body: { wishes: string; rebuild?: boolean }): RunStep => ({
  agent: 3,
  agentName: "Pembuat Website",
  label: body.rebuild ? "Membangun ulang seluruh website dari awal" : "Membangun seluruh website: halaman, gaya, dan isinya",
  path: `/projects/${projectId}/agents/website/build`,
  body,
});

const websiteReviseStep = (projectId: string, body: { request?: string; element?: WebsiteElement | null; queue?: boolean }, count = 1): RunStep => ({
  agent: 3,
  agentName: "Pembuat Website",
  label: body.queue ? `Mengerjakan ${count} revisi dari daftar` : `Merevisi: ${body.request}`,
  path: `/projects/${projectId}/agents/website/revise`,
  body,
});

const REFUSED: Record<"has-children" | "made-by-script", string> = {
  "has-children": "Bagian ini berisi elemen lain, jadi tidak bisa diedit langsung. Ubah lewat permintaan revisi.",
  "made-by-script": "Bagian ini dibuat oleh JavaScript dan tidak tertulis di berkas, jadi tidak bisa diedit langsung. Ubah lewat permintaan revisi.",
};

/** The edition's brand colour (red or indigo), so the picker's highlight inside the preview matches BWA. */
function brandColour(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--color-brand").trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : "#e4262c";
}

/** What the server stores about a picked element: the picker's message without its envelope. */
const toElement = ({ file, index, selector, tag, html, text }: PickedElement): WebsiteElement => ({ file, index, selector, tag, html, text });

const summaryOf = (result: unknown) => (result as Project).website?.lastJob?.summary;

/** The same limit the server keeps, checked first so a 20 MB photo is refused before it is sent. */
const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/** A file's bytes as base64, for the JSON-only API. */
function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error(`${file.name} tidak bisa dibaca.`));
    reader.readAsDataURL(file);
  });
}

export function WebsiteStage({ project, setProject, runner }: Props) {
  const toast = useToast();
  const confirm = useConfirm();
  const [view, setView] = useState<WebsiteView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [size, setSize] = useState<PreviewSize>("desktop");
  const [picked, setPicked] = useState<PickedElement | null>(null);
  const [request, setRequest] = useState("");
  const [wishes, setWishes] = useState("");
  const [rebuildOpen, setRebuildOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** a failed job's banner the user closed, by the job's time */
  const [dismissedFailure, setDismissedFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const projectRef = useRef(project);
  projectRef.current = project;

  const name = project.brief?.name || project.idea?.title || project.name;
  const website = view?.website ?? project.website;
  const previewUrl = view?.previewUrl ?? null;
  const previewOrigin = previewUrl ? new URL(previewUrl).origin : null;
  const hasFrontPage = !!view?.files.some((f) => f.path === "index.html");
  const versions = website?.versions ?? [];
  const revisions = website?.revisions ?? [];
  const pictures = (view?.files ?? []).filter((f) => f.kind === "image");
  const credits = new Map((website?.credits ?? []).map((c) => [c.file, c]));
  const lastJob = website?.lastJob ?? null;
  /** an AI job runs on this site: from this window (runner) or another one (view.job) */
  const working = runner.busy || !!view?.job;
  const locked = busy || working;
  const failedVersion = lastJob?.status === "failed" ? versions.find((v) => v.n === lastJob.beforeVersion) : undefined;
  const showFailure = !!failedVersion && !working && dismissedFailure !== lastJob?.at;

  /** Our own requests do not come back as project events, so their answer updates the project here. */
  const adopt = useCallback(
    (next: WebsiteView) => {
      setView(next);
      setProject({ ...projectRef.current, website: next.website });
    },
    [setProject],
  );

  const load = useCallback(async () => {
    try {
      setView(await api.website(project.id));
      setLoadError(null);
    } catch (err) {
      setLoadError((err as Error).message);
    }
  }, [project.id]);

  // Changes by an agent arrive as project events, which refresh `project`; the file list follows.
  useEffect(() => {
    void load();
  }, [load, project.updatedAt]);

  // A job this window started ends without a project event of its own (failed ones included), so fetch the result.
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !runner.busy) {
      api
        .project(projectRef.current.id)
        .then(setProject)
        .catch(() => {});
    }
    wasWorking.current = runner.busy;
  }, [runner.busy, setProject]);

  const post = useCallback(
    (message: Record<string, unknown>) => {
      if (previewOrigin) frame.current?.contentWindow?.postMessage(message, previewOrigin);
    },
    [previewOrigin],
  );

  const sendMode = useCallback(() => post({ type: "bwa:mode", mode: modeRef.current, accent: brandColour() }), [post]);

  useEffect(() => {
    sendMode();
    if (mode === "view") setPicked(null);
  }, [mode, sendMode]);

  const saveText = useCallback(
    async (m: Extract<PickerMessage, { type: "bwa:edit-text" }>) => {
      try {
        adopt(await api.editWebsiteText(projectRef.current.id, { file: m.file, index: m.index, before: m.before, text: m.text }));
        toast("Teks disimpan.", "success");
      } catch (err) {
        toast((err as Error).message, "error");
        // The page still shows the unsaved text; a reload brings back what the file says.
        post({ type: "bwa:reload" });
      }
    },
    [adopt, post, toast],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readPickerMessage(event.origin, event.data, previewUrl);
      if (!message) return;
      if (message.type === "bwa:ready") {
        // A (re)loaded page starts in Lihat mode; it also means a file may have changed.
        sendMode();
        void load();
      } else if (message.type === "bwa:select") setPicked(message);
      else if (message.type === "bwa:edit-refused") toast(REFUSED[message.reason]);
      else void saveText(message);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [previewUrl, sendMode, load, saveText, toast]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  // ---------- AI jobs ----------

  const build = (wishText: string, rebuild: boolean) => {
    setRebuildOpen(false);
    void runner.start([websiteBuildStep(project.id, { wishes: wishText, rebuild })], {
      onDone: ([result]) => {
        setProject(result as Project);
        setWishes("");
        toast(summaryOf(result) || "Website selesai dibangun.", "success");
      },
    });
  };

  const sendNow = () => {
    const text = request.trim();
    if (!text) return;
    void runner.start([websiteReviseStep(project.id, { request: text, element: picked ? toElement(picked) : null })], {
      onDone: ([result]) => {
        setProject(result as Project);
        setRequest("");
        setPicked(null);
        toast(summaryOf(result) || "Revisi selesai.", "success");
      },
    });
  };

  const addToList = () =>
    run(async () => {
      const text = request.trim();
      if (!text) return;
      adopt(await api.addWebsiteRevision(project.id, { request: text, element: picked ? toElement(picked) : null }));
      setRequest("");
      setPicked(null);
      toast("Ditambahkan ke daftar revisi.", "success");
    });

  // ---------- the user's own pictures ----------

  const uploadFiles = (list: FileList | null) =>
    run(async () => {
      for (const file of Array.from(list ?? [])) {
        if (file.size > MAX_PICTURE_BYTES) {
          toast(`${file.name} lebih dari 5 MB. Perkecil dulu gambarnya.`, "error");
          continue;
        }
        const res = await api.uploadWebsiteAsset(project.id, { name: file.name, data: await toBase64(file) });
        adopt(res);
        toast(`Gambar ditambahkan: ${res.file.path}`, "success");
      }
    });

  const removeFromList = (revisionId: string) =>
    run(async () => {
      adopt(await api.removeWebsiteRevision(project.id, revisionId));
    });

  const sendList = () =>
    void runner.start([websiteReviseStep(project.id, { queue: true }, revisions.length)], {
      onDone: ([result]) => {
        setProject(result as Project);
        toast(summaryOf(result) || "Semua revisi di daftar selesai.", "success");
      },
    });

  // ---------- history ----------

  const createFolder = () =>
    run(async () => {
      adopt(await api.openWebsitePath(project.id));
    });

  const undoLast = async () => {
    const last = versions.at(-1);
    if (!last) return;
    const ok = await confirm({
      title: "Batalkan perubahan terakhir?",
      body: `Website dikembalikan ke salinan "${last.label}" (${timeAgo(last.at)}). Perubahan sesudahnya hilang dan tidak bisa diulang.`,
      confirmLabel: "Batalkan perubahan",
    });
    if (!ok) return;
    await run(async () => {
      adopt(await api.undoWebsite(project.id));
      setPicked(null);
      toast("Perubahan terakhir dibatalkan.", "success");
    });
  };

  const restore = (version: WebsiteVersion) =>
    run(async () => {
      adopt(await api.restoreWebsiteVersion(project.id, version.n));
      setPicked(null);
      if (lastJob) setDismissedFailure(lastJob.at);
      toast(`Versi ${version.n} dipulihkan. Keadaan sebelumnya tersimpan di riwayat, jadi bisa dibatalkan.`, "success");
    });

  const openFolder = () =>
    run(async () => {
      await api.openWebsiteFolder(project.id);
    });

  const exportZip = () =>
    run(async () => {
      const { name, blob } = await exportWebsite(project.id);
      downloadBlob(name, blob);
      toast(`${name} siap. Di dalamnya ada CARA-MENGUNGGAH.txt.`, "success");
    });

  return (
    <div className="relative min-h-[560px] flex-1">
      <aside className="flex flex-col overflow-y-auto border-rule bg-panel md:absolute md:inset-y-0 md:left-0 md:w-[340px] md:border-r">
        <header className="border-b border-rule-2 px-5 pb-4 pt-5">
          <div className="eyebrow">Website</div>
          <h2 className="display mt-0.5 text-[21px] leading-tight text-ink">{name}</h2>
          {website && (
            <p className="mono mt-1.5 truncate text-[10.5px] text-steel" title={website.folder}>
              {website.folder}
            </p>
          )}
          {lastJob?.status === "done" && lastJob.summary && (
            <div className="mt-3 rounded-xl bg-wash px-3 py-2.5">
              <div className="text-[11.5px] font-semibold text-steel">Hasil terakhir · {timeAgo(lastJob.at)}</div>
              <p className="mt-0.5 text-[13px] leading-snug text-ink-2">{lastJob.summary}</p>
            </div>
          )}
        </header>

        <section className="border-b border-rule-2 px-5 py-4" aria-label="Bagian terpilih">
          <h3 className="text-[13px] font-semibold text-ink">Bagian terpilih</h3>
          {picked ? (
            <div className="mt-2 rounded-xl bg-wash px-3 py-2.5">
              <div className="flex items-start gap-2">
                <span className="mono shrink-0 rounded-md bg-panel px-1.5 py-0.5 text-[11px] font-semibold text-brand-deep">{picked.tag}</span>
                <p className="line-clamp-3 min-w-0 flex-1 text-[13px] leading-snug text-ink-2">{picked.text || "(tanpa teks)"}</p>
                <button className="btn btn-ghost btn-sm btn-icon -mr-1 -mt-1 shrink-0" onClick={() => setPicked(null)} aria-label="Lepas pilihan" title="Lepas pilihan">
                  <X size={14} />
                </button>
              </div>
              <p className="mt-1.5 text-[11.5px] text-steel">
                {picked.index === null
                  ? "Dibuat oleh JavaScript halaman ini, jadi diubah lewat permintaan revisi."
                  : picked.editable
                    ? "Klik dua kali di pratinjau untuk mengedit teksnya langsung, atau tulis permintaan di bawah."
                    : "Berisi elemen lain, jadi diubah lewat permintaan revisi."}
              </p>
            </div>
          ) : (
            <p className="mt-1.5 flex gap-2 text-[12.5px] leading-snug text-steel">
              <MousePointerClick size={15} className="mt-0.5 shrink-0" />
              Pilih Revisi di atas pratinjau, lalu klik bagian website yang mau diubah.
            </p>
          )}
        </section>

        <section className="border-b border-rule-2 px-5 py-4" aria-label="Permintaan revisi">
          <h3 className="text-[13px] font-semibold text-ink">Permintaan</h3>
          <textarea
            className="field mt-2 min-h-[88px] resize-y text-[13.5px] disabled:cursor-not-allowed disabled:bg-wash"
            placeholder={picked ? `Apa yang mau diubah pada ${picked.tag} ini?` : "Misalnya: ganti warna tombol Pesan jadi hijau."}
            value={request}
            onChange={(e) => setRequest(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) sendNow();
            }}
            maxLength={2000}
            disabled={!hasFrontPage || locked}
            aria-describedby="website-request-hint"
          />
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" onClick={sendNow} disabled={!hasFrontPage || locked || !request.trim()}>
              <Send size={14} /> Kirim sekarang
            </button>
            <button className="btn btn-secondary btn-sm" onClick={addToList} disabled={!hasFrontPage || busy || !request.trim()}>
              <ListPlus size={15} /> Tambah ke daftar
            </button>
          </div>
          <p id="website-request-hint" className="mt-2 text-[11.5px] leading-snug text-steel">
            {hasFrontPage
              ? "Kirim sekarang langsung dikerjakan asisten AI. Tambah ke daftar untuk mengirim beberapa sekaligus."
              : "Bangun websitenya dulu, lalu minta perubahan di sini."}
          </p>
        </section>

        <section className="border-b border-rule-2 px-5 py-4" aria-label="Daftar revisi">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink">
              Daftar revisi <span className="font-normal text-steel">· {revisions.length}</span>
            </h3>
            <button className="btn btn-primary btn-sm" onClick={sendList} disabled={!revisions.length || !hasFrontPage || locked}>
              <Send size={14} /> Kirim semua{revisions.length ? ` (${revisions.length})` : ""}
            </button>
          </div>
          {revisions.length === 0 ? (
            <p className="mt-1.5 text-[12.5px] text-steel">Belum ada revisi di daftar.</p>
          ) : (
            <ol className="mt-2 space-y-1.5">
              {revisions.map((r, i) => (
                <li key={r.id} className="flex items-start gap-2 rounded-lg bg-wash px-2.5 py-2">
                  <span className="mono mt-0.5 text-[11px] text-steel">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] leading-snug text-ink-2">{r.request}</p>
                    {r.element && (
                      <span className="mono mt-1 inline-block rounded bg-panel px-1.5 text-[10.5px] font-semibold text-brand-deep" title={r.element.selector}>
                        {r.element.tag}
                      </span>
                    )}
                  </div>
                  <button className="btn btn-ghost btn-sm btn-icon -mr-1 shrink-0" onClick={() => void removeFromList(r.id)} disabled={busy} aria-label={`Hapus "${r.request}" dari daftar`}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="border-b border-rule-2 px-5 py-4" aria-label="Gambar">
          <h3 className="text-[13px] font-semibold text-ink">
            Gambar <span className="font-normal text-steel">· {pictures.length}</span>
          </h3>
          <label
            className={cx(
              "mt-2 flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-4 text-center text-[12.5px] text-steel transition-colors",
              dragging ? "border-brand bg-[var(--brand-tint)]" : "border-rule hover:bg-wash",
              (!website || locked) && "pointer-events-none opacity-50",
            )}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void uploadFiles(e.dataTransfer.files);
            }}
          >
            <ImagePlus size={18} className={dragging ? "text-brand-deep" : undefined} />
            <span>
              <b className="text-ink">Seret foto ke sini</b> atau klik untuk memilih
            </span>
            <span className="text-[11px]">PNG, JPG, WebP, atau GIF, paling besar 5 MB</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              className="sr-only"
              disabled={!website || locked}
              onChange={(e) => {
                void uploadFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {pictures.length > 0 && (
            <ul className="mt-2 space-y-1">
              {pictures.map((f) => {
                const credit = credits.get(f.path);
                return (
                  <li key={f.path} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1">
                    {previewUrl ? (
                      <img src={`${previewUrl}${f.path}`} alt="" className="size-9 shrink-0 rounded-md bg-wash object-cover" loading="lazy" />
                    ) : (
                      <span className="size-9 shrink-0 rounded-md bg-wash" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="mono truncate text-[11px] text-ink" title={f.path}>
                        {f.path}
                      </div>
                      <div className="truncate text-[11px] text-steel" title={credit ? `${credit.title} oleh ${credit.creator}` : undefined}>
                        {credit ? `Openverse · ${credit.license} · oleh ${credit.creator}` : "Gambarmu"}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-[11.5px] leading-snug text-steel">
            Asisten AI memakai gambar ini lebih dulu. Kalau kurang, ia mencari foto Openverse, dan BWA menulis kreditnya di footer halaman.
          </p>
        </section>

        <section className="px-5 py-4" aria-label="Riwayat versi">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <History size={14} /> Riwayat versi
            </h3>
            <button className="btn btn-secondary btn-sm" onClick={undoLast} disabled={locked || versions.length === 0}>
              <Undo2 size={14} /> Batalkan
            </button>
          </div>
          {versions.length === 0 ? (
            <p className="mt-1.5 text-[12.5px] leading-snug text-steel">Belum ada versi. BWA menyimpan salinan otomatis sebelum setiap perubahan.</p>
          ) : (
            <ol className="mt-2 space-y-1">
              {[...versions].reverse().map((v) => (
                <li key={v.n} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-wash">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold text-ink">Versi {v.n}</div>
                    <div className="truncate text-[11.5px] text-steel" title={v.label}>
                      {v.label} · {timeAgo(v.at)} · {nf.format(v.fileCount)} berkas
                    </div>
                  </div>
                  <button
                    className="btn btn-ghost btn-sm shrink-0 opacity-70 group-hover:opacity-100"
                    onClick={() => void restore(v)}
                    disabled={locked}
                    title={`Kembalikan website ke versi ${v.n}`}
                  >
                    Pulihkan
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </aside>

      <div className="flex min-h-[560px] flex-col md:absolute md:inset-y-0 md:left-[340px] md:right-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-rule bg-panel px-4 py-2.5">
          <Segmented<Mode>
            label="Mode pratinjau"
            value={mode}
            onChange={setMode}
            options={[
              { value: "view", label: <span className="flex items-center gap-1.5"><Eye size={14} /> Lihat</span>, title: "Website berjalan seperti biasa" },
              {
                value: "revise",
                label: <span className="flex items-center gap-1.5"><MousePointerClick size={14} /> Revisi</span>,
                title: "Klik bagian website untuk memilihnya, klik dua kali pada teks untuk mengeditnya",
              },
            ]}
          />
          <Segmented<PreviewSize>
            label="Ukuran layar"
            value={size}
            onChange={setSize}
            options={[
              { value: "phone", label: <><Smartphone size={15} /><span className="sr-only">HP</span></>, title: `HP (${PREVIEW_WIDTH.phone} px)` },
              { value: "tablet", label: <><Tablet size={15} /><span className="sr-only">Tablet</span></>, title: `Tablet (${PREVIEW_WIDTH.tablet} px)` },
              { value: "desktop", label: <><Monitor size={15} /><span className="sr-only">Desktop</span></>, title: "Desktop (selebar layar)" },
            ]}
          />
          <div className="flex-1" />
          {hasFrontPage && (
            <button className="btn btn-ghost btn-sm" onClick={() => setRebuildOpen(true)} disabled={locked} title="Asisten AI menulis ulang seluruh website dari awal">
              <RotateCcw size={15} /> Bangun ulang
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={openFolder} disabled={busy || !website || view?.folderMissing}>
            <FolderOpen size={15} /> Buka folder
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => previewUrl && window.open(previewUrl, "_blank", "noopener")} disabled={!previewUrl || !hasFrontPage}>
            <ExternalLink size={15} /> Buka di browser
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => void exportZip()}
            disabled={busy || working || !hasFrontPage}
            title="Unduh website sebagai zip siap unggah, beserta panduan cara mengunggahnya"
          >
            <Download size={15} /> Ekspor
          </button>
        </div>

        <div className="relative flex flex-1 flex-col bg-wash p-4">
          {showFailure && lastJob && failedVersion && (
            <div className="mb-3 flex flex-wrap items-start gap-3 rounded-xl border border-led-red/40 bg-panel px-4 py-3 text-[13.5px]" role="alert">
              <span className="mt-1.5">
                <Led state="red" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-ink">Pekerjaan terakhir gagal</div>
                <p className="mt-0.5 text-ink-2">
                  {lastJob.error} Berkas yang sempat ditulis dibiarkan. Versi {failedVersion.n} menyimpan website sebelum pekerjaan itu.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button className="btn btn-ghost btn-sm" onClick={() => setDismissedFailure(lastJob.at)}>
                  Biarkan
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => void restore(failedVersion)} disabled={locked}>
                  <Undo2 size={14} /> Pulihkan versi {failedVersion.n}
                </button>
              </div>
            </div>
          )}

          {loadError ? (
            <div className="mx-auto w-full max-w-lg pt-10">
              <ErrorNote message={loadError} />
            </div>
          ) : !view ? (
            <p className="m-auto text-[13.5px] text-steel">Memuat website…</p>
          ) : !website ? (
            <EmptyState title="Website belum dibuat" body="BWA akan menyiapkan folder untuk website ini di Documents\BWA.">
              <button className="btn btn-primary" onClick={createFolder} disabled={busy}>
                Buat folder website
              </button>
            </EmptyState>
          ) : view.folderMissing ? (
            <div className="mx-auto w-full max-w-lg pt-10">
              <ErrorNote
                message="Folder website tidak ditemukan"
                hint={`BWA mencari ${website.folder}. Mungkin folder itu dipindah, diganti namanya, atau dihapus. Kembalikan folder itu ke tempatnya.`}
              />
            </div>
          ) : !previewUrl ? (
            <div className="mx-auto w-full max-w-lg pt-10">
              <ErrorNote message="Pratinjau tidak menyala" hint="Tutup lalu buka lagi aplikasi BWA." />
            </div>
          ) : !hasFrontPage ? (
            <EmptyState
              title={working ? "Website sedang dibangun" : "Website belum dibangun"}
              body={
                working
                  ? "Asisten AI sedang menulis berkasnya. Halaman muncul di sini begitu index.html selesai."
                  : "Foldernya sudah siap. Asisten AI akan membangun seluruh website di sini dalam satu kali kerja, lalu hasilnya langsung tampil di sini."
              }
            >
              {!working && (
                <>
                  <div className="mx-auto max-w-sm">
                    <WishesField value={wishes} onChange={setWishes} disabled={locked} />
                  </div>
                  <button className="btn btn-primary mt-3" onClick={() => build(wishes.trim(), false)} disabled={locked}>
                    <Sparkles size={16} /> Bangun website
                  </button>
                </>
              )}
            </EmptyState>
          ) : (
            <div
              className="mx-auto h-full max-w-full flex-1 overflow-hidden rounded-[14px] bg-white shadow-lift transition-[width,outline-color] duration-300"
              style={{
                width: PREVIEW_WIDTH[size] ? `${PREVIEW_WIDTH[size]}px` : "100%",
                outline: `2px solid ${mode === "revise" ? "rgb(var(--brand-rgb) / 0.55)" : "transparent"}`,
                outlineOffset: 3,
              }}
            >
              <iframe
                ref={frame}
                src={previewUrl}
                title={`Pratinjau website ${name}`}
                className="block h-full min-h-[480px] w-full border-0"
                // Without allow-top-navigation, the site's code cannot send BWA's own window somewhere else.
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
              />
            </div>
          )}
        </div>
      </div>

      <WishesDialog
        open={rebuildOpen}
        title="Bangun ulang website?"
        body="Asisten AI menulis ulang seluruh website dari awal. Website yang sekarang tetap tersimpan di riwayat versi, jadi bisa dipulihkan kalau hasil barunya kurang pas."
        confirmLabel="Bangun ulang"
        busy={locked}
        onClose={() => setRebuildOpen(false)}
        onConfirm={(wishText) => build(wishText, true)}
      />
    </div>
  );
}

function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <div className="m-auto w-full max-w-md text-center">
      <div className="site-glyph mx-auto" aria-hidden>
        <span />
        <i style={{ width: "62%" }} />
        <i style={{ width: "86%" }} />
        <i style={{ width: "48%" }} />
      </div>
      <h3 className="display mt-5 text-[20px] text-ink">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-2">{body}</p>
      <div className="mt-4">{children}</div>
    </div>
  );
}
