// The Ctrl+K palette (and "/" in the command bar): every canvas action by name, found by typing. The labels are
// Indonesian; English keywords help people who know Figma's names. Tested in design-test.

export interface PaletteEntry {
  id: string;
  label: string;
  keywords: string[];
  /** shown on the right, e.g. "Ctrl+D" */
  shortcut?: string;
}

/** The actions, in the order the empty palette shows them. The canvas maps each id to what it does. */
export const PALETTE: PaletteEntry[] = [
  { id: "tool.select", label: "Pilih", keywords: ["select", "move", "pointer"], shortcut: "V" },
  { id: "tool.frame", label: "Buat bingkai", keywords: ["frame", "board", "container"], shortcut: "F" },
  { id: "tool.screen", label: "Buat layar", keywords: ["screen", "page", "artboard"] },
  { id: "tool.rect", label: "Buat kotak", keywords: ["rectangle", "box", "shape"], shortcut: "R" },
  { id: "tool.ellipse", label: "Buat elips", keywords: ["ellipse", "circle", "oval"], shortcut: "O" },
  { id: "tool.text", label: "Buat teks", keywords: ["text", "type", "label"], shortcut: "T" },
  { id: "tool.image", label: "Sisipkan gambar", keywords: ["image", "picture", "photo"] },
  { id: "tool.icon", label: "Sisipkan ikon", keywords: ["icon", "lucide"] },
  { id: "edit.undo", label: "Batalkan", keywords: ["undo"], shortcut: "Ctrl+Z" },
  { id: "edit.redo", label: "Ulangi", keywords: ["redo"], shortcut: "Ctrl+Y" },
  { id: "edit.duplicate", label: "Gandakan", keywords: ["duplicate", "copy", "clone"], shortcut: "Ctrl+D" },
  { id: "edit.delete", label: "Hapus", keywords: ["delete", "remove"], shortcut: "Del" },
  { id: "edit.select-all", label: "Pilih semua", keywords: ["select all"], shortcut: "Ctrl+A" },
  { id: "layout.row", label: "Auto layout baris", keywords: ["auto layout", "horizontal", "row", "flex"], shortcut: "Shift+A" },
  { id: "layout.column", label: "Auto layout kolom", keywords: ["auto layout", "vertical", "column", "stack"] },
  { id: "layout.remove", label: "Lepas auto layout", keywords: ["remove auto layout"] },
  { id: "arrange.front", label: "Bawa ke depan", keywords: ["bring to front", "forward"], shortcut: "Ctrl+]" },
  { id: "arrange.back", label: "Kirim ke belakang", keywords: ["send to back", "backward"], shortcut: "Ctrl+[" },
  { id: "node.hide", label: "Sembunyikan atau tampilkan", keywords: ["hide", "show", "visibility"], shortcut: "Ctrl+Shift+H" },
  { id: "node.lock", label: "Kunci atau buka kunci", keywords: ["lock", "unlock"], shortcut: "Ctrl+Shift+L" },
  { id: "component.create", label: "Jadikan komponen", keywords: ["create component", "component"], shortcut: "Ctrl+Alt+K" },
  { id: "component.detach", label: "Lepas salinan", keywords: ["detach instance", "instance"], shortcut: "Ctrl+Alt+B" },
  { id: "component.reset", label: "Atur ulang salinan", keywords: ["reset instance", "reset overrides"] },
  { id: "component.combine", label: "Gabungkan sebagai varian", keywords: ["combine as variants", "variant"] },
  { id: "component.main", label: "Buka komponen utama", keywords: ["go to main component", "master"] },
  { id: "ai.assistant", label: "Buat desain dengan AI", keywords: ["ai", "generate", "design system", "screens"] },
  { id: "ai.audit", label: "Audit desain", keywords: ["audit", "accessibility", "contrast", "check", "review"] },
  { id: "view.play", label: "Putar prototipe", keywords: ["play", "present", "prototype", "preview"], shortcut: "Ctrl+Alt+Enter" },
  { id: "view.prototype", label: "Buka tab Prototipe", keywords: ["prototype", "link", "interaction", "flow"] },
  { id: "view.motion", label: "Buka tab Gerak", keywords: ["motion", "animation", "animate"] },
  { id: "view.assets", label: "Buka tab Aset", keywords: ["assets", "library", "components"] },
  { id: "view.variables", label: "Buka Variabel", keywords: ["variables", "tokens", "dark mode", "mode"] },
  { id: "view.fit", label: "Pas ke layar", keywords: ["zoom to fit", "fit"], shortcut: "Shift+1" },
  { id: "view.selection", label: "Perbesar ke pilihan", keywords: ["zoom to selection"], shortcut: "Shift+2" },
  { id: "view.100", label: "Zoom 100%", keywords: ["actual size", "zoom reset"], shortcut: "Ctrl+0" },
  { id: "view.zoom-in", label: "Perbesar", keywords: ["zoom in"], shortcut: "Ctrl++" },
  { id: "view.zoom-out", label: "Perkecil", keywords: ["zoom out"], shortcut: "Ctrl+-" },
];

const words = (text: string) => text.toLowerCase().split(/[\s/-]+/).filter(Boolean);

/** Whether the letters of `query` appear in `text` in order, not necessarily together (bkt in "buat kotak"). */
function inOrder(query: string, text: string): boolean {
  let i = 0;
  for (const ch of text) if (ch === query[i]) i++;
  return i === query.length;
}

/** Lower is better: label start, a word start in the label, a keyword, inside a word, letters in order. */
function rank(entry: PaletteEntry, query: string): number | null {
  const label = entry.label.toLowerCase();
  if (label.startsWith(query)) return 0;
  if (words(label).some((w) => w.startsWith(query))) return 1;
  if (entry.keywords.some((k) => k.toLowerCase().startsWith(query) || words(k).some((w) => w.startsWith(query)))) return 2;
  if (label.includes(query)) return 3;
  if (inOrder(query, label.replace(/\s+/g, " "))) return 4;
  return null;
}

export function searchPalette(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries
    .map((entry, order) => ({ entry, order, score: rank(entry, q) }))
    .filter((r): r is { entry: PaletteEntry; order: number; score: number } => r.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((r) => r.entry);
}
