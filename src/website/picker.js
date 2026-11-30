// BWA's element picker. The preview server (server/website/preview.ts) adds it to every page of a website preview.
// It is plain JavaScript in one function, with no globals, so it cannot clash with the site's own code.
//
// It talks to the BWA window that holds the preview through postMessage.
// Sent to BWA:
//   bwa:ready         { file }                      the page loaded; BWA answers with the current mode
//   bwa:select        { file, index, editable, selector, tag, html, text, rect }   an element clicked in Revisi mode
//   bwa:edit-text     { file, index, before, text } a text edited in place (double click), to be saved by BWA
//   bwa:edit-refused  { file, index, reason }       a double click on something that cannot be edited in place
// Accepted, only from the window that holds the preview:
//   bwa:mode          { mode: "view" | "revise", accent?: "#rrggbb" }
//                     Lihat: the site behaves normally. Revisi: hover, click, double click. accent: BWA's brand colour
//                     (red for SMK Telkom, indigo for the general edition), which this script cannot know by itself.
//   bwa:reload        {}                            e.g. after BWA refused to save an edit
(() => {
  const script = document.currentScript;
  const file = (script && script.getAttribute("data-bwa-file")) || "index.html";
  const embedded = window.parent !== window;
  let accent = "#e4262c";

  let mode = "view";
  /** the text being edited in place: { el, before } */
  let editing = null;
  let reloadWaiting = false;
  /** A double click arrives as click, click, dblclick: the second click on the same element is not sent again. */
  let lastPick = { el: null, at: 0 };

  const post = (type, data) => {
    // The data is only what the page itself shows, so any parent may read it. BWA checks where it came from.
    if (embedded) window.parent.postMessage({ type, file, ...data }, "*");
  };

  // ---------- the highlight drawn over the element under the pointer ----------

  const box = document.createElement("div");
  box.setAttribute("data-bwa-ui", "");
  box.style.cssText =
    "position:fixed;z-index:2147483647;pointer-events:none;display:none;box-sizing:border-box;border-radius:4px;";
  const tag = document.createElement("div");
  tag.style.cssText =
    "position:absolute;left:-2px;bottom:100%;margin-bottom:4px;white-space:nowrap;padding:2px 7px;border-radius:6px;" +
    "color:#fff;font:600 11px/1.5 system-ui,sans-serif;";
  box.appendChild(tag);

  function paint() {
    box.style.border = `2px solid ${accent}`;
    box.style.background = `color-mix(in srgb, ${accent} 9%, transparent)`;
    tag.style.background = accent;
  }
  paint();
  const cursor = document.createElement("style");
  cursor.setAttribute("data-bwa-ui", "");
  cursor.textContent = "html[data-bwa-revise] *{cursor:pointer!important}html[data-bwa-revise] [contenteditable]{cursor:text!important}";

  const mount = () => {
    if (!box.isConnected) document.body.appendChild(box);
    if (!cursor.isConnected) document.head.appendChild(cursor);
  };

  function show(el) {
    mount();
    const r = el.getBoundingClientRect();
    box.style.display = "block";
    box.style.left = `${r.left}px`;
    box.style.top = `${r.top}px`;
    box.style.width = `${r.width}px`;
    box.style.height = `${r.height}px`;
    // The label goes inside the box when the element touches the top of the window.
    tag.style.bottom = r.top < 24 ? "auto" : "100%";
    tag.style.top = r.top < 24 ? "2px" : "auto";
    const name = el.tagName.toLowerCase();
    tag.textContent = el.hasAttribute("data-bwa-e") ? `${name} · klik dua kali untuk mengedit teks` : name;
  }

  const hide = () => {
    box.style.display = "none";
  };

  /** The element an event is about, never the picker's own highlight. */
  function elementOf(event) {
    const el = event.target;
    if (!(el instanceof Element) || el.closest("[data-bwa-ui]")) return null;
    return el === document.documentElement ? null : el;
  }

  // ---------- what BWA receives about an element ----------

  function selectorOf(el) {
    const parts = [];
    for (let node = el; node && node !== document.documentElement && parts.length < 6; node = node.parentElement) {
      if (node.id) {
        parts.unshift(`#${CSS.escape(node.id)}`);
        break;
      }
      let part = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (parent) {
        const same = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      parts.unshift(part);
    }
    return parts.join(" > ");
  }

  /** The element's HTML as the AI wrote it: BWA's own data-bwa-* markers are removed, long markup is cut. */
  function snippet(el) {
    const copy = el.cloneNode(true);
    for (const node of [copy, ...copy.querySelectorAll("*")]) {
      for (const attr of Array.from(node.attributes)) {
        if (attr.name.startsWith("data-bwa-") || (attr.name === "contenteditable" && node === copy)) node.removeAttribute(attr.name);
      }
    }
    const html = copy.outerHTML;
    return html.length > 1200 ? `${html.slice(0, 1200)}…` : html;
  }

  function describe(el) {
    const index = el.getAttribute("data-bwa-i");
    const r = el.getBoundingClientRect();
    return {
      // null: the page's JavaScript made this element, so it is not in the file as written
      index: index === null ? null : Number(index),
      editable: el.hasAttribute("data-bwa-e"),
      selector: selectorOf(el),
      tag: el.tagName.toLowerCase(),
      html: snippet(el),
      text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300),
      rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
    };
  }

  // ---------- editing a text in place ----------

  function startEdit(el) {
    hide();
    editing = { el, before: el.textContent || "" };
    el.contentEditable = "plaintext-only";
    // Browsers without plain-text editing fall back to normal editing; only textContent is sent either way.
    if (el.contentEditable !== "plaintext-only") el.contentEditable = "true";
    el.style.outline = `2px solid ${accent}`;
    el.style.outlineOffset = "2px";
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    el.addEventListener("keydown", onEditKey);
    el.addEventListener("blur", onEditBlur);
  }

  const onEditBlur = () => finishEdit(false);

  function onEditKey(event) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      finishEdit(false);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishEdit(true);
    }
  }

  function finishEdit(cancelled) {
    if (!editing) return;
    const { el, before } = editing;
    editing = null;
    el.removeEventListener("keydown", onEditKey);
    el.removeEventListener("blur", onEditBlur);
    el.removeAttribute("contenteditable");
    el.style.outline = "";
    el.style.outlineOffset = "";
    const text = el.textContent || "";
    if (cancelled) el.textContent = before;
    else if (text !== before) post("bwa:edit-text", { index: Number(el.getAttribute("data-bwa-i")), before, text });
    // A reload that arrived while typing waited until now, so the typing was not lost.
    if (reloadWaiting) reload();
  }

  // ---------- pointer events, caught before the site's own handlers ----------

  document.addEventListener(
    "mouseover",
    (event) => {
      if (mode !== "revise" || editing) return;
      const el = elementOf(event);
      if (el) show(el);
    },
    true,
  );
  // On <html>, mouseleave fires only when the pointer leaves the page, not each time it leaves an element.
  document.documentElement.addEventListener("mouseleave", hide);
  window.addEventListener("scroll", hide, true);

  document.addEventListener(
    "click",
    (event) => {
      if (mode !== "revise") return;
      // Clicks inside the text being edited move the cursor; they do not pick anything.
      if (editing && editing.el.contains(event.target)) return;
      // Links, buttons and forms do nothing in Revisi mode, so picking never leaves the page.
      event.preventDefault();
      event.stopPropagation();
      const el = elementOf(event);
      if (!el) return;
      const now = Date.now();
      if (el !== lastPick.el || now - lastPick.at > 500) post("bwa:select", describe(el));
      lastPick = { el, at: now };
    },
    true,
  );

  document.addEventListener(
    "dblclick",
    (event) => {
      if (mode !== "revise" || editing) return;
      event.preventDefault();
      event.stopPropagation();
      const el = elementOf(event);
      if (!el) return;
      if (el.hasAttribute("data-bwa-e")) return startEdit(el);
      const index = el.getAttribute("data-bwa-i");
      post("bwa:edit-refused", {
        index: index === null ? null : Number(index),
        reason: index === null ? "made-by-script" : "has-children",
      });
    },
    true,
  );

  // ---------- messages from BWA ----------

  window.addEventListener("message", (event) => {
    if (!embedded || event.source !== window.parent) return;
    const message = event.data;
    if (!message || typeof message !== "object") return;
    if (message.type === "bwa:reload") return reload();
    if (message.type !== "bwa:mode") return;
    mode = message.mode === "revise" ? "revise" : "view";
    // Only a plain hex colour, so a message cannot slip other CSS into the style attribute.
    if (typeof message.accent === "string" && /^#[0-9a-f]{6}$/i.test(message.accent)) {
      accent = message.accent;
      paint();
    }
    if (mode === "revise") {
      mount();
      document.documentElement.setAttribute("data-bwa-revise", "");
    } else {
      document.documentElement.removeAttribute("data-bwa-revise");
      hide();
      finishEdit(true);
    }
  });

  // ---------- reloading when a file of the site changes ----------

  const scrollKey = `bwa:scroll:${file}`;

  function reload() {
    if (editing) {
      reloadWaiting = true;
      return;
    }
    // Keep the place on the page, so every change by the AI does not jump back to the top.
    try {
      sessionStorage.setItem(scrollKey, String(window.scrollY));
    } catch {
      /* storage off: the page starts at the top */
    }
    location.reload();
  }

  try {
    const saved = sessionStorage.getItem(scrollKey);
    if (saved !== null) {
      sessionStorage.removeItem(scrollKey);
      window.addEventListener("load", () => window.scrollTo(0, Number(saved)), { once: true });
    }
  } catch {
    /* storage off */
  }

  if (typeof EventSource === "function") {
    const events = new EventSource("/__bwa/events");
    events.addEventListener("reload", reload);
    // The folder is gone or BWA closed: stop asking, the page stays as it is.
    events.addEventListener("gone", () => events.close());
  }

  post("bwa:ready", {});
})();
