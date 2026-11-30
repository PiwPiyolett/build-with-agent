// BWA desktop shell.
// Runs the BWA server inside the app, shows the UI in its own window, and keeps running in the tray so
// coding agents (Claude Code, Codex, …) can keep answering brain jobs and taking and ticking off tasks.
// Only the AI brain runs outside: a standby MCP agent session, or 9router when opted in.

import { app, BrowserWindow, dialog, Menu, nativeImage, shell, Tray } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { appMenuTemplate, closeDialogText } from "./platform";

/** Folder of the source project this build was made from (for the one-time import of existing data). */
declare const __BWA_SOURCE_DIR__: string;

const PORT = Number(process.env.BWA_PORT || 3900);
/** Start straight into the tray (e.g. for autostart): `BWA.exe --hidden`. */
const startHidden = process.argv.includes("--hidden") || process.env.BWA_START_HIDDEN === "1";
const HOST = "127.0.0.1";
const ROUTER_DASHBOARD = "http://localhost:20128/dashboard";

if (process.env.BWA_USER_DATA) app.setPath("userData", process.env.BWA_USER_DATA);
app.setAppUserModelId("id.bwa.app");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const here = import.meta.dirname; // dist-electron
const appRoot = app.getAppPath(); // project folder in dev, resources/app.asar when installed
const unpackedRoot = app.isPackaged ? appRoot.replace(/app\.asar$/, "app.asar.unpacked") : appRoot;
const iconPath = path.join(appRoot, "build", "icon.png");
const trayIconPath = path.join(appRoot, "build", "tray.png");
const userData = app.getPath("userData");
const dataDir = path.join(userData, "data");
const prefsFile = path.join(userData, "desktop.json");

let win: BrowserWindow | null = null;

interface CaptureOptions {
  scale?: number;
  maxWidth?: number | null;
  layout?: boolean;
  pdf?: boolean;
}
interface Captured {
  png: Uint8Array;
  width: number;
  height: number;
  boxes: Record<string, { width: number; height: number }>;
  layout?: { boxes: Record<string, { x: number; y: number; width: number; height: number }>; lines: Record<string, { text: string; x: number; y: number }[]> };
  pdf?: Uint8Array;
}
/** The AI's picture stays small: wide screens are scaled down to this width. */
const SHOT_WIDTH = 1600;

/**
 * Runs in the hidden page: every layer's box from the screen's top left, and each text layer's lines as drawn (the
 * letters grouped by the line they fall on, with the baseline from the font's own ascent), for SVG export.
 */
const MEASURE_LAYOUT = `(() => {
  const root = document.querySelector("[data-node]");
  const origin = root.getBoundingClientRect();
  const boxes = {};
  const lines = {};
  const ctx = document.createElement("canvas").getContext("2d");
  for (const el of document.querySelectorAll("[data-node]")) {
    if (getComputedStyle(el).display === "none") continue;
    const r = el.getBoundingClientRect();
    boxes[el.dataset.node] = { x: r.left - origin.left, y: r.top - origin.top, width: r.width, height: r.height };
    const text = el.firstChild;
    if (el.children.length || !text || text.nodeType !== 3) continue;
    ctx.font = getComputedStyle(el).font;
    const ascent = ctx.measureText(text.data).fontBoundingBoxAscent;
    const range = document.createRange();
    const out = [];
    let line = null;
    for (let i = 0; i < text.data.length; i++) {
      const ch = text.data[i];
      if (ch === "\\n") { line = null; continue; }
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const rc = range.getClientRects()[0];
      if (!rc) continue;
      if (!line || Math.abs(rc.top - line.top) > rc.height / 2) {
        line = { top: rc.top, x: rc.left - origin.left, text: "" };
        out.push(line);
      }
      line.text += ch;
    }
    lines[el.dataset.node] = out
      .map((l) => ({ text: l.text.replace(/\\s+$/, ""), x: Math.round(l.x * 100) / 100, y: Math.round((l.top - origin.top + ascent) * 100) / 100 }))
      .filter((l) => l.text);
  }
  return { boxes, lines };
})()`;

/**
 * One design screen, as HTML made from the design (shared/design/html.ts), drawn in a hidden off-screen window and
 * photographed; every layer's laid-out size comes back too, for Audit desain. Pictures load from BWA's own server.
 * Export asks for more: a sharper picture (scale 2, through the page zoom), the full layout for SVG, or a PDF page.
 */
/**
 * The whole page as a picture, `scale` pixels per CSS pixel, through Chromium's own screenshot: unlike photographing
 * the window, it is not cut at the height of the computer's screen (Windows keeps windows within it).
 */
