import { useEffect, useState } from "react";
import { ArrowRight, Check, Minus } from "lucide-react";
import type { ImportAssessment, StartPoint } from "../../shared/types";
import { cx } from "../lib/format";
import { CHECKLIST_LABEL, START_OPTIONS } from "../lib/imports";
import { Modal } from "./ui";

/**
 * The import assessor's answer: what the documents say and what they lack, and where to start. The proposed start
 * is selected first, but any of the three can be picked: it is a suggestion.
 */
export function AssessmentDialog({
  open,
  assessment,
  busy,
  onClose,
  onStart,
}: {
  open: boolean;
  assessment: ImportAssessment;
  busy?: boolean;
  onClose: () => void;
  onStart: (point: StartPoint) => void;
}) {
  const [picked, setPicked] = useState<StartPoint>(assessment.start);
  useEffect(() => {
    if (open) setPicked(assessment.start);
  }, [open, assessment.start]);
  const present = assessment.checklist.filter((i) => i.present).length;
  const choice = START_OPTIONS.find((o) => o.point === picked)!;

  return (
    <Modal
      open={open}
      onClose={onClose}
      eyebrow="Impor · Agent 1"
      title="Dokumenmu sudah dinilai"
      width="max-w-2xl"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Nanti saja
          </button>
          <button className="btn btn-primary" onClick={() => onStart(picked)} disabled={busy}>
            {choice.label} <ArrowRight size={16} />
          </button>
        </>
      }
    >
      <p className="text-[14px] text-ink-2">
        <span className="font-semibold text-ink">
          {present} dari {assessment.checklist.length}
        </span>{" "}
        hal penting sudah dijelaskan dokumenmu.
      </p>
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2" aria-label="Daftar periksa dokumen">
        {assessment.checklist.map((item) => (
          <li key={item.key} className="flex items-start gap-2.5 rounded-xl border border-rule-2 px-3 py-2.5">
            <span
              className={cx(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full",
                item.present ? "bg-led-green/15 text-pair-green" : "bg-led-amber/20 text-ink-2",
              )}
              aria-label={item.present ? "ada" : "kurang"}
            >
              {item.present ? <Check size={12} strokeWidth={3} /> : <Minus size={12} strokeWidth={3} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold text-ink">{CHECKLIST_LABEL[item.key]}</span>
              <span className="block text-[12.5px] leading-snug text-steel">{item.note || (item.present ? "Ada" : "Belum dijelaskan")}</span>
            </span>
          </li>
        ))}
      </ul>
      {assessment.reason && <p className="mt-3 text-[13.5px] leading-relaxed text-ink-2">{assessment.reason}</p>}

      <fieldset className="mt-5">
        <legend className="eyebrow mb-2">Mulai dari mana?</legend>
        <div className="grid gap-2" role="group" aria-label="Titik mulai">
          {START_OPTIONS.map((option) => (
            <button
              key={option.point}
              type="button"
              className="tile"
              aria-pressed={picked === option.point}
              onClick={() => setPicked(option.point)}
            >
              <span className="tick tick-radio">{picked === option.point && <Check size={12} strokeWidth={3} />}</span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-[14.5px] font-bold leading-snug text-ink">
                  {option.label}
                  {option.point === assessment.start && <span className="tag">Disarankan</span>}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{option.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </fieldset>
    </Modal>
  );
}
