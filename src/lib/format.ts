import type { NodeKind, Priority, TaskStatus } from "../../shared/types";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

const rtf = new Intl.RelativeTimeFormat("id", { numeric: "auto" });

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const diff = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return "baru saja";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
}

export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export const nf = new Intl.NumberFormat("id-ID");

export const AGENTS = {
  1: { name: "Pengembang Ide", short: "Agent 1" },
  2: { name: "Arsitek Fitur", short: "Agent 2" },
  3: { name: "Pembagi Task", short: "Agent 3" },
} as const;

export const KIND_LABEL: Record<NodeKind, string> = {
  product: "Produk",
  module: "Modul",
  feature: "Fitur",
  integration: "Integrasi",
};

export const PRIORITY_META: Record<Priority, { short: string; label: string; hint: string }> = {
  must: { short: "Must", label: "Wajib", hint: "Harus ada di MVP" },
  should: { short: "Should", label: "Sebaiknya", hint: "Menyusul setelah MVP" },
  could: { short: "Could", label: "Nanti", hint: "Bagus kalau sempat" },
};

export const STATUS_META: Record<TaskStatus, { label: string; led: string }> = {
  todo: { label: "Antre", led: "led" },
  in_progress: { label: "Dikerjakan", led: "led led-amber" },
  blocked: { label: "Terhambat", led: "led led-red" },
  done: { label: "Selesai", led: "led led-green" },
};

export const TASK_TYPES = [
  "setup",
  "frontend",
  "backend",
  "database",
  "integration",
  "testing",
  "devops",
  "design",
  "docs",
];

/** What a task's kind is called on screen. The stored value (and AGENTS.md for coding agents) stays in English. */
const TASK_TYPE_LABEL: Record<string, string> = {
  setup: "Persiapan",
  frontend: "Tampilan",
  backend: "Server",
  database: "Basis data",
  integration: "Integrasi",
  testing: "Pengujian",
  devops: "Rilis",
  design: "Desain",
  docs: "Dokumen",
};
export const taskTypeLabel = (type: string) => TASK_TYPE_LABEL[type] ?? type;

/** Agent 3 estimates in S (< 1 h), M (1-3 h) and L (3-6 h); anything else is shown as written. */
const ESTIMATE_LABEL: Record<string, string> = { S: "< 1 jam", M: "1–3 jam", L: "3–6 jam" };
export const estimateLabel = (estimate: string) => ESTIMATE_LABEL[estimate.trim().toUpperCase()] ?? estimate;

export const COMPLEXITY_LABEL =["", "Sepele", "Ringan", "Sedang", "Berat", "Sangat berat"];

export function prdFileName(name: string) {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
  return `PRD-${slug || "bwa"}.md`;
}

/** GitHub-style heading anchors; matches the contents list the server writes into the PRD. */
export function headingSlug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

export function downloadText(fileName: string, text: string, type = "text/markdown;charset=utf-8") {
  downloadBlob(fileName, new Blob([text], { type }));
}

/** Saves a file the page already holds. In the desktop app Electron asks where to save it. */
export function downloadBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file's bytes (or a Blob's) as base64, for BWA's JSON-only API. */
export function toBase64(file: Blob & { name?: string }): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error(`${file.name ?? "Berkas"} tidak bisa dibaca.`));
    reader.readAsDataURL(file);
  });
}

/** "1,5 MB" or "320 KB", the way Indonesian writes sizes. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function randomId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}