async function photograph(shot: BrowserWindow, size: { width: number; height: number }, scale: number): Promise<Electron.NativeImage> {
  const dbg = shot.webContents.debugger;
  try {
    dbg.attach("1.3");
    const { data } = (await dbg.sendCommand("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: size.width, height: size.height, scale },
    })) as { data: string };
    const image = nativeImage.createFromBuffer(Buffer.from(data, "base64"));
    if (!image.isEmpty()) return image;
  } catch (err) {
    console.warn("[bwa] tangkapan lewat DevTools gagal, memotret jendelanya:", err);
  } finally {
    if (dbg.isAttached()) dbg.detach();
  }
  let image = await shot.webContents.capturePage({ x: 0, y: 0, width: size.width, height: size.height });
  if (image.isEmpty()) {
    // An off-screen window may have nothing to hand over yet: take its next painted frame instead.
    const painted = new Promise<Electron.NativeImage>((resolve) => shot.webContents.once("paint", (_event, _dirty, frame) => resolve(frame)));
    shot.webContents.invalidate();
    image = await painted;
  }
  return scale === 1 ? image : image.resize({ width: Math.round(image.getSize().width * scale), quality: "best" });
}

async function captureScreen(html: string, size: { width: number; height: number }, opts: CaptureOptions = {}): Promise<Captured> {
  const scale = opts.scale === 2 ? 2 : 1;
  const shot = new BrowserWindow({
    show: false,
    width: size.width,
    height: size.height,
    useContentSize: true,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await shot.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`, { baseURLForDataURL: `http://${HOST}:${PORT}/` });
    // Fonts and two frames, so the layout has settled before it is measured and photographed.
    await shot.webContents.executeJavaScript("document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))");
    const boxes = (await shot.webContents.executeJavaScript(
      "Object.fromEntries([...document.querySelectorAll('[data-node]')].map((el) => { const r = el.getBoundingClientRect(); return [el.dataset.node, { width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 }]; }))",
    )) as Captured["boxes"];
    const layout = opts.layout ? ((await shot.webContents.executeJavaScript(MEASURE_LAYOUT)) as Captured["layout"]) : undefined;
    let image = await photograph(shot, size, scale);
    const maxWidth = opts.maxWidth === undefined ? SHOT_WIDTH : opts.maxWidth;
    if (maxWidth && image.getSize().width > maxWidth) image = image.resize({ width: maxWidth, quality: "good" });
    let pdf: Uint8Array | undefined;
    if (opts.pdf) {
      // One page exactly the screen's size: CSS sets the page, and the page is cut at the screen's bottom edge.
      await shot.webContents.executeJavaScript(
        `(() => { const s = document.createElement("style"); s.textContent = "@page { size: ${size.width}px ${size.height}px; margin: 0 } html, body { width: ${size.width}px; height: ${size.height}px; overflow: hidden }"; document.head.appendChild(s); })()`,
      );
      pdf = new Uint8Array(await shot.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } }));
    }
    const { width, height } = image.getSize();
    return { png: image.toPNG(), width, height, boxes, ...(layout ? { layout } : {}), ...(pdf ? { pdf } : {}) };
  } finally {
    shot.destroy();
  }
}
let tray: Tray | null = null;
let appUrl = `http://${HOST}:${PORT}/`;
let quitting = false;
let stopServer: (() => Promise<void>) | null = null;

// ---------- preferences ----------

interface Prefs {
  closeAction?: "tray" | "quit";
  trayHintShown?: boolean;
}

function readPrefs(): Prefs {
  try {
    return JSON.parse(fs.readFileSync(prefsFile, "utf8")) as Prefs;
  } catch {
    return {};
  }
}

function writePrefs(patch: Prefs) {
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(prefsFile, JSON.stringify({ ...readPrefs(), ...patch }, null, 2));
}

// ---------- first run: bring over projects and the 9router settings from the web version ----------

