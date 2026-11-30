// The screenshot tour of BWA's general edition: docs/tur/*.jpg and docs/home-umum.jpg, used by docs/TUR.md,
// docs/TOUR.md and both READMEs. Run it again whenever the screens change:
//   node scripts/tour-screenshots.mjs
// It builds the general edition into a temporary folder, starts its own BWA server (port 3929, throwaway data, its
// own Claude Code and Codex settings folders), answers every AI job with the made-up content in scripts/tour/sample.mjs,
// and photographs the pages in a headless Edge or Chrome at 1344 × 841. Your real BWA, projects and settings are
// never touched. Set BWA_TOUR_BROWSER to a Chrome or Edge executable if neither is found.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as S from "./tour/sample.mjs";

const root = path.resolve(import.meta.dirname, "..");
const PORT = Number(process.env.TOUR_PORT || 3929);
const BASE = `http://127.0.0.1:${PORT}`;
const WIDTH = 1344;
const HEIGHT = 841;
const outDir = path.join(root, "docs", "tur");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-tour-"));
const dir = (name) => {
  const p = path.join(scratch, name);
  fs.mkdirSync(p, { recursive: true });
  return p;
};
const cleanups = [];

function step(label) {
  console.log(`\n> ${label}`);
}

// ---------- build the general edition and start a private server ----------

step("membangun UI edisi umum");
const dist = path.join(scratch, "dist");
const built = spawnSync(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"], {
  cwd: root,
  env: { ...process.env, BWA_EDITION: "umum" },
  stdio: "ignore",
});
if (built.status !== 0) throw new Error("vite build gagal");

step(`menyalakan server BWA sementara di port ${PORT}`);
const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  cwd: root,
  stdio: "ignore",
  env: {
    ...process.env,
    PORT: String(PORT),
    BWA_PROVIDER: "mcp",
    // As in the installed app: 9router stays hidden even when a developer's .env enables it.
    BWA_ENABLE_9ROUTER: "0",
    BWA_DIST_DIR: dist,
    BWA_DATA_DIR: dir("data"),
    BWA_DOCUMENTS_DIR: dir("Documents"),
    CLAUDE_CONFIG_DIR: dir("claude"),
    CODEX_HOME: dir("codex"),
  },
});
cleanups.push(() => server.kill());
for (let i = 0; i < 120; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {}
  await sleep(500);
}

async function api(method, p, body) {
  const res = await fetch(`${BASE}/api${p}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${json.error ?? ""}`);
  return json;
}

