import { useEffect, useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Modal } from "./ui";

export const WISHES_PLACEHOLDER = "Misalnya: warna biru, gaya ceria, ada bagian galeri.";

/** The optional wishes box, as a field. Shared by the Website screen's empty state and WishesDialog. */
export function WishesField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <label className="block text-left">
      <span className="text-[13px] font-semibold text-ink">
        Keinginan tambahan <span className="font-normal text-steel">(boleh dikosongkan)</span>
      </span>
      <textarea
        className="field mt-1.5 min-h-[76px] resize-y text-[13.5px]"
        placeholder={WISHES_PLACEHOLDER}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={2000}
        disabled={disabled}
      />
    </label>
  );
}

/**
 * Asks for the optional wishes before the AI builds a website. Pressing its button is also the confirmation, which
 * is why Bangun ulang uses it: the dialog says what happens to the current site before anything starts.
 */
export function WishesDialog({
  open,
  title,
  body,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
  secondary,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (wishes: string) => void;
  /** another way forward, on the left of the footer (the quick path's "Desain dulu") */
  secondary?: { label: string; icon?: ReactNode; onClick: () => void };
}) {
  const [wishes, setWishes] = useState("");
  useEffect(() => {
    if (open) setWishes("");
  }, [open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="Website"
      title={title}
      footer={
        <div className="flex justify-end gap-2">
          {secondary && (
            <button className="btn btn-secondary mr-auto gap-1.5" onClick={secondary.onClick} disabled={busy}>
              {secondary.icon}
              {secondary.label}
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>
            Batal
          </button>
          <button className="btn btn-primary" onClick={() => onConfirm(wishes.trim())} disabled={busy}>
            <Sparkles size={16} /> {confirmLabel}
          </button>
        </div>
      }
    >
      <p className="text-[14px] leading-relaxed text-ink-2">{body}</p>
      <div className="mt-4">
        <WishesField value={wishes} onChange={setWishes} />
      </div>
    </Modal>
  );
}
