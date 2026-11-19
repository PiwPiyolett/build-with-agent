// Play: the prototype running, like Figma's presentation view. One screen at a time inside a phone or desktop frame;
// clicks and waits follow the links (play.ts), screens come in with their transition, and every layer moves as its
// Gerak tab says (motion.ts, through animate.ts). A screen taller than the frame scrolls, so "when scrolled into view"
// shows too. When Windows asks for less motion, screens switch at once and nothing moves.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, Monitor, RotateCcw, Smartphone, X } from "lucide-react";
import { subtreeOf } from "../../shared/design/base";
import { variableStyle } from "../../shared/design/css";
import type { DesignDocument } from "../../shared/design/model";
import { NodeView, type DrawOptions } from "./NodeView";
import { playClick, playStart, playWait, type PlayState, type PlayTransition } from "./play";
import { playMotion, reducedMotion } from "./animate";

type Device = "phone" | "desktop";

interface Props {
  doc: DesignDocument;
  pageId: string;
  /** start here (the selected screen), else the page's start screen */
  from?: string;
  assetUrl: (src: string) => string;
  onClose: () => void;
}

/** How the incoming screen (and the outgoing one, pushed a little) move for a transition. */
function transitionFrames(t: PlayTransition): { incoming: Keyframe[]; outgoing: Keyframe[] } | null {
  const away = (x: string, y: string) => [{ transform: "none" }, { transform: `translate(${x}, ${y})`, opacity: 0.6 }];
  switch (t.kind) {
    case "fade":
      return { incoming: [{ opacity: 0 }, { opacity: 1 }], outgoing: [{ opacity: 1 }, { opacity: 1 }] };
    case "slide-left":
      return { incoming: [{ transform: "translateX(100%)" }, { transform: "none" }], outgoing: away("-30%", "0") };
    case "slide-right":
      return { incoming: [{ transform: "translateX(-100%)" }, { transform: "none" }], outgoing: away("30%", "0") };
    case "slide-up":
      return { incoming: [{ transform: "translateY(100%)" }, { transform: "none" }], outgoing: away("0", "-30%") };
    case "slide-down":
      return { incoming: [{ transform: "translateY(-100%)" }, { transform: "none" }], outgoing: away("0", "30%") };
    default:
      return null;
  }
}