function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    if (line.trimStart().startsWith("#")) continue;
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function importFromSourceFolder() {
  const source = typeof __BWA_SOURCE_DIR__ === "string" ? __BWA_SOURCE_DIR__ : "";
  if (!source || !fs.existsSync(source) || path.resolve(source) === path.resolve(userData)) return;

  const projectsDir = path.join(dataDir, "projects");
  const from = path.join(source, "data", "projects");
  const empty = !fs.existsSync(projectsDir) || fs.readdirSync(projectsDir).length === 0;
  if (empty && fs.existsSync(from)) {
    fs.mkdirSync(projectsDir, { recursive: true });
    for (const file of fs.readdirSync(from)) {
      if (file.endsWith(".json")) fs.copyFileSync(path.join(from, file), path.join(projectsDir, file));
    }
  }

  const settingsFile = path.join(dataDir, "settings.json");
  if (fs.existsSync(settingsFile)) return;
  fs.mkdirSync(dataDir, { recursive: true });
  const savedSettings = path.join(source, "data", "settings.json");
  const envFile = path.join(source, ".env");
  if (fs.existsSync(savedSettings)) {
    fs.copyFileSync(savedSettings, settingsFile);
  } else if (fs.existsSync(envFile)) {
    const env = parseEnv(fs.readFileSync(envFile, "utf8"));
    const settings: Record<string, unknown> = {
      agentModels: {
        idea: env.AGENT_IDEA_MODEL ?? "",
        topology: env.AGENT_TOPOLOGY_MODEL ?? "",
        tasks: env.AGENT_TASKS_MODEL ?? "",
      },
    };
    if (env.NINEROUTER_BASE_URL) settings.baseUrl = env.NINEROUTER_BASE_URL;
    if (env.NINEROUTER_API_KEY) settings.apiKey = env.NINEROUTER_API_KEY;
    if (env.NINEROUTER_MODEL) settings.model = env.NINEROUTER_MODEL;
    if (env.BWA_PROVIDER) settings.provider = env.BWA_PROVIDER;
    if (env.BWA_HANDOVER) settings.handover = env.BWA_HANDOVER;
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  }
}

/** Same opt-in as routerEnabled() in server/settings.ts: 9router menu items only for those who use it. */
function routerEnabled(): boolean {
  if (process.env.BWA_ENABLE_9ROUTER === "1") return true;
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "settings.json"), "utf8")).enable9router === true;
  } catch {
    return false;
  }
}

const routerMenu = (): Electron.MenuItemConstructorOptions[] =>
  routerEnabled() ? [{ label: "Buka dashboard 9router", click: () => void shell.openExternal(ROUTER_DASHBOARD) }] : [];

// ---------- backend ----------

async function startBackend(): Promise<boolean> {
  process.env.BWA_DATA_DIR = dataDir;
  process.env.BWA_DESKTOP = "1";
  process.env.BWA_BRIDGE_DIR = path.join(unpackedRoot, "dist-electron", "bridge");
  process.env.BWA_BRIDGE_COMMAND = process.execPath;
  process.env.BWA_DIST_DIR = path.join(appRoot, "dist");
  // Website folders go in Documents\BWA. Windows often moves Documents into OneDrive, which only Electron knows.
  // A test run of the desktop app (with BWA_USER_DATA and BWA_PORT) sets its own folder, so it never writes there.
  process.env.BWA_DOCUMENTS_DIR = process.env.BWA_DOCUMENTS_DIR || app.getPath("documents");
  process.env.PORT = String(PORT);
  process.env.HOST = HOST;

  try {
    importFromSourceFolder();
  } catch (err) {
    console.warn("[bwa] impor data lama gagal:", err);
  }

  const server = (await import(pathToFileURL(path.join(here, "server.mjs")).href)) as {
    startServer: (opts: {
      port: number;
      host: string;
      openPath: (folder: string) => Promise<unknown>;
      pickFolder: () => Promise<string | null>;
      capture: (html: string, size: { width: number; height: number }, opts?: CaptureOptions) => Promise<Captured>;
    }) => Promise<{ url: string; close: () => Promise<void> }>;
  };
  try {
    const running = await server.startServer({
      port: PORT,
      host: HOST,
      // Buka folder on the Website screen: Electron's own way of showing a folder in Explorer or Finder.
      openPath: (folder) => shell.openPath(folder),
      // Settings > Lanjutan > Pilih folder: the system's folder dialog, on top of BWA's window.
      pickFolder: async () => {
        const options: Electron.OpenDialogOptions = { title: "Pilih lokasi folder website", properties: ["openDirectory", "createDirectory"] };
        const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
        return result.canceled ? null : (result.filePaths[0] ?? null);
      },
      // design_screenshot: a design screen photographed in a hidden window, so the AI can see what it made.
      capture: (html, size, opts) => captureScreen(html, size, opts),
    });
    stopServer = running.close;
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
    return usePortOwner();
  }
}

