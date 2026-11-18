// What can be imported as a reference, shared by the server's readers and the screens that send files, so both
// refuse the same files with the same limits.

export const TEXT_TYPES = [".md", ".txt", ".pdf", ".docx", ".odt", ".rtf", ".html"];
export const IMAGE_TYPES = [".png", ".jpg", ".webp"];
/** Other spellings of the same kinds, so a camera's .jpeg or a saved page's .htm is not refused. */
export const TYPE_ALIASES: Record<string, string> = { ".jpeg": ".jpg", ".htm": ".html", ".markdown": ".md" };
export const ACCEPTED_TYPES_TEXT = `${TEXT_TYPES.join(" ")} (teks) atau ${IMAGE_TYPES.join(" ")} (gambar)`;

export const MAX_REFERENCE_BYTES = 20 * 1024 * 1024;
/** Per project, so the data folder cannot swell by accident and the agents' instructions stay sensible. */
export const MAX_REFERENCES = 20;

/** The lower-case extension with its dot, "" when there is none. */
export function extensionOf(name: string): string {
  const match = /\.[a-z0-9]+$/i.exec(name.trim());
  return match ? match[0].toLowerCase() : "";
}

/** The canonical extension (.jpeg becomes .jpg), or null when the kind cannot be imported. */
export function importType(name: string): string | null {
  const raw = extensionOf(name);
  const ext = TYPE_ALIASES[raw] ?? raw;
  return TEXT_TYPES.includes(ext) || IMAGE_TYPES.includes(ext) ? ext : null;
}

/** "1,5" for 1.5 MB, the way Indonesian writes it. */
export const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace(".", ",");

export const unsupportedMessage = (name: string) => `"${name}" bukan jenis berkas yang bisa diimpor. Yang diterima: ${ACCEPTED_TYPES_TEXT}.`;
/** Rounded up, so a file just over the limit never reads "20,0 MB, lebih dari batas 20 MB". */
const megabytesUp = (bytes: number) => (Math.ceil((bytes / 1024 / 1024) * 10) / 10).toFixed(1).replace(".", ",");

export const tooLargeMessage = (name: string, size: number) =>
  `"${name}" berukuran ${megabytesUp(size)} MB, lebih dari batas 20 MB per berkas.`;
