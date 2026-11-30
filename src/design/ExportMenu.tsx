// Ekspor: the design's screens as files. PNG (1× or 2×) and SVG are for one screen (the selected one, else the
// first on the page); PDF holds every screen. Those three are drawn by the desktop app's hidden window, so in a plain
// browser they wait, with the reason. The .bwadesain file (the whole design, to share) works everywhere.
import { useEffect, useRef, useState } from "react";
import { Download, FileCode2, FileImage, FileText, Package } from "lucide-react";
import { cx } from "../lib/format";

export type ExportKind = "png" | "png2" | "svg" | "pdf" | "bwadesain";

interface Props {
  /** the screen PNG and SVG are made from, or null when the page has none */
  screen: { id: string; name: string } | null;
  desktop: boolean;
  busy: boolean;
  onExport: (kind: ExportKind) => void;
}

export function ExportMenu({ screen, desktop, busy, onExport }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    first.current?.focus();
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const pick = (kind: ExportKind) => {
    setOpen(false);
    onExport(kind);
  };
  const drawn = desktop ? null : "Hanya di aplikasi BWA desktop";
  const items: { kind: ExportKind; label: string; hint: string; Icon: typeof Download; off: string | null }[] = [
    { kind: "png", label: "PNG", hint: screen ? `Layar "${screen.name}"` : "Belum ada layar", Icon: FileImage, off: drawn ?? (screen ? null : "Belum ada layar") },
    { kind: "png2", label: "PNG 2×", hint: "Lebih tajam, untuk layar resolusi tinggi", Icon: FileImage, off: drawn ?? (screen ? null : "Belum ada layar") },
    { kind: "svg", label: "SVG", hint: "Bentuk dan teks asli, bisa diedit di Figma atau Inkscape", Icon: FileCode2, off: drawn ?? (screen ? null : "Belum ada layar") },
    { kind: "pdf", label: "PDF semua layar", hint: "Satu halaman per layar", Icon: FileText, off: drawn },
    { kind: "bwadesain", label: ".bwadesain", hint: "Seluruh desain, untuk dibagikan dan dibuka di BWA lain", Icon: Package, off: null },
  ];

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        className={cx("btn btn-secondary btn-sm gap-1", open && "is-active")}
        onClick={() => setOpen((o) => !o)}
        disabled={busy}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Ekspor desain"
      >
        <Download size={14} /> {busy ? "Mengekspor…" : "Ekspor"}
      </button>
      {open && (
        <div className="design-export-menu" role="menu" aria-label="Ekspor desain">
          {items.map(({ kind, label, hint, Icon, off }, i) => (
            <button
              key={kind}
              ref={i === 0 ? first : undefined}
              type="button"
              role="menuitem"
              className={cx("design-export-item", kind === "bwadesain" && "has-rule")}
              disabled={!!off}
              onClick={() => pick(kind)}
              title={off ?? undefined}
            >
              <Icon size={16} className="mt-0.5 shrink-0 text-steel" />
              <span className="min-w-0 text-left">
                <span className="block font-semibold text-ink">{label}</span>
                <span className="block text-[11.5px] text-steel">{off ?? hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