/** Port taken: reuse it if it is another BWA (e.g. `npm run dev`), otherwise explain and stop. */
async function usePortOwner(): Promise<boolean> {
  const other = await fetch(`http://${HOST}:${PORT}/api/health`, { signal: AbortSignal.timeout(2000) })
    .then((r) => r.json() as Promise<{ name?: string; desktop?: boolean }>)
    .catch(() => null);
  if (other?.name === "bwa") {
    const { response } = await dialog.showMessageBox({
      type: "question",
      title: "Build With Agent",
      message: `BWA lain sudah berjalan di port ${PORT}.`,
      detail: other.desktop
        ? "Aplikasi BWA sudah terbuka."
        : "Kemungkinan versi web dari `npm run dev`. Jendela ini akan memakai server dan data milik versi web tersebut.",
      buttons: ["Pakai yang sedang berjalan", "Keluar"],
      defaultId: 0,
      cancelId: 1,
    });
    return response === 0;
  }
  await dialog.showMessageBox({
    type: "error",
    title: "Build With Agent",
    message: `Port ${PORT} sedang dipakai aplikasi lain.`,
    detail: "Tutup aplikasi yang memakai port itu, lalu buka BWA lagi.",
  });
  return false;
}

// ---------- window, tray, menu ----------

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quitApp() {
  quitting = true;
  app.quit();
}

async function onCloseRequested() {
  const prefs = readPrefs();
  let action = prefs.closeAction;
  if (!action) {
    const res = await dialog.showMessageBox(win!, {
      type: "question",
      title: "Tutup BWA?",
      ...closeDialogText(process.platform),
      defaultId: 0,
      cancelId: 2,
      checkboxLabel: "Ingat pilihan ini",
    });
    if (res.response === 2) return;
    action = res.response === 0 ? "tray" : "quit";
    if (res.checkboxChecked) writePrefs({ closeAction: action });
  }
  if (action === "quit") return quitApp();
  win?.hide();
  if (!readPrefs().trayHintShown) {
    tray?.displayBalloon({
      title: "BWA masih berjalan",
      content: "Klik ikon BWA di tray untuk membuka lagi. Klik kanan untuk keluar.",
      iconType: "info",
    });
    writePrefs({ trayHintShown: true });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 900,
    minHeight: 600,
    title: "Build With Agent",
    icon: iconPath,
    backgroundColor: "#eef1ef",
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once("ready-to-show", () => {
    if (!startHidden) win?.show();
  });
  win.webContents.on("did-finish-load", () => console.log(`[bwa] UI dimuat: ${win?.webContents.getURL()}`));
  win.webContents.on("did-fail-load", (_event, code, description, url) =>
    console.error(`[bwa] UI gagal dimuat (${code} ${description}): ${url}`),
  );
  win.webContents.on("console-message", (details) => {
    if (details.level === "error") console.error(`[renderer] ${details.message}`);
  });
  // Links to other sites (9router dashboard, docs) open in the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(appUrl)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
  win.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    void onCloseRequested();
  });
  win.on("closed", () => {
    win = null;
  });
  void win.loadURL(appUrl);
}

function createTray() {
  const image = nativeImage.createFromPath(trayIconPath);
  tray = new Tray(image.isEmpty() ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }) : image);
  tray.setToolTip("Build With Agent");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Buka BWA", click: showWindow },
      ...routerMenu(),
      { label: "Buka folder data", click: () => void shell.openPath(dataDir) },
      { type: "separator" },
      { label: "Keluar", click: quitApp },
    ]),
  );
  tray.on("click", showWindow);
}

function createMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      appMenuTemplate(process.platform, {
        routerItems: routerMenu(),
        openDataFolder: () => void shell.openPath(dataDir),
        quit: quitApp,
      }),
    ),
  );
}

// ---------- lifecycle ----------

app.on("second-instance", showWindow);
// macOS: clicking the Dock icon or opening the app again. It can also fire during launch, before the
// server is up; the tray is created once it is, and an app started with --hidden must stay hidden.
app.on("activate", () => {
  if (tray) showWindow();
});
app.on("before-quit", () => {
  quitting = true;
});
app.on("will-quit", () => {
  void stopServer?.();
});
// Closing the window only hides it (tray); quitting is always explicit.
app.on("window-all-closed", () => {});

app
  .whenReady()
  .then(async () => {
    const ok = await startBackend();
    if (!ok) return quitApp();
    appUrl = `http://${HOST}:${PORT}/`;
    createMenu();
    createTray();
    createWindow();
  })
  .catch((err: unknown) => {
    dialog.showErrorBox("BWA gagal dibuka", err instanceof Error ? (err.stack ?? err.message) : String(err));
    quitApp();
  });
