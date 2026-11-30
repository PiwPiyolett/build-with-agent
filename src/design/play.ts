// Play mode's logic, apart from drawing: which screen shows first, what a click or a wait does, the way back, and the
// prototype arrows the canvas draws. Pure, so it is tested in design-test; PlayMode.tsx draws and animates it.
import { subtreeOf } from "../../shared/design/base";
import type { DesignDocument, Interaction } from "../../shared/design/model";
import { isScreen } from "../../shared/design/prototype";

type Transition = Interaction["transition"];
export interface PlayTransition {
  kind: Transition;
  duration: number;
  /** going back: the transition that brought this screen in, played the other way */
  back: boolean;
}
export interface PlayState {
  screen: string | null;
  /** the screens before this one, with how each next one came in (for the way back) */
  history: { screen: string; via: Transition; duration: number }[];
  /** how the current screen came in; null for the first */
  transition: PlayTransition | null;
}

const REVERSE: Record<Transition, Transition> = {
  instant: "instant",
  fade: "fade",
  "slide-left": "slide-right",
  "slide-right": "slide-left",
  "slide-up": "slide-down",
  "slide-down": "slide-up",
};

/** The screens of a page Play can show, in page order. */
export const screensOf = (doc: DesignDocument, pageId: string) => (doc.nodes[pageId]?.children ?? []).filter((id) => isScreen(doc, id));

/** Where Play starts: the screen asked for, else the page's start screen, else its first screen. */
export function playStart(doc: DesignDocument, pageId: string, from?: string): PlayState {
  const screens = screensOf(doc, pageId);
  const start = [from, doc.nodes[pageId]?.flowStart].find((id): id is string => !!id && screens.includes(id)) ?? screens[0] ?? null;
  return { screen: start, history: [], transition: null };
}

/** What one interaction does from `state`; the same state when it leads nowhere (no way back, a deleted screen). */
function follow(doc: DesignDocument, state: PlayState, step: Interaction): PlayState {
  if (step.action === "back") {
    const last = state.history.at(-1);
    if (!last) return state;
    return { screen: last.screen, history: state.history.slice(0, -1), transition: { kind: REVERSE[last.via], duration: last.duration, back: true } };
  }
  if (!state.screen || !step.target || !isScreen(doc, step.target)) return state;
  return {
    screen: step.target,
    history: [...state.history, { screen: state.screen, via: step.transition, duration: step.duration }],
    transition: { kind: step.transition, duration: step.duration, back: false },
  };
}

/** A click on a layer: the nearest layer at or above it (up to the screen) with a click interaction decides. */
export function playClick(doc: DesignDocument, state: PlayState, nodeId: string): PlayState {
  for (let at: string | null = nodeId; at; at = doc.nodes[at]?.parent ?? null) {
    const node = doc.nodes[at];
    if (!node || node.type === "page") break;
    const step = node.interactions?.find((s) => s.trigger === "click");
    if (step) return follow(doc, state, step);
    if (at === state.screen) break;
  }
  return state;
}

/** The current screen's wait (a splash screen): how long, and where it leads; null when it has none or leads nowhere. */
export function playWait(doc: DesignDocument, state: PlayState): { delay: number; next: PlayState } | null {
  const step = state.screen ? doc.nodes[state.screen]?.interactions?.find((s) => s.trigger === "after-delay") : undefined;
  if (!step) return null;
  const next = follow(doc, state, step);
  return next === state ? null : { delay: step.delay ?? 0, next };
}

export interface PrototypeLink {
  from: string;
  /** the screen the layer is on */
  screen: string;
  /** the screen it leads to; null for "back" */
  to: string | null;
  trigger: Interaction["trigger"];
  /** leads to a screen that was deleted */
  broken: boolean;
}

/** Every link on a page, for the arrows the canvas draws in the Prototipe tab. */
export function prototypeLinks(doc: DesignDocument, pageId: string): PrototypeLink[] {
  const links: PrototypeLink[] = [];
  for (const screen of screensOf(doc, pageId)) {
    for (const n of subtreeOf(doc.nodes, screen)) {
      for (const step of n.interactions ?? []) {
        const navigate = step.action === "navigate";
        links.push({ from: n.id, screen, to: navigate ? (step.target ?? null) : null, trigger: step.trigger, broken: navigate && !isScreen(doc, step.target) });
      }
    }
  }
  return links;
}
