import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, FolderOpen, Image as ImageIcon, Paperclip, PenTool, Type, X } from "lucide-react";
import { IMAGE_TYPES, importType, MAX_REFERENCES } from "../../shared/importFiles";
import { ROUTER_DASHBOARD, useApp } from "../App";
import { Led, useToast } from "../components/ui";
import { api } from "../lib/api";
import { BRAND, QUOTES } from "../lib/brand";
import { cx, sizeLabel, toBase64 } from "../lib/format";
import { ACCEPT_ATTRIBUTE, checkImportFile, pasteAsAttachment, projectPromptFor } from "../lib/imports";
import { pendingFromFile, pendingFromText, uploadReference, type PendingFile } from "../lib/referenceUpload";
import { navigate, projectHref } from "../lib/router";

const SEEDS = [
  { label: "Aplikasi kas kelas dengan QRIS", idea: "Aplikasi kas kelas dengan bayar QRIS dan pengingat tunggakan lewat WhatsApp" },
  { label: "Monitoring jaringan lab sekolah", idea: "Monitoring jaringan lab sekolah yang kirim notifikasi ke Telegram saat perangkat mati" },
  { label: "Bank soal per jurusan", idea: "Bank soal per jurusan dengan kunci jawaban dan statistik hasil ujian siswa" },
];