/** An agent route answers in NDJSON; this waits for its last event and returns the result. */
async function runAgent(p, body = {}) {
  const res = await fetch(`${BASE}/api${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const lines = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const last = lines.at(-1);
  if (last?.type !== "done") throw new Error(`${p}: ${last?.message ?? res.status}`);
  return last.result;
}

// ---------- the stand-in assistant: answers each brain job with the sample content ----------

let standby = false;
let screenIds = {};
async function answer(job) {
  const md = job.markdown ?? "";
  const kind = /BWA agent: ([\w.]+)/.exec(md)?.[1];
  const projectId = /project_id[ "]+(p_[0-9a-f]+)/.exec(md)?.[1];
  if (kind === "tasks.generate") {
    const tasks = S.PLAN.tasks.map(({ screen, ...task }) => ({ ...task, screens: screen && screenIds[screen] ? [screenIds[screen]] : [] }));
    return JSON.stringify({ phases: S.PLAN.phases, tasks });
  }
  if (kind === "prd.strategy") return JSON.stringify(S.PRD_STRATEGY);
  if (kind === "prd.delivery") return JSON.stringify(S.PRD_DELIVERY);
  if (kind === "import.assess") return JSON.stringify(S.ASSESSMENT);
  if (kind === "website") {
    for (const [file, content] of Object.entries(S.SITE_FILES)) {
      await api("PUT", `/agent/projects/${projectId}/website/files`, { agent: "claude-code", path: file, content });
    }
    return "Website satu halaman sudah jadi: jam buka, koleksi baru, cara meminjam, dan kontak, dengan gaya rak buku berwarna.";
  }
  throw new Error(`pekerjaan tidak dikenal: ${kind}`);
}
async function assistant() {
  while (standby) {
    let job = null;
    try {
      job = (await api("POST", "/agent/brain/wait", { agent: "claude-code", waitSec: 5 })).job;
    } catch {
      await sleep(500);
      continue;
    }
    // A handover after Agent 3 ends brain mode for a real session; the stand-in simply keeps waiting.
    if (!job || job.kind === "handover") continue;
    try {
      await api("POST", `/agent/brain/jobs/${job.id}/result`, { agent: "claude-code", output: await answer(job) });
    } catch (err) {
      await api("POST", `/agent/brain/jobs/${job.id}/fail`, { agent: "claude-code", reason: err.message }).catch(() => {});
    }
  }
}
async function startAssistant() {
  standby = true;
  void assistant();
  for (let i = 0; i < 40 && !(await api("GET", "/llm/status")).reachable; i++) await sleep(250);
}
cleanups.push(() => (standby = false));

// ---------- a headless browser over the DevTools protocol ----------

function findBrowser() {
  const candidates = [
    process.env.BWA_TOUR_BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/microsoft-edge",
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("Edge atau Chrome tidak ditemukan. Isi BWA_TOUR_BROWSER dengan jalurnya.");
  return found;
}
step("membuka browser tanpa jendela");
const DEBUG_PORT = PORT + 1000;
const browser = spawn(findBrowser(), ["--headless=new", `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${dir("browser")}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
cleanups.push(() => browser.kill());
let target;
for (let i = 0; i < 60 && !target; i++) {
  try {
    target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === "page");
  } catch {}
  if (!target) await sleep(500);
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
let seq = 0;
const waiting = new Map();
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) waiting.get(m.id)?.(m.result ?? m.error);
};
const send = (method, params = {}, sessionId) =>
  new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) }))));
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });

async function waitFor(expression, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(expression)) return;
    await sleep(200);
  }
  throw new Error(`tidak muncul: ${label}`);
}
const hasText = (text) => `document.body.innerText.includes(${JSON.stringify(text)})`;
async function open(hash, expectText) {
  await send("Page.navigate", { url: `${BASE}/${hash}` });
  await waitFor(hasText(expectText), expectText);
  await sleep(1200);
}
/** Clicks the visible element (a button or link by default) whose text or aria-label includes `text`. */
async function click(text, selector = "button, a, [role=button]") {
  const ok = await evaluate(`(() => {
    const t = ${JSON.stringify(text)};
    const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.offsetParent !== null && ((e.innerText || "").includes(t) || (e.getAttribute("aria-label") || "").includes(t)));
    if (!el) return false;
    el.click();
    return true;
  })()`);
  if (!ok) throw new Error(`tombol tidak ditemukan: ${text}`);
  await sleep(900);
}
async function escape() {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(700);
}
fs.mkdirSync(outDir, { recursive: true });
/** The throwaway folders sit in this computer's temp folder; pictures show a plain example path instead. */
const docsDir = path.join(scratch, "Documents");
const EXAMPLE_DOCS = "C:\\Users\\guru\\Documents";
async function shoot(file, into = outDir) {
  await evaluate(`(() => {
    const from = ${JSON.stringify(docsDir)};
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue.includes(from)) n.nodeValue = n.nodeValue.split(from).join(${JSON.stringify(EXAMPLE_DOCS)});
    document.activeElement?.blur();
    return true;
  })()`);
  await sleep(400);
  const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 86 });
  fs.writeFileSync(path.join(into, file), Buffer.from(data, "base64"));
  console.log(`  ${path.relative(root, path.join(into, file))}`);
}

