// BWA's own motion library (not GSAP, not React Bits: their licences do not allow it; the kinds of effect are what
// inspired it). Each preset becomes Web Animations keyframes and timing, the same in the canvas preview, in Play, and
// (stage D-7) in the website BWA writes. When the computer asks for less motion, nothing moves.
import type { MotionStep } from "./model.ts";

export type MotionSlot = "enter" | "hover" | "scroll" | "text" | "loop";
export type Keyframe = Record<string, string | number>;

/** One animation: Element.animate(keyframes, options). Text effects run it per letter or word, `stagger` ms apart. */
export interface MotionPlan {
  keyframes: Keyframe[];
  options: { duration: number; delay: number; easing: string; fill: "both"; iterations: number };
  stagger?: number;
}

/** The curves, as CSS: settle quickly (expo out), smooth both ends, even, or overshoot a little and come back. */
export const EASING_CSS: Record<string, string> = {
  "ease-out": "cubic-bezier(0.16, 1, 0.3, 1)",
  "ease-in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
  linear: "linear",
  spring: "cubic-bezier(0.34, 1.56, 0.64, 1)",
};

const appear = (from: Keyframe): Keyframe[] => [
  { opacity: 0, ...from },
  { opacity: 1, ...Object.fromEntries(Object.keys(from).map((k) => [k, "none"])) },
];

/** Where each preset starts from (and, for hover, where it goes). */
const PRESETS: Record<MotionSlot, Record<string, Keyframe[]>> = {
  enter: {
    fade: [{ opacity: 0 }, { opacity: 1 }],
    "fade-up": appear({ transform: "translateY(16px)" }),
    "fade-down": appear({ transform: "translateY(-16px)" }),
    "slide-left": appear({ transform: "translateX(24px)" }),
    "slide-right": appear({ transform: "translateX(-24px)" }),
    "scale-in": appear({ transform: "scale(0.92)" }),
    "blur-in": appear({ filter: "blur(8px)" }),
  },
  hover: {
    lift: [{ transform: "none" }, { transform: "translateY(-4px)" }],
    grow: [{ transform: "none" }, { transform: "scale(1.04)" }],
    glow: [{ filter: "none" }, { filter: "drop-shadow(0 6px 18px rgba(0, 0, 0, 0.22))" }],
    dim: [{ opacity: 1 }, { opacity: 0.7 }],
  },
  scroll: {
    "reveal-up": appear({ transform: "translateY(24px)" }),
    "reveal-fade": [{ opacity: 0 }, { opacity: 1 }],
    "reveal-scale": appear({ transform: "scale(0.94)" }),
  },
  text: {
    letters: appear({ transform: "translateY(0.4em)" }),
    words: appear({ transform: "translateY(0.4em)" }),
    typewriter: [{ opacity: 0 }, { opacity: 1 }],
  },
  loop: {
    gradient: [{ backgroundPosition: "0% 50%" }, { backgroundPosition: "100% 50%" }, { backgroundPosition: "0% 50%" }],
  },
};

/** Milliseconds between one letter (or word) and the next. */
const STAGGER: Record<string, number> = { letters: 30, words: 80, typewriter: 45 };

/**
 * The animation for one motion step, or null when there is none: less motion asked for, an unknown preset, or no
 * duration. Text effects animate each piece (textPieces) with the same keyframes, `stagger` ms apart.
 */
export function motionPlan(slot: MotionSlot, step: MotionStep, opts: { reducedMotion: boolean }): MotionPlan | null {
  if (opts.reducedMotion) return null;
  const keyframes = PRESETS[slot]?.[step.preset];
  if (!keyframes) return null;
  const typewriter = slot === "text" && step.preset === "typewriter";
  if (step.duration <= 0 && !typewriter) return null;
  const easing = typewriter ? "steps(1, end)" : EASING_CSS[step.easing ?? (slot === "loop" ? "ease-in-out" : "ease-out")] ?? EASING_CSS["ease-out"];
  const plan: MotionPlan = {
    keyframes,
    options: { duration: typewriter ? STAGGER.typewriter : step.duration, delay: step.delay, easing, fill: "both", iterations: slot === "loop" ? Infinity : 1 },
  };
  if (slot === "text") plan.stagger = STAGGER[step.preset];
  return plan;
}

/** A text cut into what a text effect moves: letters, or words with the spaces between them kept as they are. */
export function textPieces(content: string, preset: string): string[] {
  if (preset === "words") return content.split(/(\s+)/).filter((piece) => piece !== "");
  return [...content];
}