export function HomePage() {
  const { status, openSettings, openGuide, desktop, refreshStatus } = useApp();
  const toast = useToast();
  const [launching, setLaunching] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [creating, setCreating] = useState(false);
  const [quote] = useState(() => QUOTES[Math.floor(Math.random() * QUOTES.length)]);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  const launchRouter = async () => {
    setLaunching(true);
    try {
      await api.start9router();
      toast("Jendela 9router dibuka. Tunggu sampai dashboard-nya siap.");
      setTimeout(refreshStatus, 4000);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setTimeout(() => setLaunching(false), 4000);
    }
  };

  /** Files waiting to be imported with the idea: dropped, picked, or a long paste. */
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);

  /** Mulai dari desain: a design project of its own, named after the idea box when something is written there. */
  const startDesign = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const name = prompt.trim().split("\n")[0] ?? "";
      const project = await api.startDesign(name);
      navigate(projectHref(project.id, "design"));
    } catch (err) {
      toast((err as Error).message, "error");
      setCreating(false);
    }
  };

  /** Buka .bwadesain: a shared design file becomes a new design project. */
  const openDesignFile = async (file: File) => {
    if (creating) return;
    setCreating(true);
    setProgress("Membuka desain…");
    try {
      const project = await api.importDesign({ name: file.name, data: await toBase64(file) });
      navigate(projectHref(project.id, "design"));
    } catch (err) {
      toast((err as Error).message, "error");
      setCreating(false);
      setProgress(null);
    }
  };

  const addFiles = (list: FileList | null) => {
    const all = Array.from(list ?? []);
    // A .bwadesain is not a reference for the idea: it opens as a design of its own.
    const design = all.find((f) => /\.bwadesain$/i.test(f.name));
    if (design) {
      void openDesignFile(design);
      return;
    }
    const picked = all;
    const accepted: PendingFile[] = [];
    for (const file of picked) {
      const problem = checkImportFile(file);
      if (problem) toast(problem, "error");
      else accepted.push(pendingFromFile(file));
    }
    setFiles((current) => {
      const room = MAX_REFERENCES - current.length;
      if (accepted.length > room) toast(`Paling banyak ${MAX_REFERENCES} berkas per proyek.`, "error");
      return [...current, ...accepted.slice(0, Math.max(0, room))];
    });
  };

  /** A long paste becomes an attachment, because the idea box keeps 4,000 characters and a brief is often more. */
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData("text/plain");
    const attachment = pasteAsAttachment(pasted, files.map((f) => f.name));
    if (!attachment) return;
    e.preventDefault();
    setFiles((current) => [...current, pendingFromText(attachment.name, attachment.text)]);
    toast("Tempelan panjang dijadikan lampiran, supaya tidak terpotong.");
  };

  /** "Jadikan teks": a pasted attachment goes back into the idea box. */
  const backToText = (item: PendingFile) => {
    setFiles((current) => current.filter((f) => f !== item));
    setPrompt((p) => [p.trim(), item.text ?? ""].filter(Boolean).join("\n\n"));
  };

  const promptText = projectPromptFor(prompt, files);

  const start = async () => {
    if (!promptText || creating) return;
    setCreating(true);
    try {
      const project = await api.createProject(promptText);
      const failed: string[] = [];
      for (const [i, item] of files.entries()) {
        setProgress(`Mengimpor ${i + 1} dari ${files.length}…`);
        try {
          // Two files with one name in the same import are both kept ("PRD (2).docx").
          await uploadReference(project.id, item, async () => "keep");
        } catch (err) {
          failed.push(`${item.name}: ${(err as Error).message}`);
        }
      }
      if (failed.length) toast(`${failed.length} berkas tidak bisa diimpor. ${failed.join(" ")}`, "error");
      navigate(projectHref(project.id, "idea"));
    } catch (err) {
      toast((err as Error).message, "error");
      setCreating(false);
      setProgress(null);
    }
  };

  const notReady = status && !status.reachable;

  return (
    <div className="relative flex-1">
      <div className="home-hero">
        <img src={BRAND.hero} alt={BRAND.heroAlt} />
      </div>

      <div className="home-stack stagger">
        <h1 className="home-title">
          {BRAND.school ? (
            <>
              <span>Build With Agent</span>
              <span className="cross">x</span>
              <span className="with">{BRAND.school}</span>
            </>
          ) : (
            <>
              <span>Build With</span>
              <span className="with">Agent</span>
            </>
          )}
        </h1>
        <p className="mt-2.5 min-h-7 text-[19px] font-medium tracking-[-0.008em] text-ink-2">{quote}</p>

        {/* No assistant yet: the first thing to do, so it sits above the idea box and stays in view on short screens. */}
        {notReady && (
          <div className="glass-card mt-3.5 flex items-start gap-2.5 rounded-[18px] px-4 py-3 text-left text-[13.5px] text-ink-2">
            <span className="mt-1.5">
              <Led state={status.state === "stalled" || (status.provider === "mcp" && status.state === "off") ? "amber" : "red"} />
            </span>
            <div>
              <p>
                <span className="font-semibold text-ink">{status.error ?? "Asisten AI belum terhubung."}</span>{" "}
                {status.hint ?? "BWA belum bisa bekerja sampai asisten AI siap."}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {desktop && status.provider === "9router" && status.state === "off" && (
                  <button className="btn btn-primary btn-sm" onClick={launchRouter} disabled={launching}>
                    {launching ? "Membuka 9router…" : "Jalankan 9router"}
                  </button>
                )}
                {status.provider === "9router" && status.state !== "off" && (
                  <a className="btn btn-secondary btn-sm" href={ROUTER_DASHBOARD} target="_blank" rel="noreferrer">
                    Buka dashboard 9router
                  </a>
                )}
                {status.provider === "mcp" ? (
                  <button className="btn btn-primary btn-sm" onClick={openGuide}>
                    Hubungkan asisten AI
                  </button>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={openSettings}>
                    Atur koneksi
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <section
          className={cx("ask", dragging && "is-dropping")}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
        >
          <label htmlFor="idea" className="sr-only">
            Ide proyek
          </label>
          <textarea
            id="idea"
            ref={input}
            className="block h-[76px] w-full resize-none bg-transparent px-4 pb-1 pt-3 text-[17px] leading-[1.45] tracking-[-0.006em] text-ink outline-none placeholder:text-mute"
            placeholder={dragging ? "Lepaskan untuk melampirkan…" : "Contoh: aplikasi absensi yang mengirim ringkasan ke wali kelas, atau seret PRD/brief ke sini"}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void start();
            }}
          />
          {files.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 px-3 pb-1 pt-1" aria-label="Berkas yang akan diimpor">
              {files.map((item, i) => (
                <li key={`${item.name}-${i}`} className="attach-chip">
                  {item.text !== undefined ? <Type size={14} /> : IMAGE_TYPES.includes(importType(item.name) ?? "") ? <ImageIcon size={14} /> : <FileText size={14} />}
                  <span className="max-w-[180px] truncate" title={item.name}>
                    {item.name}
                  </span>
                  <span className="text-steel">{sizeLabel(item.size)}</span>
                  {item.text !== undefined && (
                    <button type="button" className="attach-chip-action" onClick={() => backToText(item)} disabled={creating}>
                      Jadikan teks
                    </button>
                  )}
                  <button
                    type="button"
                    className="attach-chip-remove"
                    onClick={() => setFiles((current) => current.filter((f) => f !== item))}
                    disabled={creating}
                    aria-label={`Lepas ${item.name}`}
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between gap-3 py-1 pl-2 pr-1">
            <label className={cx("btn btn-ghost btn-sm cursor-pointer gap-1.5", creating && "pointer-events-none opacity-50")} title="Lampirkan PRD, brief, atau gambar acuan">
              <Paperclip size={16} />
              <span className="hidden sm:inline">Lampirkan</span>
              <input
                type="file"
                accept={ACCEPT_ATTRIBUTE}
                multiple
                className="sr-only"
                disabled={creating}
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <span className="hidden text-[12.5px] text-steel md:inline">
              <span className="kbd">Ctrl</span> + <span className="kbd">Enter</span> untuk mulai
            </span>
            <button className="btn btn-primary ml-auto h-[42px]" onClick={start} disabled={!promptText || creating}>
              {creating ? (progress ?? "Membuat proyek…") : files.length ? "Impor dan nilai" : "Kembangkan ide"}
              <ArrowRight size={16} />
            </button>
          </div>
        </section>

        {/* Designing by hand needs no AI, so this stays when the assistant is not connected yet. */}
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1 text-[13px] text-steel">
          <span>atau</span>
          <button className="btn btn-ghost btn-sm gap-1.5" onClick={() => void startDesign()} disabled={creating} title="Kanvas desain kosong untuk merancang layar aplikasi atau website">
            <PenTool size={15} /> Mulai dari desain
          </button>
          <span aria-hidden>·</span>
          <label className={cx("btn btn-ghost btn-sm cursor-pointer gap-1.5", creating && "pointer-events-none opacity-50")} title="Buka berkas desain yang dibagikan">
            <FolderOpen size={15} /> Buka .bwadesain
            <input
              type="file"
              accept=".bwadesain"
              className="sr-only"
              disabled={creating}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void openDesignFile(file);
              }}
            />
          </label>
        </div>

        {!notReady && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SEEDS.map((seed) => (
              <button key={seed.label} className="seed" onClick={() => setPrompt(seed.idea)}>
                {seed.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
