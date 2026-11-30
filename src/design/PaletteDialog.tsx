// The Ctrl+K palette (also "/" in the command bar): type to find an action, arrows to move, Enter to run it.
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cx } from "../lib/format";
import { PALETTE, searchPalette } from "./palette";

export function PaletteDialog({ open, onClose, onRun, initial = "" }: { open: boolean; onClose: () => void; onRun: (id: string) => void; initial?: string }) {
  const [query, setQuery] = useState(initial);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setQuery(initial);
    setActive(0);
    setTimeout(() => input.current?.focus(), 0);
  }, [open, initial]);
  if (!open) return null;
  const results = searchPalette(PALETTE, query);
  const run = (id: string | undefined) => {
    if (!id) return;
    onClose();
    onRun(id);
  };
  return (
    <div className="design-palette-backdrop" onMouseDown={onClose}>
      <div className="design-palette" role="dialog" aria-label="Palet perintah" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-rule-2 px-3">
          <Search size={15} className="text-steel" />
          <input
            ref={input}
            className="h-11 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-mute"
            placeholder="Cari perintah, misalnya gandakan atau auto layout"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") onClose();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              }
              if (e.key === "Enter") run(results[active]?.id);
            }}
          />
        </div>
        <ul className="max-h-[320px] overflow-y-auto py-1" role="listbox">
          {results.length === 0 && <li className="px-3 py-3 text-[13px] text-steel">Tidak ada perintah yang cocok.</li>}
          {results.map((entry, i) => (
            <li key={entry.id} role="option" aria-selected={i === active}>
              <button type="button" className={cx("palette-row", i === active && "is-active")} onMouseEnter={() => setActive(i)} onClick={() => run(entry.id)}>
                <span>{entry.label}</span>
                {entry.shortcut && <span className="kbd">{entry.shortcut}</span>}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
