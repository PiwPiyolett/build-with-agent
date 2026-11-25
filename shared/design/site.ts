// The design as a website, written by BWA itself and the same every time (like FigCraft's Developer Mode): every
// screen a page (the start screen is index.html), one CSS file whose classes are named after the layers, the design's
// variables as named CSS custom properties, prototype clicks as links, and the motion library's keyframes on the
// layers for js/gerak.js to play. The AI then only adds behaviour (server/design/toWebsite.ts).
import { cssColor, nodeStyle, variableStyle, type Style } from "./css.ts";
import { motionPlan, type MotionSlot } from "./motion.ts";
import type { DesignDocument, DesignNode, FontValue } from "./model.ts";

export interface SiteOptions {
  /** an icon's SVG by its Lucide name, sized by its box (the server draws Lucide's) */
  iconSvg?: (name: string) => string;
}

export interface SitePage {
  screenId: string;
  file: string;
  title: string;
}

export interface DesignSite {
  /** text files, by their path in the website folder */
  files: { path: string; content: string }[];
  /** the start screen first */
  pages: SitePage[];
  /** pictures the pages use (gambar/…), to copy from the design folder */
  pictures: string[];
  /** fonts the pages use, for website_use_font */
  fonts: { family: string; weights: number[] }[];
}

const SLOTS: MotionSlot[] = ["enter", "text", "scroll", "hover", "loop"];
const MOTION_FILE = "js/gerak.js";
const CSS_FILE = "css/desain.css";

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => escapeText(s).replace(/"/g, "&quot;");
const kebab = (key: string) => (key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`));
const styleText = (style: Style) =>
  Object.entries(style)
    .map(([k, v]) => `${kebab(k)}: ${v};`)
    .join(" ");

/** "Katalog buku" -> "katalog-buku": letters, digits and dashes, safe as a file name and (with classSafe) a class. */
function slugOf(name: string, fallback: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return s || fallback;
}
/** Windows keeps some names for itself (con, nul, com1…), with any extension. */
const fileSafe = (s: string) => (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s) ? `halaman-${s}` : s);
/** A CSS class cannot start with a digit. */
const classSafe = (s: string) => (/^[0-9]/.test(s) ? `l-${s}` : s);
/** base, or base-2, base-3… when base is taken. */
function unique(taken: Set<string>, base: string): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  taken.add(name);
  return name;
}

export function designSite(doc: DesignDocument, opts: SiteOptions = {}): DesignSite {
  const screens = doc.pages.flatMap((pageId) => (doc.nodes[pageId]?.children ?? []).map((id) => doc.nodes[id]).filter((n) => n?.type === "screen"));
  // The front page: the first page's start screen (Jadikan layar awal), as Play starts there; else the first screen.
  const flowStart = doc.pages.map((p) => doc.nodes[p]?.flowStart).find((id) => !!id && screens.some((s) => s.id === id));
  const start = screens.find((s) => s.id === flowStart) ?? screens[0];
  const ordered = start ? [start, ...screens.filter((s) => s !== start)] : [];

  // File names: the start screen is the front page; the others are named after their screens.
  const takenFiles = new Set<string>(["index"]);
  const fileOf = new Map<string, string>();
  for (const s of ordered) fileOf.set(s.id, s === start ? "index.html" : `${unique(takenFiles, fileSafe(slugOf(s.name, "halaman")))}.html`);

  // Variables keep their names in CSS: Warna/Utama is --warna-utama (a font has --huruf-isi-family, -size, …).
  const takenVars = new Set<string>();
  const varNames = new Map(Object.values(doc.variables).map((v) => [v.id, unique(takenVars, slugOf(v.name, "variabel"))]));
  const named = (css: string) => css.replace(/--v-([A-Za-z0-9_]+)/g, (whole, id: string) => (varNames.has(id) ? `--${varNames.get(id)}` : whole));
  // All pages share one CSS file, so a class belongs to one screen (or one mode) only, even when names are the same.
  const takenClass = new Set<string>();
  const modeClass = new Map(doc.modes.map((m) => [m.id, unique(takenClass, `mode-${slugOf(m.name, "mode")}`)]));

  const rules: string[] = [];
  const pictures: string[] = [];
  const fonts = new Map<string, Set<number>>();
  const addFont = (family: string, weight: number) => fonts.set(family, (fonts.get(family) ?? new Set()).add(weight));
  let motion = false;
  let transitions = false;

  const page = (screen: DesignNode): string => {
    const screenClass = unique(takenClass, classSafe(slugOf(screen.name, "layar")));
    const takenClasses = new Set<string>();
    // The page's main heading: the first of its largest texts, when that is heading-sized.
    const texts: DesignNode[] = [];
    const collect = (id: string) => {
      const n = doc.nodes[id];
      if (!n?.visible) return;
      if (n.type === "text") texts.push(n);
      n.children.forEach(collect);
    };
    collect(screen.id);
    const biggest = Math.max(0, ...texts.map((t) => t.text?.fontSize ?? 0));
    const h1 = biggest >= 24 ? texts.find((t) => t.text?.fontSize === biggest)?.id : undefined;

    const element = (n: DesignNode, parent: DesignNode | null, inLink: boolean): string => {
      if (!n.visible) return "";
      const root = parent === null;
      const classes = [root ? screenClass : `${screenClass}__${unique(takenClasses, slugOf(n.name, n.type))}`];
      if (n.mode && modeClass.has(n.mode)) classes.push(modeClass.get(n.mode)!);

      let style = nodeStyle(root ? { ...n, x: 0, y: 0 } : n, parent, { assetUrl: (src) => src });
      if (root) {
        // A screen becomes the page: centred, as wide as the design at most, and free to grow taller.
        const { position: _p, left: _l, top: _t, width: _w, height: _h, ...rest } = style;
        style = { position: "relative", margin: "0 auto", width: "100%", maxWidth: `${Math.round(n.width)}px`, minHeight: `${Math.round(n.height)}px`, ...rest };
      }
      if (n.type === "icon") {
        const own = n.fills[0]?.color ?? "#1d1d1f";
        const tied = n.bindings?.["fills.0"];
        const { backgroundColor: _bg, backgroundImage: _img, ...rest } = style;
        style = { ...rest, display: "flex", alignItems: "center", justifyContent: "center", color: tied ? `var(--v-${tied}, ${cssColor(own)})` : cssColor(own) };
      }
      rules.push(`.${classes[0]} { ${named(styleText(style))} }`);

      const click = n.interactions?.find((s) => s.trigger === "click");
      const href = !inLink && click ? (click.action === "back" ? "javascript:history.back()" : fileOf.get(click.target ?? "")) : undefined;
      for (const s of n.interactions ?? []) if (s.transition !== "instant") transitions = true;
      const tag = href ? "a" : n.type === "text" ? (n.id === h1 ? "h1" : "p") : "div";

      const attrs = [`class="${classes.join(" ")}"`];
      if (href) attrs.push(`href="${escapeAttr(href)}"`);
      if (n.type === "image") attrs.push('role="img"', `aria-label="${escapeAttr(n.name)}"`);
      if (n.type === "icon") attrs.push('aria-hidden="true"');
      const plans = SLOTS.flatMap((slot) => {
        const step = n.motion?.[slot];
        const plan = step ? motionPlan(slot, step, { reducedMotion: false }) : null;
        if (!step || !plan) return [];
        // Endless loops have no number in JSON: gerak.js sets iterations from the slot.
        const { iterations: _i, ...options } = plan.options;
        return [{ slot, keyframes: plan.keyframes, options, ...(plan.stagger ? { stagger: plan.stagger, preset: step.preset } : {}) }];
      });
      if (plans.length) {
        motion = true;
        attrs.push(`data-gerak="${escapeAttr(JSON.stringify(plans))}"`);
      }
      const wait = root ? n.interactions?.find((s) => s.trigger === "after-delay" && s.action === "navigate" && fileOf.has(s.target ?? "")) : undefined;
      if (wait) {
        motion = true;
        attrs.push(`data-lanjut="${fileOf.get(wait.target!)}"`, `data-jeda="${wait.delay ?? 0}"`);
      }

      let inner = "";
      if (n.type === "text") {
        inner = escapeText(n.text?.content ?? "");
        if (n.text) addFont(n.text.fontFamily, n.text.fontWeight);
        const font = doc.variables[n.bindings?.["text.font"] ?? ""];
        for (const v of font ? Object.values(font.values) : []) addFont((v as FontValue).fontFamily, (v as FontValue).fontWeight);
      } else if (n.type === "icon") inner = opts.iconSvg?.(n.icon?.name ?? "star") ?? "";
      else inner = n.children.map((c) => (doc.nodes[c] ? element(doc.nodes[c], n, inLink || !!href) : "")).join("");
      if (n.type === "image" && n.image?.src && !pictures.includes(n.image.src)) pictures.push(n.image.src);
      return `<${tag} ${attrs.join(" ")}>${inner}</${tag}>`;
    };

    const body = element(screen, null, false);
    return [
      "<!doctype html>",
      '<html lang="id">',
      "<head>",
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<title>${escapeText(`${screen.name} · ${doc.name}`)}</title>`,
      `<link rel="stylesheet" href="${CSS_FILE}">`,
      "</head>",
      "<body>",
      body,
      "@@MOTION@@",
      "</body>",
      "</html>",
      "",
    ].join("\n");
  };

  const htmlPages = ordered.map((s) => ({ screen: s, html: page(s) }));
  const script = motion ? `<script src="${MOTION_FILE}" defer></script>` : "";
  const files = htmlPages.map(({ screen, html }) => ({
    path: fileOf.get(screen.id)!,
    content: html.replace("@@MOTION@@\n", script ? `${script}\n` : ""),
  }));

  const varBlock = (modeId?: string) =>
    named(
      Object.entries(variableStyle(doc, modeId))
        .map(([k, v]) => `${k}: ${v};`)
        .join(" "),
    );
  const css = [
    `/* Dibuat BWA dari desain "${doc.name.replace(/\*\//g, "")}" (BWADesain). Warna, huruf, dan jarak ada di variabel :root. */`,
    "*, *::before, *::after { box-sizing: border-box; }",
    "body { margin: 0; }",
    ":where(h1, p) { margin: 0; }",
    ":where(a) { display: block; color: inherit; text-decoration: none; }",
    "svg { width: 100%; height: 100%; display: block; }",
    ...(Object.keys(doc.variables).length ? [`:root { ${varBlock()} }`, ...doc.modes.map((m) => `.${modeClass.get(m.id)} { ${varBlock(m.id)} }`)] : []),
    ...(transitions ? ["@view-transition { navigation: auto; }"] : []),
    ...rules,
    "",
  ].join("\n");
  files.push({ path: CSS_FILE, content: css });
  if (motion) files.push({ path: MOTION_FILE, content: MOTION_RUNTIME });

  return {
    files,
    pages: ordered.map((s) => ({ screenId: s.id, file: fileOf.get(s.id)!, title: s.name })),
    pictures,
    fonts: [...fonts]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([family, weights]) => ({ family, weights: [...weights].sort((a, b) => a - b) })),
  };
}