export function PlayMode({ doc, pageId, from, assetUrl, onClose }: Props) {
  const [state, setState] = useState<PlayState>(() => playStart(doc, pageId, from));
  const [leaving, setLeaving] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const first = state.screen ? doc.nodes[state.screen] : null;
  const [device, setDevice] = useState<Device>(() => (first && first.width > 480 ? "desktop" : "phone"));
  const [room, setRoom] = useState({ width: window.innerWidth, height: window.innerHeight });
  const incoming = useRef<HTMLDivElement>(null);
  const outgoing = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);

  const go = (next: PlayState) => {
    if (next === state) return;
    setLeaving(next.transition && next.transition.kind !== "instant" && !reducedMotion() ? state.screen : null);
    setState(next);
    setTurn((t) => t + 1);
  };

  useEffect(() => {
    const onResize = () => setRoom({ width: window.innerWidth, height: window.innerHeight });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if ((e.key === "ArrowLeft" || e.key === "Backspace") && state.history.length) {
        const last = state.history.at(-1)!;
        go({ screen: last.screen, history: state.history.slice(0, -1), transition: { kind: "instant", duration: 0, back: true } });
      }
      if (e.key.toLowerCase() === "r") restart();
      e.stopPropagation();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey, true);
    };
  });

  // A screen that moves on by itself (a splash screen).
  useEffect(() => {
    const wait = playWait(doc, state);
    if (!wait) return;
    const timer = window.setTimeout(() => go(wait.next), wait.delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, doc]);

  // The screen coming in: its transition, then every layer's motion. Cleaned up when the next screen comes.
  useLayoutEffect(() => {
    const layer = incoming.current;
    if (!layer || !state.screen) return;
    viewport.current?.scrollTo({ top: 0 });
    const cleanups: (() => void)[] = [];
    const t = state.transition;
    const frames = t && leaving && !reducedMotion() ? transitionFrames(t) : null;
    if (frames && t) {
      const timing = { duration: Math.max(1, t.duration), easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" as const };
      const clear = () => setLeaving(null);
      outgoing.current?.animate(frames.outgoing, timing);
      layer.animate(frames.incoming, timing).finished.then(clear, clear);
      // An animation only finishes while the window draws; a timer also runs while it is hidden or minimised, so the
      // old screen never stays behind.
      const timer = window.setTimeout(clear, timing.duration + 150);
      cleanups.push(() => window.clearTimeout(timer));
    } else setLeaving(null);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          (entry.target as HTMLElement & { __reveal?: Animation[] }).__reveal?.forEach((a) => a.play());
        }
      },
      { root: viewport.current, threshold: 0.15 },
    );
    cleanups.push(() => observer.disconnect());
    for (const node of subtreeOf(doc.nodes, state.screen)) {
      const el = layer.querySelector<HTMLElement>(`[data-node="${node.id}"]`);
      if (!el) continue;
      if (node.interactions?.some((s) => s.trigger === "click")) el.style.cursor = "pointer";
      const m = node.motion;
      if (m.enter) playMotion(el, "enter", m.enter);
      if (m.text) playMotion(el, "text", m.text);
      if (m.loop) {
        const loops = playMotion(el, "loop", m.loop);
        cleanups.push(() => loops.forEach((a) => a.cancel()));
      }
      if (m.scroll) {
        // Held at its first frame until it scrolls into view.
        const reveal = playMotion(el, "scroll", m.scroll);
        reveal.forEach((a) => a.pause());
        (el as HTMLElement & { __reveal?: Animation[] }).__reveal = reveal;
        observer.observe(el);
      }
      if (m.hover) {
        const step = m.hover;
        let moves: Animation[] = [];
        const enter = () => {
          if (!moves.length) moves = playMotion(el, "hover", step);
          else
            moves.forEach((a) => {
              a.playbackRate = 1;
              a.play();
            });
        };
        const leave = () => moves.forEach((a) => a.reverse());
        el.addEventListener("pointerenter", enter);
        el.addEventListener("pointerleave", leave);
        cleanups.push(() => {
          el.removeEventListener("pointerenter", enter);
          el.removeEventListener("pointerleave", leave);
        });
      }
    }
    return () => cleanups.forEach((c) => c());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  const restart = () => go({ ...playStart(doc, pageId, from), transition: { kind: "fade", duration: 200, back: false } });

  const screen = state.screen ? doc.nodes[state.screen] : null;
  const opts: DrawOptions = useMemo(
    () => ({ assetUrl, overrides: Object.fromEntries([state.screen, leaving].filter(Boolean).map((id) => [id as string, { x: 0, y: 0 }])), editingText: null }),
    [assetUrl, state.screen, leaving],
  );
  const page = doc.nodes[pageId];
  const variables = useMemo(() => variableStyle(doc) as CSSProperties, [doc]);

  if (!screen || !page) {
    return (
      <div className="play-backdrop" role="dialog" aria-label="Putar prototipe">
        <p className="text-white/80">Halaman ini belum punya layar untuk diputar.</p>
        <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={onClose}>
          Tutup
        </button>
      </div>
    );
  }

  // The frame shows one device-sized view of the screen; a taller screen scrolls inside it.
  const width = screen.width;
  const height = device === "phone" ? Math.min(screen.height, Math.round(width * 2.17)) : Math.min(screen.height, Math.round(width * 0.625));
  const chrome = device === "phone" ? { pad: 12, top: 12 } : { pad: 0, top: 30 };
  const scale = Math.min(1, (room.width - 48) / (width + chrome.pad * 2), (room.height - 120) / (height + chrome.pad * 2 + chrome.top));

  return (
    <div className="play-backdrop" role="dialog" aria-modal="true" aria-label="Putar prototipe">
      <div className="play-bar">
        <span className="play-title">{screen.name}</span>
        <button
          type="button"
          className="play-btn"
          disabled={!state.history.length}
          onClick={() => {
            const last = state.history.at(-1);
            if (last) go({ screen: last.screen, history: state.history.slice(0, -1), transition: { kind: "instant", duration: 0, back: true } });
          }}
          aria-label="Layar sebelumnya"
          title="Layar sebelumnya (←)"
        >
          <ChevronLeft size={16} />
        </button>
        <button type="button" className="play-btn" onClick={restart} aria-label="Ulang dari awal" title="Ulang dari awal (R)">
          <RotateCcw size={15} />
        </button>
        <button type="button" className="play-btn" onClick={() => setDevice((d) => (d === "phone" ? "desktop" : "phone"))} aria-label={device === "phone" ? "Tampilkan sebagai desktop" : "Tampilkan sebagai HP"} title={device === "phone" ? "Bingkai desktop" : "Bingkai HP"}>
          {device === "phone" ? <Monitor size={15} /> : <Smartphone size={15} />}
        </button>
        <button type="button" className="play-btn" onClick={onClose} aria-label="Tutup" title="Tutup (Esc)">
          <X size={16} />
        </button>
      </div>
      <div style={{ transform: `scale(${scale})`, transformOrigin: "center" }}>
        <div className={device === "phone" ? "play-phone" : "play-desktop"} style={{ padding: chrome.pad, paddingTop: chrome.pad + (device === "desktop" ? chrome.top : 0) }}>
          {device === "desktop" && (
            <div className="play-desktop-bar" aria-hidden>
              <span />
              <span />
              <span />
            </div>
          )}
          <div
            ref={viewport}
            className="play-viewport"
            style={{ width, height, ...variables }}
            onClick={(e) => {
              const hit = (e.target as HTMLElement).closest<HTMLElement>("[data-node]")?.dataset.node;
              if (hit) go(playClick(doc, state, hit));
            }}
          >
            {leaving && doc.nodes[leaving] && (
              <div ref={outgoing} className="play-layer" key={`out-${leaving}-${turn}`}>
                <NodeView doc={doc} id={leaving} parent={page} opts={opts} />
              </div>
            )}
            <div ref={incoming} className="play-layer" key={`in-${state.screen}-${turn}`} style={{ height: screen.height }}>
              <NodeView doc={doc} id={screen.id} parent={page} opts={opts} />
            </div>
          </div>
        </div>
      </div>
      <p className="play-hint">Klik bagian yang punya sambungan · Esc untuk kembali ke kanvas</p>
    </div>
  );
}
