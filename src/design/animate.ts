// Running BWA's motion library (shared/design/motion.ts) on real elements, for the Gerak tab's preview and for Play.
// Text effects animate a copy of the text cut into letters or words, laid exactly over the original, so React's own
// text is never touched; the copy goes away when the animation ends.
import { motionPlan, textPieces, type MotionSlot } from "../../shared/design/motion";
import type { MotionStep } from "../../shared/design/model";

/** Whether Windows (or the browser) asks for less motion. */
export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** Plays one motion step on an element. Returns the animations (so a hover can be reversed), or [] when nothing moves. */
export function playMotion(el: HTMLElement, slot: MotionSlot, step: MotionStep): Animation[] {
  const plan = motionPlan(slot, step, { reducedMotion: reducedMotion() });
  if (!plan) return [];
  if (slot !== "text") return [el.animate(plan.keyframes as Keyframe[], plan.options)];

  const copy = el.cloneNode(false) as HTMLElement;
  copy.removeAttribute("data-node");
  copy.style.position = "absolute";
  copy.style.left = `${el.offsetLeft}px`;
  copy.style.top = `${el.offsetTop}px`;
  copy.style.width = `${el.offsetWidth}px`;
  copy.style.height = `${el.offsetHeight}px`;
  copy.style.margin = "0";
  copy.style.pointerEvents = "none";
  const pieces = textPieces(el.textContent ?? "", step.preset);
  const spans = pieces.map((piece) => {
    const span = document.createElement("span");
    span.textContent = piece;
    span.style.display = "inline-block";
    span.style.whiteSpace = "pre";
    copy.appendChild(span);
    return span;
  });
  el.parentElement?.appendChild(copy);
  el.style.visibility = "hidden";
  const animations = spans.map((span, i) => span.animate(plan.keyframes as Keyframe[], { ...plan.options, delay: plan.options.delay + i * (plan.stagger ?? 0) }));
  const last = animations.at(-1);
  const done = () => {
    copy.remove();
    el.style.visibility = "";
  };
  if (last) last.finished.then(done, done);
  else done();
  return animations;
}