/**
 * js/gerak.js: plays what data-gerak holds, the way BWADesain's Play mode does (src/design/PlayMode.tsx): on
 * arrival, held until scrolled into view, forward on hover and back on leaving, and loops for good. Text effects move
 * a copy cut into letters or words, laid over the text, so the page's own text never changes. Plain ES5 without a
 * build step, so anyone (or the AI) can read and edit it in the website folder.
 */
const MOTION_RUNTIME = `// gerak.js: efek gerak website ini, ditulis BWA dari desain BWADesain. Atribut data-gerak di setiap lapisan
// berisi keyframes yang dihitung BWA dari preset geraknya; berkas ini hanya memutarnya. Tidak ada yang bergerak
// kalau komputer diatur untuk mengurangi animasi.
(function () {
  "use strict";
  // Layar pembuka yang pindah sendiri setelah jeda.
  var next = document.querySelector("[data-lanjut]");
  if (next) {
    setTimeout(function () {
      location.href = next.getAttribute("data-lanjut");
    }, Number(next.getAttribute("data-jeda")) || 0);
  }
  if (!window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !Element.prototype.animate) return;

  // Pengaman: animasi hanya maju selama jendela menggambar. Di tab yang tersembunyi atau jendela yang diminimalkan,
  // isi yang masuk dengan gerak bisa tertahan tak terlihat; setelah waktunya lewat, animasinya diselesaikan saja.
  function settle(anims, options, extra) {
    setTimeout(function () {
      anims.forEach(function (a) {
        if (a.playState !== "finished") a.finish();
      });
    }, options.delay + options.duration + (extra || 0) + 500);
  }

  // Huruf demi huruf, atau kata demi kata dengan spasinya tetap.
  function pieces(text, preset) {
    if (preset === "words") return text.split(/(\\s+)/).filter(function (p) { return p !== ""; });
    return Array.from(text);
  }

  // Efek teks: salinan yang dipecah diletakkan tepat di atas teks asli, lalu dibuang setelah selesai.
  function playText(el, g, options) {
    var copy = el.cloneNode(false);
    copy.removeAttribute("data-gerak");
    copy.setAttribute("aria-hidden", "true");
    copy.style.position = "absolute";
    copy.style.left = el.offsetLeft + "px";
    copy.style.top = el.offsetTop + "px";
    copy.style.width = el.offsetWidth + "px";
    copy.style.height = el.offsetHeight + "px";
    copy.style.margin = "0";
    copy.style.pointerEvents = "none";
    var spans = pieces(el.textContent || "", g.preset).map(function (piece) {
      var span = document.createElement("span");
      span.textContent = piece;
      span.style.display = "inline-block";
      span.style.whiteSpace = "pre";
      copy.appendChild(span);
      return span;
    });
    el.parentElement.appendChild(copy);
    el.style.visibility = "hidden";
    var anims = spans.map(function (span, i) {
      return span.animate(g.keyframes, Object.assign({}, options, { delay: options.delay + i * (g.stagger || 0) }));
    });
    var done = function () {
      copy.remove();
      el.style.visibility = "";
    };
    var last = anims[anims.length - 1];
    if (last) last.finished.then(done, done);
    else done();
    settle(anims, options, spans.length * (g.stagger || 0));
  }

  // Saat digulir: ditahan di bingkai pertama sampai 15% lapisannya terlihat.
  var observer =
    "IntersectionObserver" in window
      ? new IntersectionObserver(
          function (entries) {
            entries.forEach(function (entry) {
              if (!entry.isIntersecting) return;
              observer.unobserve(entry.target);
              (entry.target.__gerak || []).forEach(function (a) { a.play(); });
            });
          },
          { threshold: 0.15 }
        )
      : null;

  document.querySelectorAll("[data-gerak]").forEach(function (el) {
    var list;
    try {
      list = JSON.parse(el.getAttribute("data-gerak"));
    } catch (err) {
      return;
    }
    list.forEach(function (g) {
      var options = Object.assign({}, g.options, { iterations: g.slot === "loop" ? Infinity : 1 });
      if (g.slot === "text") return playText(el, g, options);
      if (g.slot === "hover") {
        var moves = null;
        el.addEventListener("pointerenter", function () {
          if (!moves) moves = el.animate(g.keyframes, options);
          else {
            moves.playbackRate = 1;
            moves.play();
          }
        });
        el.addEventListener("pointerleave", function () {
          if (moves) moves.reverse();
        });
        return;
      }
      var animation = el.animate(g.keyframes, options);
      if (g.slot === "enter") settle([animation], options);
      if (g.slot === "scroll") {
        animation.pause();
        el.__gerak = (el.__gerak || []).concat(animation);
        if (observer) observer.observe(el);
        else animation.play();
      }
    });
  });
})();
`;