try {
  // ---------- first visit: the guide opens by itself while no assistant is connected ----------
  step("Halaman Utama dan panduan");
  await open("#/", "Hubungkan asisten AI");
  await waitFor(`!!document.querySelector("[role=dialog]")`, "panduan");
  await sleep(800);
  await shoot("02-panduan.jpg");
  await click("Tutup, lanjutkan nanti");
  // Register BWA in this run's own Claude Code settings folder, so Pengaturan shows Claude as connected. Best effort:
  // a computer without Claude Code still gets every other picture.
  await api("POST", "/connect/claude").catch(() => console.log("  (Claude Code tidak ditemukan: kartu Claude di Pengaturan tampil belum terhubung)"));
  await startAssistant();
  await open("#/", "Asisten AI siap");
  await shoot("home-umum.jpg", path.join(root, "docs"));

  // ---------- Pinjam Buku: idea, brief, feature map ----------
  step("proyek Pinjam Buku");
  const p1 = (await api("POST", "/projects", { prompt: S.IDEA_PROMPT })).id;
  await api("PATCH", `/projects/${p1}`, { idea: S.EXPLORATION });
  await api("PATCH", `/projects/${p1}`, { selections: S.SELECTIONS });
  await open(`#/p/${p1}/idea`, S.EXPLORATION.directions[0].title);
  await shoot("03-ide.jpg");

  await api("PATCH", `/projects/${p1}`, { brief: S.BRIEF, stage: "topology" });
  await api("PUT", `/projects/${p1}/topology`, { name: S.BRIEF.name, nodes: S.TOPOLOGY.nodes, links: S.TOPOLOGY.links });
  await open(`#/p/${p1}/topology`, "Lanjut: pilih jalur");
  await sleep(1500);
  await shoot("04-peta-fitur.jpg");
  await click("Edit brief");
  await shoot("05-brief.jpg");
  await escape();
  await click("Lanjut: pilih jalur");
  await shoot("06-jalur.jpg");
  await escape();

  // ---------- its BWADesain design, PRD and tasks ----------
  step("desain, PRD, dan task");
  await api("POST", `/projects/${p1}/design`, { kind: "app" });
  await api("POST", `/projects/${p1}/design/commands`, { commands: S.DESIGN_VARIABLES });
  const write = (tree) => api("POST", `/agent/projects/${p1}/design/write-screen`, { agent: "claude-code", tree });
  await write(S.DESIGN_BUTTON);
  for (const tree of S.DESIGN_SCREENS) await write(tree);
  const doc = (await api("GET", `/projects/${p1}/design`)).doc;
  const screens = Object.values(doc.nodes).filter((n) => n.type === "screen");
  screenIds = Object.fromEntries(screens.map((n) => [n.name, n.id]));
  await api("POST", `/projects/${p1}/design/commands`, { commands: [{ name: "node.update", params: { id: doc.pages[0], props: { name: "Layar", flowStart: screenIds.Katalog } } }] });

  await runAgent(`/projects/${p1}/agents/prd/generate`);
  await runAgent(`/projects/${p1}/agents/tasks/generate`);
  for (const [id, agent, summary, files] of S.PROGRESS.done) {
    await api("POST", `/agent/projects/${p1}/tasks/${id}/claim`, { agent, force: true });
    await api("POST", `/agent/projects/${p1}/tasks/${id}/complete`, { agent, summary, files });
  }
  for (const [id, agent] of S.PROGRESS.working) await api("POST", `/agent/projects/${p1}/tasks/${id}/claim`, { agent, force: true });
  for (const [id, agent, reason] of S.PROGRESS.blocked) {
    await api("POST", `/agent/projects/${p1}/tasks/${id}/claim`, { agent, force: true });
    await api("POST", `/agent/projects/${p1}/tasks/${id}/block`, { agent, reason });
  }
  await startAssistant();

  await open(`#/p/${p1}/tasks`, "Hubungkan agent coding");
  await shoot("07-task.jpg");
  await click("Meja sirkulasi dengan pemindai barcode");
  await shoot("08-laci-task.jpg");
  await escape();

  await open(`#/p/${p1}/prd`, "Product Requirements Document");
  await shoot("09-prd.jpg");

  await open(`#/p/${p1}/design`, "Katalog");
  await sleep(1500);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "!", code: "Digit1", shiftKey: true, modifiers: 8 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "!", code: "Digit1", shiftKey: true, modifiers: 8 });
  await sleep(600);
  await evaluate(`(() => { [...document.querySelectorAll("*")].find((e) => e.children.length === 0 && e.innerText === "Tombol pinjam")?.click(); return true; })()`);
  await sleep(800);
  await shoot("12-desain.jpg");
  // With nothing selected, Putar starts from the page's start screen (Katalog).
  await escape();
  await click("Putar prototipe");
  await sleep(1500);
  await shoot("13-putar.jpg");
  await escape();
  await click("Audit desain");
  await sleep(1200);
  await shoot("14-audit.jpg");

  // ---------- Perpustakaan Harapan: a website built in one job, then revised by clicking ----------
  step("proyek website");
  const p2 = (await api("POST", "/projects", { prompt: S.SITE_PROMPT })).id;
  await api("PATCH", `/projects/${p2}`, { brief: S.SITE_BRIEF });
  await api("POST", `/projects/${p2}/website`);
  await runAgent(`/projects/${p2}/agents/website/build`, { wishes: "Nuansa rak buku yang hangat, tidak terlalu ramai." });
  await open(`#/p/${p2}/website`, "Revisi");
  await sleep(3000);
  await shoot("10-website.jpg");
  await click("Revisi");
  await sleep(1000);
  // The preview lives on its own origin, so the browser runs it as a separate target: attach to it to find the
  // heading, then click there with the mouse on the page, as a person would.
  const { targetInfos } = await send("Target.getTargets");
  const preview = targetInfos.find((t) => t.type === "iframe" && /^http:\/\/p-[0-9a-f]+\.localhost/.test(t.url));
  if (!preview) throw new Error("pratinjau website tidak ditemukan");
  const { sessionId } = await send("Target.attachToTarget", { targetId: preview.targetId, flatten: true });
  {
    const inner = (
      await send(
        "Runtime.evaluate",
        { returnByValue: true, expression: `(() => { const r = document.querySelector("h1").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: innerWidth }; })()` },
        sessionId,
      )
    ).result.value;
    const outer = await evaluate(`(() => { const r = document.querySelector("iframe").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; })()`);
    const scale = outer.w / inner.w;
    const at = { x: outer.x + inner.x * scale, y: outer.y + inner.y * scale };
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    }
    await sleep(1200);
  }
  await evaluate(`(() => {
    const box = [...document.querySelectorAll("textarea")].find((t) => t.offsetParent !== null && !t.disabled);
    if (!box) return false;
    box.focus();
    return true;
  })()`);
  await send("Input.insertText", { text: "Judulnya dibuat lebih pendek, dan tambahkan jam buka hari Sabtu." });
  await sleep(600);
  await shoot("11-revisi.jpg");

  // ---------- Kantin Sekolah: a PRD that is imported and assessed ----------
  step("proyek impor");
  const p3 = (await api("POST", "/projects", { prompt: S.IMPORT_PROMPT })).id;
  await api("POST", `/projects/${p3}/references`, { name: "PRD Kantin Sekolah.md", data: Buffer.from(S.IMPORT_DOC).toString("base64") });
  await open(`#/p/${p3}/idea`, S.IMPORT_PROMPT);
  await waitFor(`!!document.querySelector("[role=dialog]") && ${hasText("Mulai dari Peta fitur")}`, "penilaian dokumen", 30000);
  await sleep(800);
  await shoot("15-impor.jpg");

  // ---------- the lists and settings ----------
  step("Riwayat dan Pengaturan");
  await open("#/riwayat", "Riwayat");
  await shoot("16-riwayat.jpg");
  await click("Pengaturan");
  await sleep(1200);
  await shoot("17-pengaturan.jpg");
  console.log("\nSelesai.");
} finally {
  ws.close();
  for (const done of cleanups.reverse()) done();
  await sleep(500);
  fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
process.exit(0);
