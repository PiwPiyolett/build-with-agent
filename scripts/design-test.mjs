// BWADesain: the design document, the one list of commands that hands, the Ctrl+K palette and the AI all use, undo
// and redo, document validation, the desain\ folder kept apart from the website's files, saving, versions and the
// .bwadesain file. Everything happens in throwaway folders.
//   node --import tsx scripts/design-test.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { createDocument, createHistory, runCommand, validateDocument } from "../shared/design/index.ts";
import { deleteFile, listFiles, readFile, writeFile } from "../server/website/files.ts";
import { exportZip } from "../server/website/export.ts";
import { restoreVersion, snapshot } from "../server/website/versions.ts";
import { packDesign, unpackDesign } from "../server/design/bundle.ts";
import { nodeStyle, variableStyle } from "../shared/design/css.ts";
import { motionPlan, textPieces } from "../shared/design/motion.ts";
import { writeScreen } from "../shared/design/tree.ts";
import { describeDesign, inspectNode, screenList } from "../shared/design/describe.ts";
import { designScreenMarkdown } from "../shared/design/forCode.ts";
import { designSite } from "../shared/design/site.ts";
import { screenSvg } from "../shared/design/svg.ts";
import { mergePdfs } from "../server/design/pdf.ts";
import { PDFDocument } from "pdf-lib";
import { normalizePlan, tasksPrompt } from "../server/agents/tasks.ts";
import { contextMarkdown, taskMarkdown } from "../server/context.ts";
import { auditDesign, contrastRatio } from "../shared/design/audit.ts";
import { screenHtml } from "../shared/design/html.ts";
import { DESIGN_TOOLS } from "../shared/designTools.ts";
import { chatViaBrain, failJob, waitForJob } from "../server/brainQueue.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { designReviewJob, designReviseJob, designScreensJob, designSystemJob, normalizeScreenList, screenListJob } from "../server/agents/design.ts";
import { fitTo, MAX_ZOOM, MIN_ZOOM, toCanvas, toScreen, visibleIds, zoomAt } from "../src/design/viewport.ts";
import { geometryCommand, moveRect, resizeRect, shownSize } from "../src/design/geometry.ts";
import { PALETTE, searchPalette } from "../src/design/palette.ts";
import { clickTarget, doubleClickTarget } from "../src/design/picking.ts";
import { playClick, playStart, playWait, prototypeLinks } from "../src/design/play.ts";
import { strToU8, zipSync } from "fflate";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-design-test-"));
process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failures++;
};
/** JSON with object keys sorted: the order of the nodes map means nothing (children arrays hold the real order). */
const canonical = (value) =>
  JSON.stringify(value, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const same = (a, b) => canonical(a) === canonical(b);
/** The error message a call fails with, or "" when it does not fail. */
const refusal = (fn) => {
  try {
    fn();
    return "";
  } catch (err) {
    return err?.message || String(err);
  }
};

// ---------- a new document, and the first command ----------

const doc = createDocument("Toko Kue");
check(doc.pages.length === 1 && doc.nodes[doc.pages[0]]?.type === "page" && doc.nodes[doc.pages[0]].name === "Halaman 1", "dokumen baru: satu halaman bernama Halaman 1");
check(refusal(() => validateDocument(doc)) === "", "dokumen baru lolos pemeriksaan");
const frozen = JSON.stringify(doc);

const page = doc.pages[0];
const created = runCommand(doc, { name: "node.create", params: { type: "screen", parent: page, props: { name: "Beranda", width: 390, height: 844 } } });
const screenId = created.command.params.id;
const screen = created.doc.nodes[screenId];
check(!!screenId && screen?.type === "screen" && screen.name === "Beranda" && screen.width === 390 && screen.parent === page, "node.create: layar baru dengan id, nama, dan ukurannya");
check(created.doc.nodes[page].children.at(-1) === screenId, "node.create: layar menjadi anak terakhir halaman");
check(JSON.stringify(doc) === frozen, "dokumen lama tidak berubah sedikit pun");
check(created.inverse.name === "node.delete" && created.inverse.params.id === screenId, "kebalikan node.create adalah node.delete untuk id yang sama");
check(same(runCommand(created.doc, created.inverse).doc, doc), "menjalankan kebalikannya mengembalikan dokumen persis seperti semula");
check(same(runCommand(doc, created.command).doc, created.doc), "perintah yang dilengkapi (dengan id) menghasilkan dokumen yang sama persis lagi");

/** Runs commands one after another and returns the last document and the results. */
const runAll = (start, commands) => {
  let current = start;
  const results = [];
  for (const command of commands) {
    const result = runCommand(current, command);
    results.push(result);
    current = result.doc;
  }
  return { doc: current, results };
};
const create = (type, parent, props = {}, id) => ({ name: "node.create", params: { type, parent, props, ...(id ? { id } : {}) } });

// ---------- deleting a node with everything inside it, and putting it back ----------

const built = runAll(created.doc, [
  create("frame", screenId, { name: "Kartu 1" }, "n_card1"),
  create("frame", screenId, { name: "Kartu 2" }, "n_card2"),
  create("text", "n_card2", { name: "Judul kartu" }, "n_title"),
  create("frame", screenId, { name: "Kartu 3" }, "n_card3"),
]).doc;
const deleted = runCommand(built, { name: "node.delete", params: { id: "n_card2" } });
check(!deleted.doc.nodes.n_card2 && !deleted.doc.nodes.n_title, "node.delete: objek dan seluruh isinya hilang");
check(same(deleted.doc.nodes[screenId].children, ["n_card1", "n_card3"]), "node.delete: induknya tidak lagi menyebut objek itu");
check(deleted.inverse.name === "node.restore", "kebalikan node.delete adalah node.restore");
check(same(runCommand(deleted.doc, deleted.inverse).doc, built), "node.restore mengembalikan objek dan isinya di posisi tengah yang sama");

check(/tidak bisa berisi/.test(refusal(() => runCommand(built, create("rect", "n_title")))), "membuat objek di dalam teks ditolak dengan pesan jelas");
check(/tidak dikenal/.test(refusal(() => runCommand(built, { name: "node.terbang", params: {} }))), "perintah yang tidak dikenal ditolak");
check(/tidak ada/.test(refusal(() => runCommand(built, { name: "node.delete", params: { id: "n_hilang" } }))), "menghapus objek yang tidak ada ditolak");

// ---------- changing properties ----------

const update = (id, props) => ({ name: "node.update", params: { id, props } });
const resized = runCommand(built, update("n_card1", { name: "Kartu promo", width: 320, fills: [{ color: "#ffe4e6", opacity: 1 }], radius: 16 }));
const card = resized.doc.nodes.n_card1;
check(card.name === "Kartu promo" && card.width === 320 && card.fills[0].color === "#ffe4e6" && card.radius === 16, "node.update: nama, lebar, warna isi, dan sudut berubah");
check(resized.inverse.name === "node.update" && same(runCommand(resized.doc, resized.inverse).doc, built), "kebalikan node.update mengembalikan nilai lama persis");

const retitled = runCommand(built, update("n_title", { text: { content: "Bolu pandan", fontSize: 20 } }));
const title = retitled.doc.nodes.n_title.text;
check(title.content === "Bolu pandan" && title.fontSize === 20 && title.fontFamily === built.nodes.n_title.text.fontFamily, "node.update teks: yang dikirim saja yang berubah, sisanya tetap");
check(same(runCommand(retitled.doc, retitled.inverse).doc, built), "kebalikan perubahan teks mengembalikan teks lama utuh");

const laidOut = runCommand(built, update(screenId, { layout: { mode: "column", gap: 12, padding: [16, 16, 16, 16], align: "stretch", justify: "start", wrap: false } }));
check(laidOut.doc.nodes[screenId].layout?.gap === 12, "node.update: auto layout kolom dengan jarak 12");
const moving = runCommand(built, update("n_card1", { motion: { enter: { preset: "fade-up", duration: 400, delay: 100 } } }));
check(moving.doc.nodes.n_card1.motion.enter?.preset === "fade-up", "node.update: gerak saat muncul (fade-up) tersimpan di lapisan");

const refusals = {
  "lebar negatif": update("n_card1", { width: -5 }),
  "warna bukan hex": update("n_card1", { fills: [{ color: "merah", opacity: 1 }] }),
  "keburaman di atas 1": update("n_card1", { opacity: 2 }),
  "properti yang tidak dikenal": update("n_card1", { warna: "#fff" }),
  "mode auto layout yang tidak ada": update(screenId, { layout: { mode: "grid", gap: 0, padding: [0, 0, 0, 0], align: "start", justify: "start", wrap: false } }),
  "preset gerak yang tidak ada": update("n_card1", { motion: { enter: { preset: "meledak", duration: 400, delay: 0 } } }),
  "teks pada kotak": update("n_card1", { text: { content: "x" } }),
  "mengganti id": update("n_card1", { id: "n_baru" }),
  "mengganti induk lewat update": update("n_card1", { parent: page }),
};
for (const [what, command] of Object.entries(refusals)) {
  const message = refusal(() => runCommand(built, command));
  check(message !== "" && !/TypeError|undefined/.test(message), `node.update menolak ${what}${message ? ` ("${message}")` : ""}`);
}
check(/width/.test(refusal(() => runCommand(built, create("rect", screenId, { width: -1 })))), "node.create juga memeriksa properti awalnya");

// ---------- moving: another parent, or another place among the same parent's children ----------

const move = (id, parent, index) => ({ name: "node.move", params: { id, parent, index } });
const reordered = runCommand(built, move("n_card3", screenId, 0));
check(same(reordered.doc.nodes[screenId].children, ["n_card3", "n_card1", "n_card2"]), "node.move: urutan di induk yang sama berubah");
check(same(runCommand(reordered.doc, reordered.inverse).doc, built), "kebalikan node.move mengembalikan urutan lama");
const reparented = runCommand(built, move("n_title", "n_card1", 0));
check(reparented.doc.nodes.n_title.parent === "n_card1" && same(reparented.doc.nodes.n_card1.children, ["n_title"]) && reparented.doc.nodes.n_card2.children.length === 0, "node.move: pindah ke induk lain, kedua induk diperbarui");
check(same(runCommand(reparented.doc, reparented.inverse).doc, built), "kebalikan pindah induk mengembalikan objek ke induk dan posisi lamanya");
const nested = runCommand(built, create("frame", "n_card2", { name: "Bagian dalam" }, "n_inner")).doc;
check(/dirinya sendiri atau ke dalam isinya/.test(refusal(() => runCommand(nested, move("n_card2", "n_inner")))), "memindah objek ke dalam isinya sendiri ditolak");
check(/dirinya sendiri/.test(refusal(() => runCommand(nested, move("n_card2", "n_card2")))), "memindah objek ke dalam dirinya sendiri ditolak");
check(/tidak bisa berisi/.test(refusal(() => runCommand(built, move("n_card1", "n_title")))), "memindah objek ke dalam teks ditolak");
check(/halaman/.test(refusal(() => runCommand(built, move(page, screenId)))), "halaman tidak bisa dipindah ke dalam layar");

// ---------- duplicating (Ctrl+D) ----------

const duplicated = runCommand(built, { name: "node.duplicate", params: { id: "n_card2" } });
const kids = duplicated.doc.nodes[screenId].children;
const copyId = kids[kids.indexOf("n_card2") + 1];
const copy = duplicated.doc.nodes[copyId];
const copyChild = copy && duplicated.doc.nodes[copy.children[0]];
check(!!copy && copyId !== "n_card2" && copy.name === "Kartu 2" && copy.parent === screenId, "node.duplicate: salinan dengan id baru, tepat sesudah aslinya");
check(!!copyChild && copyChild.id !== "n_title" && copyChild.text.content === built.nodes.n_title.text.content && copyChild.parent === copyId, "node.duplicate: isinya ikut disalin dengan id baru dan induk yang benar");
check(same(runCommand(duplicated.doc, duplicated.inverse).doc, built), "kebalikan node.duplicate menghapus salinannya");
check(same(runCommand(built, duplicated.command).doc, duplicated.doc), "node.duplicate yang dilengkapi menghasilkan id yang sama saat diulang (Ctrl+Y)");

// ---------- several commands as one step (one Ctrl+Z) ----------

const steps = [
  { name: "node.create", params: { type: "frame", parent: screenId, props: { name: "Tombol" } } },
  { name: "node.update", params: { id: "n_card1", props: { name: "Kartu utama" } } },
  { name: "node.move", params: { id: "n_card3", parent: screenId, index: 0 } },
];
const grouped = runCommand(built, { name: "batch", params: { commands: steps } });
check(grouped.doc.nodes.n_card1.name === "Kartu utama" && grouped.doc.nodes[screenId].children[0] === "n_card3" && grouped.doc.nodes[screenId].children.length === 4, "batch: ketiga perintah dijalankan berurutan");
check(same(runCommand(grouped.doc, grouped.inverse).doc, built), "kebalikan batch membatalkan semuanya sekaligus, dari yang terakhir");
check(same(runCommand(built, grouped.command).doc, grouped.doc), "batch yang dilengkapi menghasilkan id yang sama saat diulang");
const halfway = refusal(() => runCommand(built, { name: "batch", params: { commands: [steps[1], { name: "node.update", params: { id: "n_card1", props: { width: -1 } } }, steps[2]] } }));
check(/langkah 2/.test(halfway) && /width/.test(halfway), `batch dengan langkah gagal ditolak dan menyebut langkahnya ("${halfway}")`);

// ---------- undo and redo (Ctrl+Z, Ctrl+Y) ----------

const history = createHistory(built);
const states = [history.doc];
for (let n = 1; n <= 10; n++) {
  history.run(n % 2 ? update("n_card1", { width: 100 + n }) : move("n_card3", screenId, n % 3));
  states.push(history.doc);
}
let undoOk = true;
for (let n = 9; n >= 0; n--) {
  history.undo();
  if (!same(history.doc, states[n])) undoOk = false;
}
check(undoOk && !history.canUndo, "sepuluh kali Ctrl+Z kembali tepat ke setiap keadaan sebelumnya");
let redoOk = true;
for (let n = 1; n <= 10; n++) {
  history.redo();
  if (!same(history.doc, states[n])) redoOk = false;
}
check(redoOk && !history.canRedo, "sepuluh kali Ctrl+Y kembali tepat ke setiap keadaan sesudahnya");
history.undo();
check(history.redoLabel === "Ubah properti" || history.redoLabel === "Pindahkan objek", `label langkah berikutnya untuk menu (${history.redoLabel})`);
history.run(update("n_card1", { name: "Cabang baru" }));
check(!history.canRedo && history.undoLabel === "Ubah properti", "perintah baru sesudah Ctrl+Z menghapus jalur ulangi");
const beforeFail = history.doc;
check(refusal(() => history.run(update("n_card1", { width: -1 }))) !== "" && history.doc === beforeFail && history.undoLabel === "Ubah properti", "perintah yang gagal tidak mengubah dokumen dan tidak masuk riwayat");
check(history.undo() === true && createHistory(built).undo() === false, "Ctrl+Z tanpa riwayat tidak melakukan apa-apa");
const short = createHistory(built, { limit: 5 });
for (let n = 0; n < 8; n++) short.run(update("n_card1", { width: 200 + n }));
let undos = 0;
while (short.undo()) undos++;
check(undos === 5, "riwayat punya batas panjang (di sini 5 langkah)");

// ---------- checking a document from outside (a saved file, an import, the AI) ----------

check(validateDocument(JSON.parse(JSON.stringify(built))).nodes.n_title.type === "text", "dokumen yang utuh lolos dan dikembalikan apa adanya");
/** A copy of `built` with one thing broken. */
const broken = (breakIt) => {
  const copy = JSON.parse(JSON.stringify(built));
  breakIt(copy);
  return refusal(() => validateDocument(copy));
};
const damages = {
  "bukan dokumen": () => refusal(() => validateDocument("halo")),
  "versi lain": () => broken((d) => (d.version = 2)),
  "halaman yang tidak ada": () => broken((d) => d.pages.push("n_hantu")),
  "kunci peta beda dengan id": () => broken((d) => (d.nodes.n_card1.id = "n_lain")),
  "jenis objek tidak dikenal": () => broken((d) => (d.nodes.n_card1.type = "hologram")),
  "anak yang tidak ada": () => broken((d) => d.nodes.n_card1.children.push("n_hantu")),
  "induk yang tidak menyebut anaknya": () => broken((d) => (d.nodes.n_title.parent = "n_card1")),
  "objek yatim": () => broken((d) => (d.nodes.n_yatim = { ...d.nodes.n_card3, id: "n_yatim" })),
  "lingkaran": () =>
    broken((d) => {
      d.nodes.n_card2.children.push("n_card1");
      d.nodes.n_card1.children.push("n_card2");
      d.nodes.n_card1.parent = "n_card2";
      d.nodes[screenId].children = d.nodes[screenId].children.filter((c) => c !== "n_card1");
    }),
  "teks yang punya anak": () =>
    broken((d) => {
      d.nodes.n_title.children.push("n_card3");
      d.nodes.n_card3.parent = "n_title";
      d.nodes[screenId].children = d.nodes[screenId].children.filter((c) => c !== "n_card3");
    }),
  "nilai properti tidak sah": () => broken((d) => (d.nodes.n_card1.width = "lebar")),
};
for (const [what, run] of Object.entries(damages)) {
  const message = run();
  check(message !== "" && !/TypeError|Cannot read/.test(message), `dokumen rusak ditolak: ${what}${message ? ` ("${message.slice(0, 110)}")` : ""}`);
}

// ---------- every document a command makes is a sound document ----------

const made = [created.doc, built, deleted.doc, resized.doc, retitled.doc, laidOut.doc, moving.doc, reordered.doc, reparented.doc, nested, duplicated.doc, grouped.doc, history.doc];
check(made.every((d) => refusal(() => validateDocument(d)) === ""), `setiap dokumen hasil perintah lolos pemeriksaan (${made.length} dokumen)`);

// ---------- the canvas draws every node with HTML and CSS: properties become CSS ----------

/** A node of this type with BWA's defaults (made by the real command, inside a screen), then the given fields. */
const node = (type, fields = {}) => {
  const fresh = createDocument("x");
  const withScreen = runCommand(fresh, create("screen", fresh.pages[0], {}, "n_scr")).doc;
  return { ...runCommand(withScreen, create(type, "n_scr", {}, "n_x")).doc.nodes.n_x, ...fields };
};
const plainParent = node("frame", { layout: null });
const rowParent = node("frame", { layout: { mode: "row", gap: 8, padding: [12, 16, 12, 16], align: "center", justify: "space-between", wrap: false } });
const columnParent = node("frame", { layout: { mode: "column", gap: 8, padding: [0, 0, 0, 0], align: "stretch", justify: "start", wrap: false } });

const free = nodeStyle(node("rect", { x: 40, y: 24, width: 120, height: 60 }), plainParent);
check(free.position === "absolute" && free.left === "40px" && free.top === "24px" && free.width === "120px" && free.height === "60px", "objek di bingkai biasa: posisi absolut di x dan y, ukuran tetap");
const flex = nodeStyle(rowParent, plainParent);
check(
  flex.display === "flex" && flex.flexDirection === "row" && flex.gap === "8px" && flex.padding === "12px 16px 12px 16px" && flex.alignItems === "center" && flex.justifyContent === "space-between",
  "auto layout baris menjadi flexbox dengan jarak, padding, dan perataan",
);
const inRow = nodeStyle(node("rect", { sizing: { horizontal: "fill", vertical: "fixed" }, width: 50, height: 30 }), rowParent);
check(inRow.position === "relative" && inRow.left === undefined && inRow.flex === "1 1 0px" && inRow.minWidth === "0px" && inRow.height === "30px", "anak isi-penuh (fill) di baris: flex 1, tanpa posisi x/y");
const inColumn = nodeStyle(node("rect", { sizing: { horizontal: "fill", vertical: "hug" } }), columnParent);
check(inColumn.alignSelf === "stretch" && inColumn.width === undefined && inColumn.height === "fit-content", "anak isi-penuh di kolom: align-self stretch; hug menjadi fit-content");
check(nodeStyle(node("rect", { sizing: { horizontal: "fill", vertical: "fill" }, width: 70, height: 20 }), plainParent).width === "70px", "fill tanpa auto layout di induknya bersikap seperti ukuran tetap");
const painted = nodeStyle(
  node("rect", {
    fills: [{ color: "#ff0000", opacity: 1 }, { color: "#0000ff", opacity: 0.5 }],
    strokes: [{ color: "#111111", width: 2 }],
    shadows: [{ x: 0, y: 4, blur: 12, spread: 0, color: "#00000033" }],
    radius: [8, 8, 0, 0],
    opacity: 0.9,
  }),
  plainParent,
);
check(painted.backgroundImage === "linear-gradient(rgba(0, 0, 255, 0.5), rgba(0, 0, 255, 0.5)), linear-gradient(rgb(255, 0, 0), rgb(255, 0, 0))", "beberapa isi: yang terakhir di lapisan paling atas");
check(painted.boxShadow === "inset 0 0 0 2px rgb(17, 17, 17), 0px 4px 12px 0px rgba(0, 0, 0, 0.2)", "garis di dalam (inset, tidak mengubah ukuran) lalu bayangan");
check(painted.borderRadius === "8px 8px 0px 0px" && painted.opacity === "0.9", "sudut per pojok dan keburaman");
check(nodeStyle(node("ellipse"), plainParent).borderRadius === "50%", "elips: sudut 50%");
const words = nodeStyle(node("text", { text: { content: "Halo", fontFamily: "Plus Jakarta Sans", fontSize: 18, fontWeight: 600, lineHeight: 1.5, letterSpacing: 0.2, align: "center", color: "#1d1d1f" } }), plainParent);
check(
  words.fontFamily.startsWith('"Plus Jakarta Sans", ') && words.fontSize === "18px" && words.fontWeight === "600" && words.lineHeight === "1.5" && words.textAlign === "center" && words.color === "rgb(29, 29, 31)",
  "teks: huruf dengan cadangan, ukuran, tebal, jarak baris, perataan, warna",
);
check(words.whiteSpace === "pre" && words.width === "max-content", "teks hug: satu baris selebar isinya");
check(nodeStyle(node("frame", { visible: false }), plainParent).display === "none", "objek tersembunyi tidak digambar");
check(nodeStyle(node("frame"), plainParent).overflow === "hidden", "bingkai memotong isinya yang keluar batas, seperti Figma");

// ---------- the canvas view: moving around, zooming, and drawing only what can be seen ----------

const near = (a, b) => Math.abs(a - b) < 1e-6;
const view = { x: 100, y: 50, zoom: 2 };
const point = toCanvas(view, { x: 300, y: 250 });
check(point.x === 100 && point.y === 100 && same(toScreen(view, point), { x: 300, y: 250 }), "titik layar ke kanvas dan kembali lagi");
const cursor = { x: 640, y: 360 };
const under = toCanvas(view, cursor);
const zoomed = zoomAt(view, cursor, 1.5);
const stillUnder = toCanvas(zoomed, cursor);
check(near(zoomed.zoom, 3) && near(stillUnder.x, under.x) && near(stillUnder.y, under.y), "zoom di posisi kursor: titik di bawah kursor tidak bergeser");
check(zoomAt(view, cursor, 1000).zoom === MAX_ZOOM && zoomAt(view, cursor, 0.00001).zoom === MIN_ZOOM, `zoom dibatasi ${MIN_ZOOM * 100}% sampai ${MAX_ZOOM * 100}%`);
const fitted = fitTo({ x: 0, y: 0, width: 1000, height: 500 }, { width: 800, height: 600 }, 40);
check(near(fitted.zoom, 0.72) && near(toScreen(fitted, { x: 500, y: 250 }).x, 400) && near(toScreen(fitted, { x: 500, y: 250 }).y, 300), "pas ke layar: semuanya muat dengan tepi 40px dan berada di tengah");
const grid = Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, x: (i % 10) * 500, y: Math.floor(i / 10) * 1000, width: 390, height: 844 }));
const seen = visibleIds(grid, { x: 0, y: 0, zoom: 1 }, { width: 1200, height: 800 });
check(same(seen, ["s0", "s1", "s2"]), `dari 100 layar, hanya yang terlihat yang digambar (${seen.join(", ")})`);
const edge = visibleIds(grid, { x: -380, y: 0, zoom: 1 }, { width: 100, height: 200 });
check(same(edge, ["s0"]), "layar yang hanya terlihat sedikit di tepi tetap digambar");
check(visibleIds(grid, { x: 0, y: 0, zoom: 0.05 }, { width: 1200, height: 800 }).length === 100, "saat diperkecil jauh, semua layar terlihat dan digambar");

// ---------- moving and resizing on the canvas, as commands ----------

const box = { x: 100, y: 100, width: 200, height: 100 };
check(same(resizeRect(box, "se", 30, 20), { x: 100, y: 100, width: 230, height: 120 }), "pegangan kanan bawah: lebar dan tinggi bertambah, posisi tetap");
check(same(resizeRect(box, "nw", 10, 10), { x: 110, y: 110, width: 190, height: 90 }), "pegangan kiri atas: posisi ikut bergeser, ukuran berkurang");
check(same(resizeRect(box, "e", 25, 999), { x: 100, y: 100, width: 225, height: 100 }), "pegangan sisi kanan: hanya lebar yang berubah");
check(same(resizeRect(box, "e", -500, 0), { x: 100, y: 100, width: 1, height: 100 }), "ukuran tidak bisa lebih kecil dari 1 px");
check(same(resizeRect(box, "w", 500, 0), { x: 299, y: 100, width: 1, height: 100 }), "pegangan kiri ditarik melewati kanan: berhenti di 1 px, sisi kanan tetap");
check(same(resizeRect(box, "se", 40, 0, { keepRatio: true }), { x: 100, y: 100, width: 240, height: 120 }), "Shift menjaga rasio lebar dan tinggi");
check(same(moveRect(box, 10.4, -5.6), { x: 110, y: 94, width: 200, height: 100 }), "geser dibulatkan ke piksel utuh");
check(same(resizeRect(box, "s", 0, 12.7), { x: 100, y: 100, width: 200, height: 113 }), "ubah ukuran dibulatkan ke piksel utuh");

const moved = geometryCommand([{ id: "n_card1", from: box, to: moveRect(box, 20, 0) }]);
check(moved?.name === "node.update" && same(moved.params, { id: "n_card1", props: { x: 120 } }), "geser satu objek: satu node.update berisi nilai yang berubah saja");
const sized = geometryCommand([{ id: "n_card1", from: box, to: resizeRect(box, "nw", 10, 10) }]);
check(same(sized?.params?.props, { x: 110, y: 110, width: 190, height: 90 }), "ubah ukuran: posisi dan ukuran dalam satu perintah");
const several = geometryCommand([
  { id: "n_card1", from: box, to: moveRect(box, 5, 5) },
  { id: "n_card3", from: box, to: moveRect(box, 5, 5) },
]);
check(several?.name === "batch" && several.params.commands.length === 2, "geser beberapa objek sekaligus: satu batch, satu langkah Ctrl+Z");
check(geometryCommand([{ id: "n_card1", from: box, to: { ...box } }]) === null, "tidak ada yang berubah: tidak ada perintah");
check(runCommand(built, several).doc.nodes.n_card3.x === built.nodes.n_card3.x + 5 - (built.nodes.n_card3.x - box.x), "perintah hasil geometri bisa dijalankan apa adanya");

// The panel's width and height: a layer that hugs or fills is as large as the browser lays it out, not as its stored size.
const hugging = { width: 120, height: 24, sizing: { horizontal: "hug", vertical: "hug" } };
const onCanvas = { x: 24, y: 300, width: 249.0004, height: 33.6 };
check(same(shownSize(hugging, onCanvas), { width: 249, height: 33.6 }), "teks 'mengikuti isi': panel menulis ukuran yang terlihat di kanvas");
check(same(shownSize({ ...hugging, sizing: { horizontal: "fixed", vertical: "fill" } }, onCanvas), { width: 120, height: 33.6 }), "sumbu 'tetap' memakai ukuran tersimpan, sumbu 'mengisi' ukuran terlihat");
check(same(shownSize(hugging, null), { width: 120, height: 24 }), "belum terukur: ukuran tersimpan");

// ---------- which layer a click on the canvas picks ----------

const layer = (parent, type = "frame", locked = false) => ({ parent, type, locked });
const tree = {
  nodes: {
    pg: layer(null, "page"),
    scr: layer("pg", "screen"),
    card: layer("scr"),
    title: layer("card", "text"),
    price: layer("card", "text"),
    logo: layer("scr", "ellipse", true),
    shut: layer("scr", "frame", true),
    note: layer("shut", "text"),
  },
};
check(clickTarget(tree, "pg", "title", [], false) === "card", "klik: lapisan tepat di dalam layar, seperti Figma");
check(clickTarget(tree, "pg", "price", ["title"], false) === "price", "klik di samping yang dipilih: lapisan setingkat");
check(clickTarget(tree, "pg", "title", [], true) === "title", "Ctrl+klik: lapisan terdalam");
check(clickTarget(tree, "pg", "logo", [], false) === "scr", "klik lapisan terkunci menembus ke layar di bawahnya");
check(clickTarget(tree, "pg", "logo", [], true) === "scr", "Ctrl+klik pun tidak memilih lapisan terkunci");
check(clickTarget(tree, "pg", "note", [], true) === "scr", "isi bingkai terkunci ikut terkunci");
const shutScreen = { nodes: { ...tree.nodes, scr: layer("pg", "screen", true) } };
check(clickTarget(shutScreen, "pg", "title", [], false) === null, "layar terkunci: klik tidak memilih apa pun");
check(same(doubleClickTarget(tree, "pg", "title", ["card"]), { id: "title", editText: true }), "klik dua kali di teks dalam bingkai terpilih: pilih dan sunting teks");
check(same(doubleClickTarget(tree, "pg", "title", ["scr"]), { id: "card", editText: false }), "klik dua kali: turun satu tingkat");
check(same(doubleClickTarget(tree, "pg", "note", ["scr"]), { id: "scr", editText: false }), "klik dua kali tidak masuk ke bingkai terkunci, teksnya tidak tersunting");
check(doubleClickTarget(shutScreen, "pg", "title", []) === null, "klik dua kali di layar terkunci: tidak ada apa-apa");

// ---------- the Ctrl+K palette: finding an action by typing ----------

const labels = (query, entries = PALETTE) => searchPalette(entries, query).map((e) => e.label);
check(searchPalette(PALETTE, "").length === PALETTE.length && PALETTE.length >= 15, `palet kosong menampilkan semua aksi (${PALETTE.length})`);
check(labels("gand")[0] === "Gandakan", "mengetik awal kata: Gandakan di urutan pertama");
check(labels("duplicate")[0] === "Gandakan", "kata kunci bahasa Inggris (duplicate) juga menemukan Gandakan");
check(labels("auto").slice(0, 2).every((l) => /^Auto layout/.test(l)), `"auto" menemukan aksi auto layout lebih dulu (${labels("auto").slice(0, 3).join(", ")})`);
const fixture = [
  { id: "a", label: "Hapus", keywords: [] },
  { id: "b", label: "Pustaka gerak", keywords: [] },
];
check(same(labels("pus", fixture), ["Pustaka gerak", "Hapus"]), "awal kata lebih dulu daripada potongan di tengah kata");
check(labels("bkt").includes("Buat kotak"), "huruf berurutan yang tidak bersambung tetap menemukan aksinya (bkt → Buat kotak)");
check(labels("zzz").length === 0, "tidak ada yang cocok: daftar kosong");
check(PALETTE.every((e) => e.id && e.label && Array.isArray(e.keywords)) && new Set(PALETTE.map((e) => e.id)).size === PALETTE.length, "setiap aksi palet punya id unik, label, dan kata kunci");

// ---------- D-4: components, and copies (instances) that follow them ----------

const kitStart = createDocument("Kantin");
const kitPage = kitStart.pages[0];
const kitBase = runAll(kitStart, [
  create("screen", kitPage, { name: "Beranda" }, "s_home"),
  create("frame", kitPage, {
    name: "Tombol",
    x: 500,
    width: 120,
    height: 44,
    layout: { mode: "row", gap: 8, padding: [0, 16, 0, 16], align: "center", justify: "center", wrap: false },
    fills: [{ color: "#e4262c", opacity: 1 }],
    radius: 12,
  }, "c_btn"),
  create("icon", "c_btn", { name: "Ikon", icon: { name: "shopping-cart" } }, "c_btn_icon"),
  create("text", "c_btn", { name: "Label", text: { content: "Beli" } }, "c_btn_label"),
]).doc;
const toComponent = runCommand(kitBase, { name: "node.convert", params: { id: "c_btn", to: "component" } });
check(toComponent.doc.nodes.c_btn.type === "component", "node.convert: bingkai menjadi komponen");
check(same(runCommand(toComponent.doc, toComponent.inverse).doc, kitBase), "kebalikannya mengembalikan bingkai biasa");
const kit = toComponent.doc;

const place = (id, parent, props = {}, componentId = "c_btn") => create("instance", parent, { componentId, ...props }, id);
const placed = runAll(kit, [place("i_one", "s_home", { x: 24, y: 100 }), place("i_two", "s_home", { x: 24, y: 160 })]).doc;
const mirrorsOf = (d, id) => d.nodes[id].children.map((c) => d.nodes[c]);
const one = placed.nodes.i_one;
check(one.type === "instance" && same(mirrorsOf(placed, "i_one").map((m) => m.source), ["c_btn_icon", "c_btn_label"]), "salinan baru berisi lapisan cerminan komponen, dalam urutan yang sama");
check(one.width === 120 && one.radius === 12 && one.fills[0].color === "#e4262c" && one.layout?.gap === 8 && one.x === 24 && one.y === 100, "salinan mengambil ukuran, isi, sudut, dan auto layout komponen; posisinya miliknya sendiri");
check(mirrorsOf(placed, "i_one")[1].text.content === "Beli" && mirrorsOf(placed, "i_one")[0].icon.name === "shopping-cart", "isi teks dan ikon cerminan sama dengan komponen");
check(refusal(() => validateDocument(placed)) === "", "dokumen dengan salinan lolos pemeriksaan");

const labelId = (d, instance) => d.nodes[instance].children[1];
const textOf = (d, instance) => d.nodes[labelId(d, instance)].text.content;
const relabel = (d, content) => runCommand(d, update("c_btn_label", { text: { content } }));
const edited = relabel(placed, "Pesan");
check(textOf(edited.doc, "i_one") === "Pesan" && textOf(edited.doc, "i_two") === "Pesan", "mengubah teks komponen mengubah semua salinannya");
const recolored = runCommand(placed, update("c_btn", { fills: [{ color: "#1d1d1f", opacity: 1 }] })).doc;
check(recolored.nodes.i_one.fills[0].color === "#1d1d1f" && recolored.nodes.i_two.fills[0].color === "#1d1d1f", "warna komponen ikut ke semua salinan");
check(same(runCommand(edited.doc, edited.inverse).doc, placed), "Ctrl+Z perubahan komponen ikut mengembalikan salinannya");

const overridden = runCommand(placed, update(labelId(placed, "i_one"), { text: { content: "Bayar" } })).doc;
check(same(overridden.nodes[labelId(placed, "i_one")].overrides, ["text.content"]), "mengubah teks di salinan tercatat sebagai perubahan salinan (override)");
const afterOverride = relabel(overridden, "Pesan").doc;
check(textOf(afterOverride, "i_one") === "Bayar" && textOf(afterOverride, "i_two") === "Pesan", "override tetap: salinan yang diubah tidak ikut, salinan lain ikut");
const biggerText = runCommand(afterOverride, update("c_btn_label", { text: { fontSize: 20 } })).doc;
check(biggerText.nodes[labelId(biggerText, "i_one")].text.fontSize === 20 && textOf(biggerText, "i_one") === "Bayar", "override isi teks tidak menghalangi ukuran huruf dari komponen");
const widened = runCommand(runCommand(afterOverride, update("i_two", { width: 200 })).doc, update("c_btn", { width: 140 })).doc;
check(widened.nodes.i_two.width === 200 && widened.nodes.i_one.width === 140, "salinan yang lebarnya diubah mempertahankan lebarnya; yang lain ikut komponen");
const resetCopy = runCommand(afterOverride, { name: "instance.reset", params: { id: "i_one" } });
check(textOf(resetCopy.doc, "i_one") === "Pesan" && !resetCopy.doc.nodes[labelId(afterOverride, "i_one")].overrides?.length, "Atur ulang salinan: kembali sama dengan komponen");
check(same(runCommand(resetCopy.doc, resetCopy.inverse).doc, afterOverride), "Ctrl+Z atur ulang mengembalikan override-nya");

const kitHistory = createHistory(overridden);
kitHistory.run(create("ellipse", "c_btn", { name: "Titik" }, "c_btn_dot"));
const grown = kitHistory.doc;
const dotIds = (d) => ["i_one", "i_two"].map((i) => d.nodes[i].children[2]);
check(grown.nodes.i_one.children.length === 3 && grown.nodes[dotIds(grown)[1]]?.source === "c_btn_dot", "lapisan baru di komponen muncul di semua salinan");
kitHistory.undo();
kitHistory.redo();
check(same(kitHistory.doc, grown), "Ctrl+Z lalu Ctrl+Y: lapisan cerminan kembali dengan id yang sama");
kitHistory.run({ name: "node.delete", params: { id: "c_btn_label" } });
check(kitHistory.doc.nodes.i_one.children.length === 2 && !kitHistory.doc.nodes[labelId(overridden, "i_one")], "lapisan yang dihapus dari komponen hilang dari semua salinan");
kitHistory.undo();
check(same(kitHistory.doc, grown) && textOf(kitHistory.doc, "i_one") === "Bayar", "Ctrl+Z hapus: lapisan kembali beserta override-nya");

const insideCopy = labelId(placed, "i_one");
check(/salinan komponen/.test(refusal(() => runCommand(placed, create("rect", "i_one")))), "menambah lapisan ke dalam salinan ditolak");
check(/salinan komponen/.test(refusal(() => runCommand(placed, { name: "node.delete", params: { id: insideCopy } }))), "menghapus lapisan di dalam salinan ditolak");
check(/salinan komponen/.test(refusal(() => runCommand(placed, { name: "node.move", params: { id: insideCopy, parent: "s_home" } }))), "memindah lapisan keluar dari salinan ditolak");
const hiddenInCopy = runCommand(placed, update(insideCopy, { visible: false })).doc;
check(!hiddenInCopy.nodes[insideCopy].visible && same(hiddenInCopy.nodes[insideCopy].overrides, ["visible"]), "menyembunyikan lapisan di salinan boleh, dan tercatat sebagai override");
check(/masih dipakai 2 salinan/.test(refusal(() => runCommand(placed, { name: "node.delete", params: { id: "c_btn" } }))), "komponen yang masih dipakai tidak bisa dihapus");
check(/masih dipakai/.test(refusal(() => runCommand(placed, { name: "node.convert", params: { id: "c_btn", to: "frame" } }))), "komponen yang masih dipakai tidak bisa dijadikan bingkai biasa");
check(refusal(() => runCommand(placed, { name: "node.delete", params: { id: "i_one" } })) === "", "salinannya sendiri boleh dihapus");
check(/memuat dirinya sendiri/.test(refusal(() => runCommand(placed, place("i_self", "c_btn")))), "salinan komponen di dalam komponen itu sendiri ditolak");

const detached = runCommand(overridden, { name: "node.convert", params: { id: "i_one", to: "frame" } });
check(detached.doc.nodes.i_one.type === "frame" && !detached.doc.nodes.i_one.componentId && mirrorsOf(detached.doc, "i_one").every((n) => !n.source && !n.overrides), "lepas salinan: menjadi bingkai dengan lapisan biasa");
check(textOf(detached.doc, "i_one") === "Bayar" && textOf(relabel(detached.doc, "Pesan").doc, "i_one") === "Bayar", "lepas salinan mempertahankan tampilannya; perubahan komponen tidak lagi sampai");
check(same(runCommand(detached.doc, detached.inverse).doc, overridden), "Ctrl+Z lepas salinan mengembalikan salinan beserta override-nya");

// A card component that holds a copy of the button: changes travel through both levels.
const cardKit = runAll(placed, [
  create("frame", kitPage, { name: "Kartu", x: 700, width: 200, height: 120 }, "c_card"),
  create("text", "c_card", { name: "Judul", text: { content: "Nasi goreng" } }, "c_card_title"),
  place("c_card_btn", "c_card", { x: 16, y: 60 }),
  { name: "node.convert", params: { id: "c_card", to: "component" } },
  place("i_card", "s_home", { x: 24, y: 300 }, "c_card"),
]).doc;
const cardButton = (d) => d.nodes[d.nodes.i_card.children[1]];
check(cardButton(cardKit).type === "instance" && cardButton(cardKit).source === "c_card_btn" && textOf(cardKit, cardButton(cardKit).id) === "Beli", "salinan kartu memuat salinan tombol di dalamnya");
const nestedEdit = relabel(cardKit, "Pesan").doc;
check(textOf(nestedEdit, "c_card_btn") === "Pesan" && textOf(nestedEdit, cardButton(nestedEdit).id) === "Pesan", "mengubah tombol sampai ke tombol di dalam kartu, lalu ke salinan kartu");
const nestedOverride = runCommand(cardKit, update(labelId(cardKit, cardButton(cardKit).id), { text: { content: "Pesan sekarang" } })).doc;
check(textOf(relabel(nestedOverride, "Beli lagi").doc, cardButton(nestedOverride).id) === "Pesan sekarang", "override pada tombol di dalam salinan kartu tetap");
check(/memuat dirinya sendiri/.test(refusal(() => runCommand(cardKit, place("i_loop", "c_btn", {}, "c_card")))), "kartu di dalam tombol yang ada di dalam kartu ditolak (lingkaran)");
const looseCard = runCommand(nestedOverride, { name: "node.convert", params: { id: "i_card", to: "frame" } }).doc;
const innerButton = cardButton(looseCard);
check(innerButton.type === "instance" && innerButton.componentId === "c_btn" && !innerButton.source, "lepas kartu: tombol di dalamnya tetap salinan tombol");
check(textOf(relabel(looseCard, "Beli lagi").doc, innerButton.id) === "Pesan sekarang", "...dengan override-nya tetap");
check(runCommand(looseCard, update("c_btn", { fills: [{ color: "#00aa00", opacity: 1 }] })).doc.nodes[innerButton.id].fills[0].color === "#00aa00", "...dan tetap mengikuti perubahan komponen tombol");
check(refusal(() => validateDocument(cardKit)) === "" && refusal(() => validateDocument(looseCard)) === "", "dokumen dengan salinan bersarang (dan yang dilepas) lolos pemeriksaan");
// The button's label changed inside the card component itself (the middle level): detaching a card copy keeps it.
const cardSays = runCommand(cardKit, update(labelId(cardKit, "c_card_btn"), { text: { content: "Lihat menu" } })).doc;
check(textOf(cardSays, cardButton(cardSays).id) === "Lihat menu", "teks tombol yang diubah di dalam komponen kartu sampai ke salinan kartu");
const looseSays = runCommand(cardSays, { name: "node.convert", params: { id: "i_card", to: "frame" } }).doc;
check(textOf(relabel(looseSays, "Beli lagi").doc, cardButton(looseSays).id) === "Lihat menu", "lepas kartu: perubahan dari komponen kartu tetap menjadi override tombolnya");

// ---------- D-4: variants: components in one set, and copies that switch between them ----------

const twoButtons = runAll(placed, [
  create("frame", kitPage, { name: "Tombol sekunder", x: 500, y: 80, width: 120, height: 44, fills: [{ color: "#ffffff", opacity: 1 }], radius: 12 }, "c_btn2"),
  create("icon", "c_btn2", { name: "Ikon", icon: { name: "package" } }, "c_btn2_icon"),
  create("text", "c_btn2", { name: "Label", text: { content: "Ambil", color: "#1d1d1f" } }, "c_btn2_label"),
  { name: "node.convert", params: { id: "c_btn2", to: "component" } },
]).doc;
const combined = runCommand(twoButtons, { name: "variant.combine", params: { ids: ["c_btn", "c_btn2"], id: "set_btn", name: "Tombol" } });
const buttonSet = combined.doc.nodes.set_btn;
check(buttonSet?.type === "componentSet" && same(buttonSet.children, ["c_btn", "c_btn2"]) && combined.doc.nodes.c_btn2.parent === "set_btn", "Gabungkan sebagai varian: kedua komponen masuk satu kumpulan");
check(same(combined.doc.nodes.c_btn.variant, { Varian: "Tombol" }) && same(combined.doc.nodes.c_btn2.variant, { Varian: "Sekunder" }), "nilai varian awal: nama tanpa awalan nama kumpulan (Tombol sekunder → Sekunder)");
const badges = runAll(kit, [
  create("frame", kitPage, { name: "Lencana lunas", x: 0, y: 900, width: 80, height: 24 }, "c_ok"),
  create("frame", kitPage, { name: "Lencana belum", x: 100, y: 900, width: 80, height: 24 }, "c_no"),
  { name: "node.convert", params: { id: "c_ok", to: "component" } },
  { name: "node.convert", params: { id: "c_no", to: "component" } },
  { name: "variant.combine", params: { ids: ["c_ok", "c_no"], id: "set_badge" } },
]).doc;
check(badges.nodes.set_badge.name === "Lencana" && same(badges.nodes.c_ok.variant, { Varian: "Lunas" }) && same(badges.nodes.c_no.variant, { Varian: "Belum" }), "tanpa nama: kumpulan memakai awal nama yang sama (Lencana), variannya Lunas dan Belum");
check(buttonSet.layout?.mode === "column" && buttonSet.sizing.horizontal === "hug" && buttonSet.sizing.vertical === "hug", "kumpulan varian menyusun variannya dengan auto layout, jadi selalu pas mengelilingi variannya (juga yang berukuran mengikuti isi)");
check(buttonSet.x === 484 && buttonSet.y === -16 && combined.doc.nodes.c_btn.x === 16 && combined.doc.nodes.c_btn2.y === 96, "kumpulan mengelilingi komponennya; letaknya di kanvas tidak bergeser");
check(textOf(combined.doc, "i_one") === "Beli" && refusal(() => validateDocument(combined.doc)) === "", "salinan yang sudah ada tetap jalan setelah komponennya masuk kumpulan");
check(same(runCommand(combined.doc, combined.inverse).doc, twoButtons), "Ctrl+Z gabungkan: komponen kembali seperti semula");
check(/hanya berisi komponen/.test(refusal(() => runCommand(combined.doc, create("rect", "set_btn")))), "kumpulan varian hanya berisi komponen");
check(/kumpulan varian/.test(refusal(() => runCommand(kit, update("c_btn", { variant: { Jenis: "Utama" } })))), "nilai varian hanya untuk komponen di dalam kumpulan varian");

const typed = runAll(combined.doc, [update("c_btn", { variant: { Jenis: "Utama" } }), update("c_btn2", { variant: { Jenis: "Sekunder" } })]).doc;
check(same(typed.nodes.c_btn2.variant, { Jenis: "Sekunder" }), "nilai varian diganti utuh (nama properti bisa diganti)");
const typedOverride = runCommand(typed, update(labelId(typed, "i_one"), { text: { content: "Bayar" } })).doc;
const switched = runCommand(typedOverride, { name: "instance.variant", params: { id: "i_one", values: { Jenis: "Sekunder" } } });
check(switched.doc.nodes.i_one.componentId === "c_btn2" && switched.doc.nodes.i_one.fills[0].color === "#ffffff", "ganti varian: salinan memakai komponen Sekunder");
check(textOf(switched.doc, "i_one") === "Bayar" && mirrorsOf(switched.doc, "i_one")[0].icon.name === "package", "ganti varian: teks yang diubah di salinan tetap, sisanya dari varian baru");
check(same(runCommand(switched.doc, switched.inverse).doc, typedOverride), "Ctrl+Z ganti varian mengembalikan varian lama");
check(/Tidak ada varian/.test(refusal(() => runCommand(typed, { name: "instance.variant", params: { id: "i_one", values: { Jenis: "Hantu" } } }))), "nilai varian yang tidak ada ditolak");

// A button inside a card copy switched to another variant: it follows that variant, until it is reset.
const typedCard = runAll(typed, [
  create("frame", kitPage, { name: "Kartu", x: 700, width: 200, height: 120 }, "c_card"),
  place("c_card_btn", "c_card", { x: 16, y: 60 }),
  { name: "node.convert", params: { id: "c_card", to: "component" } },
  place("i_card", "s_home", { x: 24, y: 300 }, "c_card"),
]).doc;
const innerOf = (d) => d.nodes[d.nodes.i_card.children[0]];
const swappedInner = runCommand(typedCard, { name: "instance.variant", params: { id: innerOf(typedCard).id, values: { Jenis: "Sekunder" } } }).doc;
check(innerOf(swappedInner).componentId === "c_btn2" && innerOf(swappedInner).overrides?.includes("componentId") && textOf(swappedInner, innerOf(swappedInner).id) === "Ambil", "tombol di dalam salinan kartu bisa diganti variannya");
check(textOf(runCommand(swappedInner, update("c_btn2_label", { text: { content: "Simpan" } })).doc, innerOf(swappedInner).id) === "Simpan", "tombol yang diganti mengikuti komponen varian barunya");
const innerReset = runCommand(swappedInner, { name: "instance.reset", params: { id: innerOf(swappedInner).id } }).doc;
check(innerOf(innerReset).componentId === "c_btn" && textOf(innerReset, innerOf(innerReset).id) === "Beli", "atur ulang: tombol kembali ke varian dari komponen kartu");
check(refusal(() => validateDocument(swappedInner)) === "", "dokumen dengan varian yang diganti lolos pemeriksaan");

// ---------- D-4: variables (colour, number, font) with a value per mode, and layers tied to them ----------

check(same(kit.modes, [{ id: "m_terang", name: "Terang" }]) && same(kit.variables, {}), "desain baru: satu mode Terang, belum ada variabel");
const withVars = runAll(placed, [
  { name: "variable.create", params: { id: "v_brand", name: "Warna/Utama", kind: "color", value: "#e4262c" } },
  { name: "variable.create", params: { id: "v_gap", name: "Jarak/Kecil", kind: "number", value: 8 } },
  { name: "variable.create", params: { id: "v_body", name: "Huruf/Isi", kind: "font", value: { fontFamily: "Inter", fontSize: 15, fontWeight: 500, lineHeight: 1.5, letterSpacing: 0 } } },
  { name: "mode.create", params: { id: "m_gelap", name: "Gelap" } },
  { name: "variable.update", params: { id: "v_brand", values: { m_gelap: "#ff6b6b" } } },
]).doc;
check(same(withVars.modes.map((m) => m.name), ["Terang", "Gelap"]) && withVars.variables.v_gap.values.m_gelap === 8, "mode Gelap baru menyalin nilai dari mode pertama");
check(withVars.variables.v_brand.values.m_terang === "#e4262c" && withVars.variables.v_brand.values.m_gelap === "#ff6b6b", "satu variabel warna punya nilai terang dan gelap");
check(/sudah dipakai/.test(refusal(() => runCommand(withVars, { name: "variable.create", params: { name: "warna/utama", kind: "color", value: "#000000" } }))), "nama variabel yang sama ditolak (tanpa peduli huruf besar-kecil)");
check(/warna harus kode hex/.test(refusal(() => runCommand(withVars, { name: "variable.update", params: { id: "v_brand", values: { m_terang: "merah" } } }))), "nilai yang tidak cocok dengan jenis variabel ditolak");
const madeVar = runCommand(placed, { name: "variable.create", params: { id: "v_x", name: "Warna/X", kind: "color", value: "#123456" } });
check(same(runCommand(madeVar.doc, madeVar.inverse).doc, placed), "Ctrl+Z membuat variabel menghapusnya lagi");

const bindCard = runAll(withVars, [
  update("c_btn", { bindings: { "fills.0": "v_brand", "layout.gap": "v_gap" } }),
  update("c_btn_label", { bindings: { "text.font": "v_body" } }),
]).doc;
check(same(bindCard.nodes.i_two.bindings, { "fills.0": "v_brand", "layout.gap": "v_gap" }), "ikatan variabel di komponen ikut ke salinannya");
check(/jenis/.test(refusal(() => runCommand(withVars, update("c_btn", { bindings: { radius: "v_brand" } })))), "mengikat sudut ke variabel warna ditolak (jenisnya tidak cocok)");
check(/tidak ada/.test(refusal(() => runCommand(withVars, update("c_btn", { bindings: { radius: "v_hilang" } })))), "mengikat ke variabel yang tidak ada ditolak");
check(/hanya untuk teks/.test(refusal(() => runCommand(withVars, update("c_btn", { bindings: { "text.font": "v_body" } })))), "ikatan huruf hanya untuk lapisan teks");
const rawFill = runCommand(bindCard, update("c_btn", { fills: [{ color: "#000000", opacity: 1 }] })).doc;
check(same(rawFill.nodes.c_btn.bindings, { "layout.gap": "v_gap" }), "mengisi warna langsung melepas ikatan warnanya saja");
const rawOnCopy = runCommand(bindCard, update("i_one", { fills: [{ color: "#000000", opacity: 1 }] })).doc;
check(!rawOnCopy.nodes.i_one.bindings?.["fills.0"] && rawOnCopy.nodes.i_one.overrides.includes("bindings") && rawOnCopy.nodes.i_two.bindings["fills.0"] === "v_brand", "warna langsung di salinan: hanya salinan itu yang lepas dari variabel");

const darkScreen = runCommand(bindCard, update("s_home", { mode: "m_gelap" })).doc;
check(darkScreen.nodes.s_home.mode === "m_gelap", "layar bisa memakai mode Gelap");
check(/Mode/.test(refusal(() => runCommand(bindCard, update("s_home", { mode: "m_hilang" })))), "mode yang tidak ada ditolak");
const noDark = runCommand(darkScreen, { name: "mode.delete", params: { id: "m_gelap" } });
check(noDark.doc.modes.length === 1 && !noDark.doc.nodes.s_home.mode && !("m_gelap" in noDark.doc.variables.v_brand.values), "hapus mode: nilainya hilang, layar kembali ke mode pertama");
check(same(runCommand(noDark.doc, noDark.inverse).doc, darkScreen), "Ctrl+Z hapus mode mengembalikan mode, nilai, dan layarnya");
check(/satu-satunya/.test(refusal(() => runCommand(placed, { name: "mode.delete", params: { id: "m_terang" } }))), "mode terakhir tidak bisa dihapus");
const varGone = runCommand(bindCard, { name: "variable.delete", params: { id: "v_brand" } });
check(!varGone.doc.variables.v_brand && !varGone.doc.nodes.c_btn.bindings?.["fills.0"] && varGone.doc.nodes.c_btn.fills[0].color === "#e4262c", "hapus variabel: lapisan yang terikat memakai nilainya dan lepas ikatan");
check(same(runCommand(varGone.doc, varGone.inverse).doc, bindCard), "Ctrl+Z hapus variabel mengembalikan variabel dan ikatannya");

// ---------- D-4: variables as CSS: layers point at them, and each screen sets them for its mode ----------

const boundStyle = nodeStyle(bindCard.nodes.c_btn, bindCard.nodes[kitPage]);
check(boundStyle.backgroundColor === "var(--v-v_brand, rgb(228, 38, 44))" && boundStyle.gap === "var(--v-v_gap, 8px)", "warna isi dan jarak yang terikat menjadi var(), dengan nilainya sebagai cadangan");
const labelStyle = nodeStyle(bindCard.nodes.c_btn_label, bindCard.nodes.c_btn);
check(labelStyle.fontSize === "var(--v-v_body-size, 16px)" && labelStyle.fontWeight === "var(--v-v_body-weight, 400)" && labelStyle.fontFamily.startsWith('var(--v-v_body-family, "Inter")'), "gaya huruf yang terikat menjadi var() untuk keluarga, ukuran, dan tebal huruf");
const faded = nodeStyle({ ...bindCard.nodes.c_btn, fills: [{ color: "#e4262c", opacity: 0.5 }] }, null);
check(faded.backgroundColor === "color-mix(in srgb, var(--v-v_brand, rgb(228, 38, 44)) 50%, transparent)", "warna terikat yang tembus pandang tetap memakai variabel");
const light = variableStyle(bindCard);
const dark = variableStyle(bindCard, "m_gelap");
check(light["--v-v_brand"] === "#e4262c" && dark["--v-v_brand"] === "#ff6b6b" && dark["--v-v_gap"] === "8px", "variabel per mode: Terang dan Gelap memberi nilai masing-masing");
check(dark["--v-v_body-family"] === '"Inter"' && dark["--v-v_body-size"] === "15px" && dark["--v-v_body-weight"] === "500", "variabel huruf menjadi keluarga, ukuran, dan tebal huruf");
const halfDark = runCommand(bindCard, { name: "variable.create", params: { id: "v_only", name: "Warna/Satu", kind: "color", values: { m_terang: "#111111" } } }).doc;
check(variableStyle(halfDark, "m_gelap")["--v-v_only"] === "#111111", "nilai yang kosong di sebuah mode memakai nilai mode pertama");

// ---------- D-4: checking documents with copies, variants and variables ----------

const oldFile = JSON.parse(JSON.stringify(placed));
delete oldFile.modes;
delete oldFile.variables;
const opened = validateDocument(oldFile);
check(same(opened.modes, [{ id: "m_terang", name: "Terang" }]) && same(opened.variables, {}), "berkas dari D-1 sampai D-3 (tanpa variabel) tetap terbuka, dengan mode Terang");
const brokenBy = (mutate) => {
  const copy = JSON.parse(JSON.stringify(bindCard));
  mutate(copy);
  return refusal(() => validateDocument(copy));
};
check(/komponen/.test(brokenBy((d) => (d.nodes.i_one.componentId = "n_hilang"))), "salinan yang komponennya hilang ditolak");
check(/sumber/.test(brokenBy((d) => (d.nodes[d.nodes.i_one.children[0]].source = "n_hilang"))), "lapisan salinan yang sumbernya hilang ditolak");
check(/variabel/.test(brokenBy((d) => (d.nodes.c_btn.bindings["fills.0"] = "v_hilang"))), "ikatan ke variabel yang hilang ditolak");
check(/mode/.test(brokenBy((d) => (d.nodes.s_home.mode = "m_hilang"))), "layar dengan mode yang hilang ditolak");
check(/jenis/.test(brokenBy((d) => (d.variables.v_gap.kind = "suara"))), "variabel berjenis aneh ditolak");
check(/hanya berisi komponen/.test(brokenBy((d) => {
  d.nodes.c_btn.type = "componentSet";
  d.nodes.c_btn.componentId = undefined;
})), "kumpulan varian yang berisi selain komponen ditolak");

// ---------- D-5: prototype links: what a click (or a wait) does, and where a page starts ----------

const proto = runCommand(placed, create("screen", kitPage, { name: "Keranjang", x: 460 }, "s_cart")).doc;
const go = (id, interactions) => update(id, { interactions });
const toCart = { trigger: "click", action: "navigate", target: "s_cart", transition: "slide-left", duration: 300 };
const linked = runCommand(proto, go("i_one", [toCart])).doc;
check(same(linked.nodes.i_one.interactions, [toCart]), "klik pada salinan tombol: pindah ke layar Keranjang dengan geser ke kiri");
check(refusal(() => validateDocument(linked)) === "", "dokumen dengan sambungan lolos pemeriksaan");
check(/bukan layar/.test(refusal(() => runCommand(proto, go("i_one", [{ ...toCart, target: "c_btn_label" }])))), "tujuan yang bukan layar ditolak");
check(/tidak ada/.test(refusal(() => runCommand(proto, go("i_one", [{ ...toCart, target: "s_hilang" }])))), "tujuan yang tidak ada ditolak");
check(/transition/.test(refusal(() => runCommand(proto, go("i_one", [{ ...toCart, transition: "meledak" }])))), "transisi yang tidak dikenal ditolak");
const waitThenGo = { trigger: "after-delay", delay: 1500, action: "navigate", target: "s_cart", transition: "fade", duration: 300 };
check(/hanya untuk layar/.test(refusal(() => runCommand(proto, go("i_one", [waitThenGo])))), "pindah setelah jeda hanya untuk layar");
const splash = runCommand(proto, go("s_home", [waitThenGo])).doc;
check(splash.nodes.s_home.interactions[0].delay === 1500, "layar pembuka: pindah sendiri setelah 1,5 detik");
check(/satu/.test(refusal(() => runCommand(proto, go("i_one", [toCart, { ...toCart, target: "s_home" }])))), "dua interaksi klik pada satu lapisan ditolak");
check(/target/.test(refusal(() => runCommand(proto, go("i_one", [{ trigger: "click", action: "navigate", transition: "instant", duration: 0 }])))), "pindah layar tanpa tujuan ditolak");
const backLink = runCommand(proto, go("c_btn_icon", [{ trigger: "click", action: "back", transition: "slide-right", duration: 250 }])).doc;
check(backLink.nodes[backLink.nodes.i_two.children[0]].interactions?.[0]?.action === "back", "interaksi di komponen ikut ke salinannya (ikon menjadi tombol kembali)");
const startsAtCart = runCommand(linked, update(kitPage, { flowStart: "s_cart" })).doc;
check(startsAtCart.nodes[kitPage].flowStart === "s_cart", "halaman bisa punya layar awal");
check(/bukan layar/.test(refusal(() => runCommand(linked, update(kitPage, { flowStart: "c_btn" })))), "layar awal harus layar di halaman itu");
const cartGone = runCommand(startsAtCart, { name: "node.delete", params: { id: "s_cart" } }).doc;
check(refusal(() => validateDocument(cartGone)) === "", "menghapus layar tujuan tidak merusak dokumen (sambungannya hanya putus)");
check(refusal(() => runCommand(cartGone, update("i_one", { name: "Tombol beli" }))) === "", "lapisan dengan sambungan putus tetap bisa diubah (misalnya diganti nama)");

// ---------- D-5: BWA's own motion library: presets become Web Animations keyframes ----------

const EXPO_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const fadeUp = motionPlan("enter", { preset: "fade-up", duration: 400, delay: 100 }, { reducedMotion: false });
check(
  same(fadeUp, {
    keyframes: [{ opacity: 0, transform: "translateY(16px)" }, { opacity: 1, transform: "none" }],
    options: { duration: 400, delay: 100, easing: EXPO_OUT, fill: "both", iterations: 1 },
  }),
  "muncul fade-up: dari bawah 16 px dan transparan, 400 ms setelah jeda 100 ms, kurva ease-out",
);
check(same(motionPlan("enter", { preset: "scale-in", duration: 300, delay: 0 }, { reducedMotion: false }).keyframes, [{ opacity: 0, transform: "scale(0.92)" }, { opacity: 1, transform: "none" }]), "muncul scale-in: membesar dari 92%");
check(same(motionPlan("enter", { preset: "slide-left", duration: 300, delay: 0 }, { reducedMotion: false }).keyframes[0], { opacity: 0, transform: "translateX(24px)" }), "muncul slide-left: datang dari kanan");
check(same(motionPlan("enter", { preset: "blur-in", duration: 300, delay: 0 }, { reducedMotion: false }).keyframes, [{ opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "none" }]), "muncul blur-in: dari buram");
check(same(motionPlan("hover", { preset: "lift", duration: 200, delay: 0 }, { reducedMotion: false }).keyframes, [{ transform: "none" }, { transform: "translateY(-4px)" }]), "hover lift: naik 4 px");
check(same(motionPlan("hover", { preset: "dim", duration: 200, delay: 0 }, { reducedMotion: false }).keyframes, [{ opacity: 1 }, { opacity: 0.7 }]), "hover dim: meredup ke 70%");
check(same(motionPlan("scroll", { preset: "reveal-up", duration: 500, delay: 0 }, { reducedMotion: false }).keyframes[0], { opacity: 0, transform: "translateY(24px)" }), "saat digulir reveal-up: naik 24 px ketika masuk layar");
check(motionPlan("enter", { preset: "fade", duration: 300, delay: 0, easing: "spring" }, { reducedMotion: false }).options.easing === "cubic-bezier(0.34, 1.56, 0.64, 1)", "kurva pegas (spring) sedikit melewati lalu kembali");
check(motionPlan("enter", { preset: "fade", duration: 300, delay: 0, easing: "linear" }, { reducedMotion: false }).options.easing === "linear", "kurva linear");
const letters = motionPlan("text", { preset: "letters", duration: 300, delay: 0 }, { reducedMotion: false });
check(letters.stagger === 30 && same(letters.keyframes, [{ opacity: 0, transform: "translateY(0.4em)" }, { opacity: 1, transform: "none" }]), "efek teks per huruf: tiap huruf naik, 30 ms setelah huruf sebelumnya");
check(motionPlan("text", { preset: "words", duration: 300, delay: 0 }, { reducedMotion: false }).stagger === 80, "efek teks per kata: 80 ms antarkata");
const typing = motionPlan("text", { preset: "typewriter", duration: 300, delay: 0 }, { reducedMotion: false });
check(typing.options.easing === "steps(1, end)" && typing.stagger === 45 && same(typing.keyframes, [{ opacity: 0 }, { opacity: 1 }]), "mesin tik: huruf muncul satu per satu tanpa memudar, 45 ms per huruf");
check(same(textPieces("Halo kak", "letters"), ["H", "a", "l", "o", " ", "k", "a", "k"]) && same(textPieces("Halo kak  Sari", "words"), ["Halo", " ", "kak", "  ", "Sari"]), "teks dipecah per huruf atau per kata, spasi tetap");
const loop = motionPlan("loop", { preset: "gradient", duration: 6000, delay: 0 }, { reducedMotion: false });
check(loop.options.iterations === Infinity && same(loop.keyframes.map((k) => k.backgroundPosition), ["0% 50%", "100% 50%", "0% 50%"]), "gradien bergerak: bergeser pelan bolak-balik tanpa henti");
check(["enter", "hover", "scroll", "text", "loop"].every((slot) => motionPlan(slot, { preset: slot === "loop" ? "gradient" : "fade", duration: 300, delay: 0 }, { reducedMotion: true }) === null), "Windows meminta kurangi gerak: tidak ada animasi sama sekali");
check(motionPlan("enter", { preset: "terbang", duration: 300, delay: 0 }, { reducedMotion: false }) === null && motionPlan("enter", { preset: "fade", duration: 0, delay: 0 }, { reducedMotion: false }) === null, "preset tak dikenal atau durasi 0: tidak ada animasi");
const gradientCard = { ...placed.nodes.c_btn, fills: [{ color: "#e4262c", opacity: 1 }, { color: "#f59e0b", opacity: 1 }], motion: { loop: { preset: "gradient", duration: 6000, delay: 0 } } };
const gradientStyle = nodeStyle(gradientCard, null);
check(gradientStyle.backgroundImage === "linear-gradient(120deg, rgb(228, 38, 44), rgb(245, 158, 11))" && gradientStyle.backgroundSize === "200% 200%" && !gradientStyle.backgroundColor, "gradien bergerak: warna-warna isi menjadi satu gradien selebar dua kali");
check(refusal(() => runCommand(placed, update("c_btn", { motion: { loop: { preset: "gradient", duration: 6000, delay: 0, easing: "linear" } } }))) === "", "gerak berulang (gradien) dan kurva tersimpan di lapisan");
check(/easing/.test(refusal(() => runCommand(placed, update("c_btn", { motion: { enter: { preset: "fade", duration: 300, delay: 0, easing: "melompat" } } })))), "kurva yang tidak dikenal ditolak");

// ---------- D-5: Play: which screen shows, what a click or a wait does, and the arrows on the canvas ----------

const playDoc = runAll(linked, [
  create("rect", "s_cart", { name: "Tombol kembali", x: 16, y: 16, width: 40, height: 40 }, "r_back"),
  go("r_back", [{ trigger: "click", action: "back", transition: "instant", duration: 0 }]),
]).doc;
const firstState = playStart(playDoc, kitPage);
check(firstState.screen === "s_home" && same(firstState.history, []) && firstState.transition === null, "Putar mulai dari layar pertama halaman bila belum ada layar awal");
check(playStart(runCommand(playDoc, update(kitPage, { flowStart: "s_cart" })).doc, kitPage).screen === "s_cart", "Putar mulai dari layar awal halaman");
check(playStart(playDoc, kitPage, "s_cart").screen === "s_cart", "Putar bisa mulai dari layar yang sedang dipilih");
check(playStart(cartGone, kitPage).screen === "s_home", "layar awal yang sudah dihapus: mulai dari layar pertama");
const atCart = playClick(playDoc, firstState, labelId(playDoc, "i_one"));
check(atCart.screen === "s_cart" && same(atCart.history.map((h) => h.screen), ["s_home"]) && same(atCart.transition, { kind: "slide-left", duration: 300, back: false }), "klik teks di dalam tombol: interaksi tombolnya yang berlaku, pindah ke Keranjang dengan geser ke kiri");
check(playClick(playDoc, firstState, "i_two") === firstState, "klik lapisan tanpa interaksi: tidak terjadi apa-apa");
const backHome = playClick(playDoc, atCart, "r_back");
check(backHome.screen === "s_home" && same(backHome.history, []) && same(backHome.transition, { kind: "slide-right", duration: 300, back: true }), "kembali: ke layar sebelumnya dengan transisi kedatangan yang dibalik");
check(playClick(playDoc, playStart(playDoc, kitPage, "s_cart"), "r_back") !== undefined && playClick(playDoc, playStart(playDoc, kitPage, "s_cart"), "r_back").screen === "s_cart", "kembali tanpa riwayat: tetap di layar itu");
const brokenStart = playStart(cartGone, kitPage);
check(playClick(cartGone, brokenStart, "i_one") === brokenStart, "sambungan yang tujuannya dihapus: klik diabaikan");
const waited = playWait(splash, playStart(splash, kitPage));
check(waited?.delay === 1500 && waited.next.screen === "s_cart" && waited.next.transition.kind === "fade", "layar pembuka: setelah 1,5 detik pindah dengan memudar");
check(playWait(splash, playStart(splash, kitPage, "s_cart")) === null, "layar tanpa jeda: tidak pindah sendiri");
const arrows = prototypeLinks(playDoc, kitPage);
check(arrows.some((a) => a.from === "i_one" && a.screen === "s_home" && a.to === "s_cart" && !a.broken) && arrows.some((a) => a.from === "r_back" && a.to === null), "panah prototipe: dari tombol ke layar tujuan; tombol kembali tanpa tujuan tetap");
check(prototypeLinks(cartGone, kitPage).some((a) => a.from === "i_one" && a.broken), "panah ke layar yang dihapus ditandai putus");

// ---------- D-6: design_write_screen: a whole screen as one JSON tree, from the AI, becomes commands ----------

const aiKit = runCommand(typed, { name: "variable.create", params: { id: "v_utama", name: "Warna/Utama", kind: "color", value: "#e4262c" } }).doc;
const loginTree = {
  type: "screen",
  name: "Masuk",
  fills: [{ color: "#ffffff", opacity: 1 }],
  layout: { mode: "column", gap: 16, padding: [24, 24, 24, 24], align: "stretch", justify: "start", wrap: false },
  children: [
    { type: "text", name: "Judul", text: { content: "Masuk ke Kantin", fontSize: 26, fontWeight: 700 }, bind: { "text.color": "Warna/Utama" } },
    { type: "rect", name: "Kolom nomor HP", height: 52, sizing: { horizontal: "fill", vertical: "fixed" }, radius: 12 },
    { type: "instance", component: "Tombol", variant: { Jenis: "Sekunder" }, name: "Tombol masuk", set: { Label: { text: { content: "Masuk" } } } },
    { type: "instance", component: "c_btn", name: "Tombol daftar", interactions: [{ trigger: "click", action: "navigate", target: "Beranda", transition: "slide-left", duration: 300 }] },
  ],
};
const written = writeScreen(aiKit, loginTree);
const login = written.doc.nodes[written.rootId];
check(login?.type === "screen" && login.name === "Masuk" && login.width === 390 && login.height === 844 && login.parent === kitPage, "pohon layar: layar HP baru (390 × 844) di halaman");
check(login.x === Math.max(...aiKit.nodes[kitPage].children.map((c) => aiKit.nodes[c].x + aiKit.nodes[c].width)) + 80, "layar baru ditaruh 80 px di kanan layar yang sudah ada");
const loginKids = login.children.map((c) => written.doc.nodes[c]);
check(same(loginKids.map((n) => n.name), ["Judul", "Kolom nomor HP", "Tombol masuk", "Tombol daftar"]) && loginKids[0].text.content === "Masuk ke Kantin" && loginKids[0].text.fontSize === 26, "isi layar dibuat sesuai urutan, dengan teks dan ukurannya");
check(loginKids[0].bindings["text.color"] === "v_utama", "warna teks diikat ke variabel lewat namanya");
check(loginKids[2].componentId === "c_btn2" && textOf(written.doc, loginKids[2].id) === "Masuk" && written.doc.nodes[labelId(written.doc, loginKids[2].id)].overrides.includes("text.content"), "salinan komponen lewat nama kumpulan + varian, teks labelnya diubah lewat nama lapisan");
check(loginKids[3].interactions[0].target === "s_home", "sambungan ke layar lewat nama layarnya");
check(refusal(() => validateDocument(written.doc)) === "", "hasil pohon lolos pemeriksaan dokumen");
check(same(runAll(aiKit, written.commands).doc, written.doc), "perintah dari pohon menghasilkan dokumen yang sama persis lagi (aman dijalankan ulang di server)");
const rewritten = writeScreen(written.doc, { type: "screen", name: "Masuk", children: [{ type: "text", name: "Sapaan", text: { content: "Halo lagi" } }] }, { replace: written.rootId });
check(rewritten.rootId === written.rootId && same(rewritten.doc.nodes[written.rootId].children.map((c) => rewritten.doc.nodes[c].name), ["Sapaan"]), "menulis ulang layar: id tetap, isinya diganti (sambungan ke layar ini tidak putus)");
check(/children\[2\].*komponen "Tombolku" tidak ada.*Tombol/.test(refusal(() => writeScreen(aiKit, { ...loginTree, children: [loginTree.children[0], loginTree.children[1], { type: "instance", component: "Tombolku" }] }))), "komponen yang tidak ada: pesan menyebut letaknya dan komponen yang ada");
check(/lapisan "Lable" tidak ada.*Label/.test(refusal(() => writeScreen(aiKit, { type: "screen", children: [{ type: "instance", component: "c_btn", set: { Lable: { text: { content: "x" } } } }] }))), "nama lapisan salinan yang salah: pesan menyebut lapisan yang ada");
check(/children\[0\].*fontSize/.test(refusal(() => writeScreen(aiKit, { type: "screen", children: [{ type: "text", text: { fontSize: -3 } }] }))), "nilai yang salah: pesan menyebut letak dan propertinya");
check(/layar, bingkai, atau komponen/.test(refusal(() => writeScreen(aiKit, { type: "text", text: { content: "x" } }))), "akar pohon harus layar, bingkai, atau komponen");
check(/Warna\/Hilang/.test(refusal(() => writeScreen(aiKit, { type: "screen", children: [{ type: "rect", fills: [{ color: "#000000", opacity: 1 }], bind: { "fills.0": "Warna/Hilang" } }] }))), "variabel yang tidak ada ditolak dengan namanya");

// ---------- D-6: what the AI is told: the design in words, and each job's instructions ----------

const described = describeDesign(written.doc);
check(/Masuk.*390 × 844/.test(described) && /Beranda/.test(described), "ringkasan desain: layar beserta ukurannya");
check(/Tombol.*kumpulan varian.*Jenis: Utama, Sekunder/.test(described), "ringkasan desain: kumpulan varian dengan nilai variannya");
check(/Warna\/Utama.*warna.*#e4262c/.test(described), "ringkasan desain: variabel dengan nilainya");
const inspected = inspectNode(written.doc, written.rootId);
check(/Tombol masuk.*salinan "Tombol sekunder".*Jenis=Sekunder/.test(inspected) && /Label.*"Masuk".*diubah di salinan/.test(inspected), "isi layar untuk AI: salinan, variannya, dan teks yang diubah");
check(/Judul.*text\.color=Warna\/Utama/.test(inspected) && /Tombol daftar.*klik → "Beranda"/.test(inspected), "isi layar untuk AI: ikatan variabel dan sambungan klik, dengan nama");
const kantin = { id: "p_kantin", name: "Kasir kantin", prompt: "Aplikasi kasir kantin sekolah", brief: null, idea: { title: "Kasir Kantin", summary: "Kasir untuk kantin sekolah." }, topology: null, design: { kind: "app" } };
const systemTask = designSystemJob(kantin, { summary: described, wishes: "warna hijau segar, kesan ramah", references: "" });
check(systemTask.system.includes("BWA agent: design") && /design_write_screen/.test(systemTask.system) && /variable\.create/.test(systemTask.system) && /Sistem desain/.test(systemTask.system), "pekerjaan sistem desain: alat desain, variabel, dan halaman Sistem desain");
check(/warna hijau segar/.test(systemTask.user) && /Kasir Kantin/.test(systemTask.user) && /390/.test(systemTask.system), "keinginan pengguna dan proyeknya ikut; aplikasi memakai layar HP 390 px");
check(/1440/.test(designSystemJob({ ...kantin, design: { kind: "website" } }, { summary: described, wishes: "", references: "" }).system), "desain website memakai layar desktop 1440 px");
check(/44/.test(systemTask.system) && /contrast/i.test(systemTask.system) && /one main action/i.test(systemTask.system) && /design_guide/.test(systemTask.system), "aturan dari keempat sumber: target sentuh 44 px, kontras, satu aksi utama, dan alat referensi desain");
const listTask = screenListJob(kantin, { summary: described, references: "" });
check(/JSON/.test(listTask.system) && !/design_write_screen/.test(listTask.system), "usulan daftar layar: jawaban JSON, tanpa menulis desain");
check(same(normalizeScreenList('```json\n[{"name":"Beranda","purpose":"Ringkasan hari ini"},{"name":"beranda","purpose":"dobel"},{"name":"Riwayat","purpose":"Penjualan lalu"}]\n```'), [{ name: "Beranda", purpose: "Ringkasan hari ini" }, { name: "Riwayat", purpose: "Penjualan lalu" }]), "daftar layar dari AI dibaca: pembungkus kode dibuang, nama ganda dibuang");
check(refusal(() => normalizeScreenList("maaf saya tidak bisa")) !== "", "jawaban yang bukan daftar layar ditolak");
const screensTask = designScreensJob(kantin, { summary: described, screens: [{ name: "Riwayat", purpose: "Penjualan lalu" }], references: "" });
check(/Riwayat.*Penjualan lalu/.test(screensTask.user) && /components/i.test(screensTask.system) && /variables/i.test(screensTask.system), "pekerjaan membuat layar: layar yang dicentang, memakai komponen dan variabel yang ada");
const reviseTask = designReviseJob(kantin, { summary: described, requests: [{ request: "Perbesar judulnya", selection: [{ id: loginKids[0].id, name: "Judul", type: "text", screen: "Masuk" }] }, { request: "Tambah tombol lupa sandi", selection: [] }], references: "" });
check(/1\. Perbesar judulnya/.test(reviseTask.user) && new RegExp(`Judul.*${loginKids[0].id}.*Masuk`).test(reviseTask.user) && /2\. Tambah tombol lupa sandi/.test(reviseTask.user), "pekerjaan revisi: setiap permintaan bernomor, dengan lapisan yang dipilih");
check(/only what the requests ask/i.test(reviseTask.system), "revisi hanya mengubah yang diminta");
const reviewTask = designReviewJob(kantin, { summary: described, findings: [{ rule: "contrast", nodeId: loginKids[0].id, message: "Kontras 2,1:1" }] });
check(/Kontras 2,1:1/.test(reviewTask.user) && /do not change/i.test(reviewTask.system), "tinjauan AI: membaca temuan audit, tanpa mengubah desain");

// ---------- D-6: Audit desain: BWA's own checks (contrast, touch targets, text size, line length) ----------

check(Math.abs(contrastRatio("#000000", "#ffffff") - 21) < 0.01 && Math.abs(contrastRatio("#777777", "#ffffff") - 4.48) < 0.01, "rasio kontras WCAG: hitam/putih 21:1, #777 di atas putih 4,48:1");
const auditStart = createDocument("Audit");
const auditPage = auditStart.pages[0];
const auditDoc = runAll(auditStart, [
  create("screen", auditPage, { name: "HP", fills: [{ color: "#ffffff", opacity: 1 }] }, "a_phone"),
  create("text", "a_phone", { name: "Redup", x: 16, y: 16, text: { content: "Teks abu-abu muda", fontSize: 16, color: "#aaaaaa" } }, "a_faint"),
  create("text", "a_phone", { name: "Besar", x: 16, y: 60, text: { content: "Judul besar", fontSize: 24, color: "#888888" } }, "a_big"),
  create("text", "a_phone", { name: "Sedang", x: 16, y: 100, text: { content: "Isi sedang", fontSize: 16, color: "#888888" } }, "a_mid"),
  create("frame", "a_phone", { name: "Kartu gelap", x: 16, y: 140, width: 200, height: 80, fills: [{ color: "#1d1d1f", opacity: 1 }] }, "a_card"),
  create("text", "a_card", { name: "Putih di kartu", x: 8, y: 8, text: { content: "Terbaca", fontSize: 14, color: "#ffffff" } }, "a_onCard"),
  create("frame", "a_phone", { name: "Tombol kecil", x: 16, y: 240, width: 120, height: 32, fills: [{ color: "#e4262c", opacity: 1 }], interactions: [{ trigger: "click", action: "back", transition: "instant", duration: 0 }] }, "a_tap"),
  create("text", "a_phone", { name: "Catatan kaki", x: 16, y: 290, text: { content: "Syarat berlaku", fontSize: 10, color: "#1d1d1f" } }, "a_tiny"),
  create("text", "a_phone", { name: "Tersembunyi", x: 16, y: 310, visible: false, text: { content: "x", fontSize: 8, color: "#eeeeee" } }, "a_hidden"),
  create("screen", auditPage, { name: "Desktop", x: 500, width: 1440, height: 900, fills: [{ color: "#ffffff", opacity: 1 }] }, "a_desk"),
  create("frame", "a_desk", { name: "Tombol kecil", x: 40, y: 40, width: 120, height: 32, interactions: [{ trigger: "click", action: "back", transition: "instant", duration: 0 }] }, "a_deskTap"),
  create("text", "a_desk", { name: "Paragraf lebar", x: 40, y: 100, width: 800, sizing: { horizontal: "fixed", vertical: "hug" }, text: { content: "Kantin sekolah menyediakan makanan sehat setiap hari. ".repeat(4), fontSize: 16, color: "#1d1d1f" } }, "a_wide"),
  create("text", "a_desk", { name: "Paragraf sempit", x: 40, y: 300, width: 320, sizing: { horizontal: "fixed", vertical: "hug" }, text: { content: "Kantin sekolah menyediakan makanan sehat setiap hari. ".repeat(4), fontSize: 16, color: "#1d1d1f" } }, "a_narrow"),
]).doc;
const found = auditDesign(auditDoc);
const ruleOn = (id) => found.filter((f) => f.nodeId === id).map((f) => f.rule);
check(same(ruleOn("a_faint"), ["contrast"]) && /2,3:1.*4,5:1/.test(found.find((f) => f.nodeId === "a_faint").message), "teks abu-abu muda di atas putih: kontras 2,3:1, butuh 4,5:1");
check(ruleOn("a_big").length === 0 && same(ruleOn("a_mid"), ["contrast"]), "teks besar (24 px) cukup 3:1; warna yang sama di 16 px kurang");
check(ruleOn("a_onCard").length === 0, "teks putih di atas kartu gelap: latarnya kartu, bukan layar");
check(same(ruleOn("a_tap"), ["target"]) && /44/.test(found.find((f) => f.nodeId === "a_tap").message), "tombol 120 × 32 di layar HP: target sentuh minimal 44 px");
check(ruleOn("a_deskTap").length === 0, "tombol yang sama di desktop cukup (minimal 24 px)");
check(same(ruleOn("a_tiny"), ["text-size"]) && ruleOn("a_hidden").length === 0, "huruf 10 px terlalu kecil; lapisan tersembunyi tidak diperiksa");
check(same(ruleOn("a_wide"), ["line-length"]) && ruleOn("a_narrow").length === 0, "paragraf 800 px berhuruf 16 px terlalu panjang per baris; 320 px pas");
check(auditDesign(auditDoc, { screen: "a_desk" }).every((f) => f.screenId === "a_desk"), "audit satu layar saja");
check(same(auditDesign(auditDoc, { screen: "a_desk", sizeOf: (id) => (id === "a_deskTap" ? { width: 120, height: 20 } : null) }).filter((f) => f.rule === "target").map((f) => f.nodeId), ["a_deskTap"]), "ukuran dari kanvas (hasil ukur browser) menang atas ukuran tersimpan");
const darkAudit = runAll(auditDoc, [
  { name: "variable.create", params: { id: "v_latar", name: "Warna/Latar", kind: "color", values: { m_terang: "#ffffff" } } },
  { name: "variable.create", params: { id: "v_teks", name: "Warna/Teks", kind: "color", value: "#1d1d1f" } },
  { name: "mode.create", params: { id: "m_gelap", name: "Gelap" } },
  { name: "variable.update", params: { id: "v_latar", values: { m_gelap: "#111111" } } },
  update("a_phone", { bindings: { "fills.0": "v_latar" } }),
  update("a_tiny", { text: { fontSize: 14 }, bindings: { "text.color": "v_teks" } }),
]).doc;
check(ruleOn.call(null, "a_tiny").length !== undefined && auditDesign(darkAudit, { screen: "a_phone" }).every((f) => f.nodeId !== "a_tiny"), "variabel di mode Terang: teks gelap di latar putih lolos");
check(auditDesign(runCommand(darkAudit, update("a_phone", { mode: "m_gelap" })).doc, { screen: "a_phone" }).some((f) => f.nodeId === "a_tiny" && f.rule === "contrast"), "layar yang sama di mode Gelap: teks yang lupa diberi warna gelap ketahuan");

// ---------- D-6: a screen as one HTML page (design_screenshot now, the website in D-7) ----------

const htmlDoc = runAll(written.doc, [
  create("text", written.rootId, { name: "Peringatan", text: { content: "<b>Halo & selamat</b>" } }, "h_warn"),
  create("icon", written.rootId, { name: "Ikon toko", icon: { name: "store" }, fills: [{ color: "#1f9d55", opacity: 1 }] }, "h_icon"),
  create("rect", written.rootId, { name: "Sembunyi", visible: false }, "h_hidden"),
  create("image", written.rootId, { name: "Foto", image: { src: "gambar/kue.png", fit: "cover" } }, "h_photo"),
]).doc;
const icons = [];
const page1 = screenHtml(htmlDoc, written.rootId, { assetUrl: (src) => `http://127.0.0.1:9/aset/${src}`, iconSvg: (name) => (icons.push(name), `<svg data-icon="${name}"></svg>`) });
check(page1.startsWith("<!doctype html>") && /<html lang="id">/.test(page1) && /<meta charset="utf-8">/.test(page1), "halaman HTML utuh berbahasa Indonesia");
const order = [...page1.matchAll(/data-node="([^"]+)"/g)].map((m) => m[1]);
check(order[0] === written.rootId && order.indexOf(loginKids[0].id) < order.indexOf(loginKids[1].id) && order.includes(loginKids[2].id), "setiap lapisan menjadi elemen bertanda data-node, berurutan seperti di desain");
check(page1.includes("&lt;b&gt;Halo &amp; selamat&lt;/b&gt;") && !page1.includes("<b>Halo"), "isi teks aman: tanda HTML di dalam teks tidak dijalankan");
check(/data-node="[^"]+" style="position: absolute; left: 0px; top: 0px;/.test(page1) && /background-color: rgb\(255, 255, 255\)/.test(page1), "layar di titik 0,0 halaman; gaya CSS ditulis dengan nama CSS biasa");
check(/--v-v_utama: #e4262c/.test(page1) && /color: var\(--v-v_utama, /.test(page1), "variabel ditulis di layar, teks yang terikat membacanya lewat var()");
check(icons.includes("store") && icons.includes("shopping-cart") && /data-icon="store"/.test(page1) && /color: rgb\(31, 157, 85\)/.test(page1), "ikon (juga di dalam salinan) menjadi SVG dengan warnanya");
check(/data-node="h_hidden" style="display: none;"/.test(page1) && /url\(&quot;http:\/\/127\.0\.0\.1:9\/aset\/gambar\/kue\.png&quot;\)/.test(page1), "lapisan tersembunyi tidak tampil; gambar dari alamat asetnya");
const darkHtml = screenHtml(runAll(htmlDoc, [{ name: "mode.create", params: { id: "m_gelap", name: "Gelap" } }, { name: "variable.update", params: { id: "v_utama", values: { m_gelap: "#ff8a8a" } } }, update(written.rootId, { mode: "m_gelap" })]).doc, written.rootId, {});
check(/--v-v_utama: #ff8a8a/.test(darkHtml) && !/--v-v_utama: #e4262c/.test(darkHtml), "layar bermode Gelap memakai nilai gelapnya");

// ---------- D-6: every place that names the design tools names all of them ----------

check(DESIGN_TOOLS.join(" ") === "design_inspect design_write_screen design_run_command design_screenshot design_guide design_audit", "daftar alat desain ada di satu tempat, enam alat");
const bridgeSource = fs.readFileSync("bridge/mcp-server.mjs", "utf8");
const bridgeInstructions = bridgeSource.slice(bridgeSource.indexOf("const INSTRUCTIONS"), bridgeSource.indexOf("const server = new McpServer"));
const jadiOtak = bridgeSource.slice(bridgeSource.indexOf('"jadi_otak"'), bridgeSource.indexOf('"kerjakan_task"'));
const allowedTools = fs.readFileSync("plugins/bwa/skills/start/SKILL.md", "utf8").split("\n").find((l) => l.startsWith("allowed-tools:")) ?? "";
const pendingDesignJob = chatViaBrain({ agent: "tasks", system: "s", user: "u", design: { projectId: "p_kantin" } }, 30).catch(() => {});
const designDelivery = await waitForJob("penguji-desain", 1);
const designClaim = designDelivery?.markdown ?? "";
failJob("penguji-desain", designDelivery?.id ?? "", "selesai diuji");
await pendingDesignJob;
check(/Perancang Desain/.test(designClaim), "pekerjaan desain di antrean otak bertanda Perancang Desain");
const designPlaces = {
  "instruksi jembatan MCP": (t) => bridgeInstructions.includes(t),
  "prompt jadi_otak": (t) => jadiOtak.includes(t),
  "pendaftaran alat di jembatan": (t) => bridgeSource.includes(`"${t}",`),
  "teks pekerjaan desain dari brainQueue": (t) => designClaim.includes(t),
  "allowed-tools di /bwa": (t) => allowedTools.includes(`mcp__bwa__${t}`),
  "instruksi pekerjaan desain": (t) => systemTask.system.includes(t),
};
for (const [place, has] of Object.entries(designPlaces)) {
  const missing = DESIGN_TOOLS.filter((t) => !has(t));
  check(missing.length === 0, `${place} menyebut semua alat desain${missing.length ? ` (kurang: ${missing.join(", ")})` : ""}`);
}
check(/Perancang Desain/.test(fs.readFileSync("src/lib/bridgeConfig.ts", "utf8")) && /Perancang Desain/.test(fs.readFileSync("plugins/bwa/codex/SKILL.md", "utf8")), "BRAIN_STARTER dan SKILL Codex mengenal pekerjaan desain");

// ---------- D-7: tasks that build a screen point at it, and the coding agent reads it (get_design_screen) ----------

const designed = screenList(written.doc);
check(designed.some((s) => s.id === written.rootId && s.name === "Masuk" && s.width === 390 && s.height === 844) && designed.some((s) => s.id === "s_home" && s.name === "Beranda"), "daftar layar desain: nama, id, dan ukurannya");
const planBrief = { name: "Kasir Kantin", oneLiner: "Kasir kantin sekolah", problem: "Antre lama", solution: "Kasir di HP", targetUsers: ["Penjual kantin"], platforms: ["Android"], coreValue: "Cepat", keyCapabilities: ["Catat penjualan"], monetization: "Gratis", techStack: ["Flutter"], mvpScope: "Penjualan harian", constraints: [] };
const planProject = { ...kantin, brief: planBrief, topology: { name: "Kasir", nodes: [{ id: "f_masuk", kind: "feature", label: "Masuk", description: "Masuk dengan nomor HP", parentId: null, priority: "must" }], links: [] }, phases: [], tasks: [], prd: null };
const planPrompt = tasksPrompt(planProject, { references: "", screens: designed });
check(/Design screens/.test(planPrompt.user) && planPrompt.user.includes(`Masuk (${written.rootId})`) && /"screens"/.test(planPrompt.system), "Agent 3 melihat daftar layar desain dan diminta menautkan task ke layarnya");
const planPromptPlain = tasksPrompt(planProject, { references: "", screens: [] });
check(!/Design screens/.test(planPromptPlain.user) && !/"screens"/.test(planPromptPlain.system), "tanpa desain, instruksi Agent 3 tidak berubah");
const plan = normalizePlan(
  {
    phases: [{ id: "P1", name: "MVP" }],
    tasks: [
      { id: "T1", title: "Bangun layar masuk", phaseId: "P1", type: "frontend", screens: [written.rootId, "beranda", "Hilang", written.rootId] },
      { id: "T2", title: "Siapkan basis data", phaseId: "P1", type: "database" },
    ],
  },
  planProject.topology,
  designed,
);
check(same(plan.tasks[0].screens, [{ id: written.rootId, name: "Masuk" }, { id: "s_home", name: "Beranda" }]), "task ditautkan ke layar lewat id atau nama; yang tidak ada dan yang dobel dibuang");
check(same(plan.tasks[1].screens, []), "task tanpa layar: daftar kosong");
const plannedProject = { ...planProject, phases: plan.phases, tasks: plan.tasks };
const taskMd = taskMarkdown(plannedProject, plan.tasks[0]);
check(/### Design screens/.test(taskMd) && taskMd.includes(written.rootId) && /get_design_screen/.test(taskMd), "task untuk agent coding menyebut layarnya dan cara membacanya (get_design_screen)");
check(!/Design screens/.test(taskMarkdown(plannedProject, plan.tasks[1])), "task tanpa layar tidak menyebut desain");
const contextMd = contextMarkdown(plannedProject, designed);
check(/## Design/.test(contextMd) && /get_design_screen/.test(contextMd) && contextMd.includes(`Masuk (${written.rootId})`), "konteks proyek untuk agent coding menyebut desain dan layar-layarnya");
check(!/## Design/.test(contextMarkdown(plannedProject)), "proyek tanpa desain: konteksnya tidak berubah");

const forCode = designScreenMarkdown(htmlDoc, written.rootId, { picture: false });
check(/^# Screen "Masuk" \[[^\]]+\] · 390 × 844/.test(forCode), "get_design_screen: judulnya nama, id, dan ukuran layar");
check(/Beranda/.test(forCode.split("\n").slice(0, 4).join("\n")), "layar lain disebut di awal, untuk sambungan antarlayar");
check(/Warna\/Utama.*--v-v_utama.*#e4262c/.test(forCode), "token desain: nama variabel, nama CSS-nya, dan nilainya");
check(/Masuk ke Kantin/.test(forCode) && /```html[\s\S]*data-node[\s\S]*```/.test(forCode), "struktur lapisan dan HTML/CSS acuan");
check(/<!-- icon: store \(Lucide\) -->/.test(forCode) && !/<svg/.test(forCode), "ikon disebut namanya (Lucide), bukan SVG panjang");
check(/desktop app/i.test(forCode) && !/desktop app/i.test(designScreenMarkdown(htmlDoc, written.rootId, { picture: true })), "tanpa gambar, dijelaskan bahwa gambar hanya ada di aplikasi desktop");
check(/cut at 400 characters/.test(designScreenMarkdown(htmlDoc, written.rootId, { picture: false, maxHtml: 400 })), "HTML acuan yang terlalu panjang dipotong dengan catatan");
check(
  bridgeSource.includes('"get_design_screen",') && allowedTools.includes("mcp__bwa__get_design_screen") && /get_design_screen/.test(fs.readFileSync("plugins/bwa/codex/SKILL.md", "utf8")),
  "get_design_screen terdaftar di jembatan, allowed-tools /bwa, dan SKILL Codex",
);

// ---------- D-7: the design becomes website files, the same every time (pages, one CSS file, links, motion) ----------

const masuk = written.rootId;
const siteDoc = runAll(htmlDoc, [
  { name: "mode.create", params: { id: "m_gelap", name: "Gelap" } },
  { name: "variable.update", params: { id: "v_utama", values: { m_gelap: "#ff8a8a" } } },
  update(kitPage, { flowStart: "s_home" }),
  update("s_home", { fills: [{ color: "#ffffff", opacity: 1 }], interactions: [{ trigger: "after-delay", delay: 1500, action: "navigate", target: masuk, transition: "fade", duration: 300 }] }),
  update(masuk, { mode: "m_gelap" }),
  update(loginKids[0].id, { motion: { enter: { preset: "fade-up", duration: 400, delay: 0 }, text: { preset: "letters", duration: 300, delay: 0 } } }),
  update(loginKids[1].id, {
    fills: [{ color: "#e4262c", opacity: 1 }, { color: "#1f9d55", opacity: 1 }],
    motion: { hover: { preset: "lift", duration: 200, delay: 0 }, loop: { preset: "gradient", duration: 4000, delay: 0 } },
  }),
  update(loginKids[3].id, { interactions: [{ trigger: "click", action: "back", transition: "instant", duration: 0 }] }),
]).doc;
const siteIcons = [];
const webOut = designSite(siteDoc, { iconSvg: (name) => (siteIcons.push(name), `<svg data-icon="${name}"></svg>`) });
const fileOf = (p) => webOut.files.find((f) => f.path === p)?.content ?? "";
check(same(webOut.pages.map((p) => p.file), ["index.html", "masuk.html"]) && webOut.pages[0].screenId === "s_home", "setiap layar satu halaman; layar awal menjadi index.html, yang lain dinamai dari layarnya");
check(same(webOut.files.map((f) => f.path).sort(), ["css/desain.css", "index.html", "js/gerak.js", "masuk.html"]), "berkas website: halaman, satu CSS bersama, dan js/gerak.js karena ada gerak");
const masukHtml = fileOf("masuk.html");
check(masukHtml.startsWith("<!doctype html>") && /<html lang="id">/.test(masukHtml) && /<link rel="stylesheet" href="css\/desain.css">/.test(masukHtml) && /<script src="js\/gerak.js" defer><\/script>/.test(masukHtml), "halaman utuh: bahasa Indonesia, CSS bersama, dan skrip gerak");
check(/<h1 class="masuk__judul"[^>]*>Masuk ke Kantin<\/h1>/.test(masukHtml), "teks terbesar menjadi h1, kelasnya dari nama layar dan lapisan");
check(masukHtml.includes("&lt;b&gt;Halo &amp; selamat&lt;/b&gt;") && !masukHtml.includes("Sembunyi") && !/class="masuk__sembunyi/.test(masukHtml), "teks aman; lapisan tersembunyi tidak ditulis");
check(/<a class="masuk__tombol-daftar[^"]*" href="javascript:history\.back\(\)"/.test(masukHtml), "klik \"kembali\" menjadi tautan kembali");
check(/class="masuk__ikon-toko[^"]*" aria-hidden="true"><svg data-icon="store">/.test(masukHtml) && siteIcons.includes("shopping-cart"), "ikon menjadi SVG, juga di dalam salinan komponen");
check(/class="masuk__foto[^"]*" role="img" aria-label="Foto"/.test(masukHtml) && same(webOut.pictures, ["gambar/kue.png"]), "gambar berlabel, dan daftar gambar yang perlu disalin");
check(/class="masuk mode-gelap"/.test(masukHtml), "layar bermode Gelap memakai kelas modenya");
const gerakAttr = /class="masuk__judul"[^>]*data-gerak="([^"]+)"/.exec(masukHtml)?.[1] ?? "";
const gerak = gerakAttr ? JSON.parse(gerakAttr.replace(/&quot;/g, '"').replace(/&amp;/g, "&")) : [];
check(same(gerak.map((g) => g.slot), ["enter", "text"]) && same(gerak[0].keyframes, motionPlan("enter", { preset: "fade-up", duration: 400, delay: 0 }, { reducedMotion: false }).keyframes) && gerak[1].preset === "letters", "gerak lapisan ditulis di data-gerak, dengan keyframes yang sama persis dari pustaka gerak");
const indexHtml = fileOf("index.html");
check(/data-lanjut="masuk.html" data-jeda="1500"/.test(indexHtml), "layar pembuka yang pindah sendiri: tujuan dan jedanya untuk gerak.js");
const css = fileOf("css/desain.css");
check(/:root \{[^}]*--warna-utama: #e4262c;/.test(css) && /\.mode-gelap \{[^}]*--warna-utama: #ff8a8a;/.test(css), "variabel menjadi CSS custom properties bernama (--warna-utama), dengan mode Gelap");
check(/\.masuk__judul \{[^}]*color: var\(--warna-utama, /.test(css) && !/--v-v_utama/.test(css), "lapisan yang terikat variabel memakai nama variabelnya");
check(/\.masuk \{[^}]*position: relative;[^}]*margin: 0 auto;[^}]*max-width: 390px;[^}]*min-height: 844px;/.test(css) && !/\.masuk \{[^}]*position: absolute/.test(css), "layar menjadi halaman di tengah selebar desainnya, dan boleh memanjang");
check(/\.masuk__kolom-nomor-hp \{[^}]*background-size: 200% 200%/.test(css) && /@view-transition \{ navigation: auto; \}/.test(css), "gradien bergerak di CSS; transisi pudar antarhalaman lewat view transition");
const runtime = fileOf("js/gerak.js");
check(/prefers-reduced-motion: reduce/.test(runtime) && /IntersectionObserver/.test(runtime) && /data-lanjut/.test(runtime) && /pointerenter/.test(runtime), "gerak.js: menghormati kurangi gerak, saat digulir, pindah otomatis, dan hover");
check(
  /function settle\([^)]*\) \{[\s\S]*?setTimeout\([\s\S]*?\.finish\(\)/.test(runtime) && /settle\(anims,/.test(runtime) && /if \(g\.slot === "enter"\) settle\(\[animation\]/.test(runtime),
  "gerak.js: isi yang masuk dengan gerak tetap muncul walau jendela tidak menggambar (animasinya diselesaikan setelah waktunya)",
);
check(same(designSite(siteDoc, { iconSvg: (name) => `<svg data-icon="${name}"></svg>` }), webOut), "hasilnya sama persis setiap kali (pasti)");
check(!designSite(htmlDoc, {}).files.some((f) => f.path === "js/gerak.js"), "tanpa gerak dan tanpa pindah otomatis: tidak ada js/gerak.js");
check(webOut.fonts.length === 1 && webOut.fonts[0].family === "Inter" && [400, 700].every((w) => webOut.fonts[0].weights.includes(w)), "huruf yang dipakai beserta ketebalannya, untuk diunduh ke folder website");

const twinStart = createDocument("Kembar");
const twins = runAll(twinStart, [
  { name: "variable.create", params: { name: "Warna/Utama", kind: "color", value: "#e4262c" } },
  { name: "mode.create", params: { id: "m_gelap", name: "Gelap" } },
  create("screen", twinStart.pages[0], { name: "Beranda", width: 390 }, "t_one"),
  create("text", "t_one", { name: "Judul", x: 10, text: { content: "Satu" } }, "t_oneText"),
  create("screen", twinStart.pages[0], { name: "beranda", width: 1440 }, "t_two"),
  create("text", "t_two", { name: "Judul", x: 99, text: { content: "Dua" } }, "t_twoText"),
  create("screen", twinStart.pages[0], { name: "Mode gelap" }, "t_mode"),
  create("screen", twinStart.pages[0], { name: "CON" }, "t_con"),
]).doc;
const twinSite = designSite(twins);
const twinCss = twinSite.files.find((x) => x.path === "css/desain.css").content;
const ruleNames = [...twinCss.matchAll(/^\.([\w-]+) \{/gm)].map((m) => m[1]);
check(new Set(ruleNames).size === ruleNames.length, "layar bernama sama tidak berebut kelas CSS" + (new Set(ruleNames).size === ruleNames.length ? "" : " (dobel: " + ruleNames.filter((r, i) => ruleNames.indexOf(r) !== i).join(", ") + ")"));
check(!twinSite.pages.some((x) => /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(x.file)), "nama layar yang terlarang di Windows (CON) tidak jadi nama berkas");

// ---------- D-7: export a screen as SVG with real shapes and text (positions measured by the desktop app) ----------

const svgStart = createDocument("Ekspor");
const svgPage = svgStart.pages[0];
const svgDoc = runAll(svgStart, [
  { name: "variable.create", params: { id: "v_merah", name: "Warna/Merah", kind: "color", value: "#e4262c" } },
  { name: "mode.create", params: { id: "m_gelap", name: "Gelap" } },
  { name: "variable.update", params: { id: "v_merah", values: { m_gelap: "#ff8a8a" } } },
  create("screen", svgPage, { name: "Beranda", fills: [{ color: "#ffffff", opacity: 1 }] }, "x_scr"),
  create("rect", "x_scr", { name: "Kartu", x: 24, y: 24, width: 200, height: 80, radius: 12, fills: [{ color: "#000000", opacity: 1 }], bindings: { "fills.0": "v_merah" }, strokes: [{ color: "#1d1d1f", width: 2 }], shadows: [{ x: 0, y: 4, blur: 12, spread: 0, color: "#00000040" }] }, "x_card"),
  create("ellipse", "x_scr", { name: "Bulat", x: 240, y: 24, width: 60, height: 40, fills: [{ color: "#1f9d55", opacity: 1 }] }, "x_dot"),
  create("text", "x_scr", { name: "Sapaan", x: 24, y: 120, width: 300, sizing: { horizontal: "fixed", vertical: "hug" }, text: { content: "Halo & <dunia> kantin", fontSize: 18, fontWeight: 700, color: "#1d1d1f" } }, "x_text"),
  create("image", "x_scr", { name: "Foto", x: 24, y: 200, width: 120, height: 90, image: { src: "gambar/kue.png", fit: "cover" } }, "x_img"),
  create("icon", "x_scr", { name: "Ikon", x: 160, y: 200, width: 24, height: 24, icon: { name: "store" }, fills: [{ color: "#1f9d55", opacity: 1 }] }, "x_icon"),
  create("rect", "x_scr", { name: "Sembunyi", x: 0, y: 0, visible: false }, "x_hidden"),
  create("frame", "x_scr", { name: "Bingkai", x: 24, y: 320, width: 100, height: 50, opacity: 0.5, fills: [{ color: "#eeeeee", opacity: 1 }, { color: "#00000020", opacity: 1 }] }, "x_frame"),
  create("rect", "x_frame", { name: "Keluar", x: 60, y: 10, width: 100, height: 20, fills: [{ color: "#2563eb", opacity: 1 }] }, "x_out"),
]).doc;
const kotak = (x, y, width, height) => ({ x, y, width, height });
const measured = {
  boxes: { x_scr: kotak(0, 0, 390, 844), x_card: kotak(24, 24, 200, 80), x_dot: kotak(240, 24, 60, 40), x_text: kotak(24, 120, 300, 50), x_img: kotak(24, 200, 120, 90), x_icon: kotak(160, 200, 24, 24), x_frame: kotak(24, 320, 100, 50), x_out: kotak(84, 330, 100, 20) },
  lines: { x_text: [{ text: "Halo & <dunia>", x: 24, y: 139 }, { text: "kantin", x: 24, y: 164 }] },
};
const svg = screenSvg(svgDoc, "x_scr", measured, { imageHref: (src) => `data:image/png;base64,${src.length}`, iconSvg: (name) => `<svg viewBox="0 0 24 24" data-icon="${name}"><path d="M1 1h22"/></svg>` });
check(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844"'), "SVG selebar dan setinggi layar");
check(/<rect x="0" y="0" width="390" height="844" fill="#ffffff"/.test(svg), "latar layar menjadi kotak berwarna");
check(/<rect x="24" y="24" width="200" height="80" rx="12" fill="#e4262c"/.test(svg) && !/var\(/.test(svg), "warna dari variabel menjadi nilai nyata (aplikasi desain tidak mengenal variabel CSS)");
check(/<rect x="25" y="25" width="198" height="78" rx="11" fill="none" stroke="#1d1d1f" stroke-width="2"/.test(svg), "garis di dalam bentuk, seperti di kanvas");
check(/<filter id="[^"]+"[^>]*><feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.251"/.test(svg), "bayangan menjadi filter SVG");
check(/<ellipse cx="270" cy="44" rx="30" ry="20" fill="#1f9d55"/.test(svg), "elips menjadi elips");
check(/<text font-family="Inter, [^"]*" font-size="18" font-weight="700" fill="#1d1d1f"><tspan x="24" y="139">Halo &amp; &lt;dunia&gt;<\/tspan><tspan x="24" y="164">kantin<\/tspan><\/text>/.test(svg), "teks asli per baris, di posisi hasil ukur, dengan isinya aman");
check(/<image href="data:image\/png;base64,14" x="24" y="200" width="120" height="90" preserveAspectRatio="xMidYMid slice"/.test(svg), "gambar disematkan, menutupi kotaknya (cover)");
check(/<svg x="160" y="200" width="24" height="24" viewBox="0 0 24 24" data-icon="store" color="#1f9d55"/.test(svg), "ikon menjadi SVG bersarang di tempatnya, dengan warnanya");
check(!/Sembunyi/.test(svg) && (svg.match(/<rect /g) ?? []).length === 7, "lapisan tersembunyi tidak digambar");
check(/<g opacity="0.5" clip-path="url\(#[^)]+\)">/.test(svg) && /<clipPath id="[^"]+"><rect x="24" y="320" width="100" height="50"\/><\/clipPath>/.test(svg), "bingkai memotong isinya dan transparansinya ikut");
check(svg.indexOf('fill="#eeeeee"') < svg.indexOf('fill="#000000" fill-opacity="0.125"') && svg.indexOf('fill="#000000" fill-opacity="0.125"') < svg.indexOf('fill="#2563eb"'), "isi bertumpuk (yang terakhir di atas), lalu isi bingkai");
const darkSvg = screenSvg(runCommand(svgDoc, update("x_scr", { mode: "m_gelap" })).doc, "x_scr", measured, {});
check(/fill="#ff8a8a"/.test(darkSvg) && !/fill="#e4262c"/.test(darkSvg), "layar bermode Gelap memakai warna gelapnya");
const roundSvg = screenSvg(runCommand(svgDoc, update("x_img", { radius: 45 })).doc, "x_scr", measured, {});
const roundClip = /<clipPath id="([^"]+)"><rect x="24" y="200" width="120" height="90" rx="45"\/><\/clipPath>/.exec(roundSvg)?.[1];
check(!!roundClip && new RegExp(`<image [^>]*clip-path="url\\(#${roundClip}\\)"`).test(roundSvg), "gambar bersudut bulat ikut dipotong bulat di SVG");

// ---------- D-7: one PDF of every screen ----------

const pdfOf = async (w, h) => {
  const one = await PDFDocument.create();
  one.addPage([w, h]);
  return one.save();
};
const mergedPdf = await PDFDocument.load(await mergePdfs([await pdfOf(292.5, 633), await pdfOf(1080, 675)]));
check(mergedPdf.getPageCount() === 2 && same(mergedPdf.getPages().map((p) => [p.getWidth(), p.getHeight()]), [[292.5, 633], [1080, 675]]), "PDF semua layar: satu halaman per layar, ukurannya masing-masing");

// ---------- the desain\ folder inside a website folder belongs to BWADesain, not to the website ----------

const site = path.join(scratch, "situs");
fs.mkdirSync(path.join(site, "desain", "gambar"), { recursive: true });
fs.writeFileSync(path.join(site, "index.html"), "<h1>Halo</h1>");
fs.writeFileSync(path.join(site, "desain", "desain.json"), JSON.stringify(createDocument("Situs")));
fs.writeFileSync(path.join(site, "desain", "gambar", "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const designBefore = fs.readFileSync(path.join(site, "desain", "desain.json"), "utf8");
check(same(listFiles(site).map((f) => f.path), ["index.html"]), "daftar berkas website tidak menyebut desain\\");
for (const rel of ["desain/desain.json", "Desain/desain.json", "desain/gambar/logo.png", "./desain/baru.html"]) {
  const writing = refusal(() => writeFile(site, rel, "{}"));
  check(/BWADesain/.test(writing), `alat website tidak bisa menulis ${rel} ("${writing.slice(0, 80)}")`);
}
check(/BWADesain/.test(refusal(() => readFile(site, "desain/desain.json"))), "alat website tidak bisa membaca desain\\desain.json");
check(/BWADesain/.test(refusal(() => deleteFile(site, "desain/desain.json"))), "alat website tidak bisa menghapus desain\\desain.json");
const zipped = Object.keys(unzipSync(exportZip(site)));
check(!zipped.some((name) => name.toLowerCase().startsWith("desain")), `ekspor zip website tanpa desain\\ (${zipped.join(", ")})`);
const siteData = path.join(scratch, "data-situs");
snapshot(site, siteData, "Sebelum uji");
fs.writeFileSync(path.join(site, "baru.html"), "<p>baru</p>");
restoreVersion(site, siteData, 1);
check(!fs.existsSync(path.join(site, "baru.html")) && fs.readFileSync(path.join(site, "desain", "desain.json"), "utf8") === designBefore && fs.existsSync(path.join(site, "desain", "gambar", "logo.png")), "memulihkan versi website tidak menyentuh isi desain\\");

// ---------- the .bwadesain file: one zip to share a design ----------

const LOGO = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const withImage = runCommand(built, create("image", "n_card1", { name: "Logo", image: { src: "gambar/logo.png", fit: "contain" } }, "n_logo")).doc;
const packed = packDesign(withImage, { "logo.png": LOGO });
const unpacked = unpackDesign(packed);
check(same(unpacked.doc, withImage) && same([...unpacked.images["logo.png"]], [...LOGO]), "bungkus lalu buka .bwadesain: dokumen dan gambarnya kembali persis");
check(JSON.parse(strFromU8(unzipSync(packed)["manifest.json"])).format === "bwadesain", "berkas .bwadesain punya manifest dengan format bwadesain");
const zipOf = (entries) => zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));
const manifest = JSON.stringify({ format: "bwadesain", version: 1 });
const good = JSON.stringify(withImage);
const bundleRefusals = {
  "bukan zip": () => unpackDesign(strToU8("halo")),
  "tanpa manifest": () => unpackDesign(zipOf({ "desain.json": good, "gambar/logo.png": LOGO })),
  "format lain": () => unpackDesign(zipOf({ "manifest.json": JSON.stringify({ format: "figma" }), "desain.json": good })),
  "tanpa desain.json": () => unpackDesign(zipOf({ "manifest.json": manifest })),
  "desain.json bukan JSON": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": "{rusak" })),
  "dokumen tidak sah": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": JSON.stringify({ ...withImage, version: 9 }) })),
  "jalur keluar folder": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": good, "gambar/logo.png": LOGO, "gambar/../../luar.png": LOGO })),
  "berkas asing": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": good, "gambar/logo.png": LOGO, "skrip.js": "alert(1)" })),
  "gambar palsu": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": good, "gambar/logo.png": "bukan gambar" })),
  "gambar yang dirujuk tidak ada": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": good })),
  "bom zip": () => unpackDesign(zipOf({ "manifest.json": manifest, "desain.json": " ".repeat(60 * 1024 * 1024) })),
};
for (const [what, run] of Object.entries(bundleRefusals)) {
  const message = refusal(run);
  check(message !== "" && !/TypeError|Cannot read|invalid zip data/i.test(message), `.bwadesain ditolak: ${what}${message ? ` ("${message.slice(0, 90)}")` : ""}`);
}

// ---------- D-7: a design from someone else cannot reach other files, the internet, or the website's CSS ----------

const unsafeImage = (src) => runCommand(built, create("image", "n_card1", { name: "Logo", image: { src, fit: "cover" } }, "n_unsafe"));
for (const [what, src] of Object.entries({ "naik folder": "gambar/../../rahasia.png", "alamat internet": "https://contoh.test/x.png", "berkas lain di komputer": "C:/Users/guru/foto.png", "sisipan CSS": 'gambar/a.png") } body{display:none} x{a:url("' })) {
  check(/folder gambar/.test(refusal(() => unsafeImage(src))), `gambar dengan src tidak aman ditolak: ${what}`);
}
check(refusal(() => unsafeImage("")) === "" && refusal(() => unsafeImage("gambar/Foto kue-2.PNG")) === "", "gambar kosong dan gambar di folder gambar/ tetap boleh");
const cssBreak = 'A"; } body{display:none} y{b:"';
check(refusal(() => runCommand(built, create("text", "n_card1", { text: { content: "x", fontFamily: cssBreak } }))) !== "", "nama huruf berisi sisipan CSS ditolak");
check(refusal(() => runCommand(built, { name: "variable.create", params: { name: "Huruf/Jahat", kind: "font", value: { fontFamily: cssBreak, fontSize: 16, fontWeight: 400, lineHeight: 1.5, letterSpacing: 0 } } })) !== "", "nama huruf berisi sisipan CSS di variabel ditolak");
check(refusal(() => runCommand(built, create("text", "n_card1", { text: { content: "x", fontFamily: "Atkinson Hyperlegible Next" } }))) === "", "nama huruf biasa tetap boleh");
const badId = "x; } body{display:none} y{--z";
for (const [what, command] of Object.entries({
  lapisan: create("rect", "n_card1", {}, badId),
  variabel: { name: "variable.create", params: { id: badId, name: "Warna/Jahat", kind: "color", value: "#ffffff" } },
  mode: { name: "mode.create", params: { id: badId, name: "Jahat" } },
  salinan: { name: "node.duplicate", params: { id: "n_card1", ids: { n_card1: badId } } },
})) {
  check(/huruf, angka/.test(refusal(() => runCommand(built, command))), `id ${what} yang tidak aman ditolak perintahnya`);
}
const tampered = (change) => {
  const d = structuredClone(built);
  change(d);
  return refusal(() => validateDocument(d));
};
check(/huruf, angka/.test(tampered((d) => (d.variables[badId] = { id: badId, name: "A", kind: "color", values: { m_terang: "#ffffff" } }))), "dokumen dengan id variabel tidak aman ditolak saat dibuka");
check(/mode/.test(tampered((d) => d.modes.push({ id: badId, name: "G" }))), "dokumen dengan id mode tidak aman ditolak saat dibuka");
check(
  /huruf, angka/.test(
    tampered((d) => {
      const n = { ...d.nodes.n_card1, id: badId };
      const parent = d.nodes[n.parent];
      parent.children = parent.children.map((c) => (c === "n_card1" ? badId : c));
      delete d.nodes.n_card1;
      d.nodes[badId] = n;
      for (const c of n.children) d.nodes[c].parent = badId;
    }),
  ),
  "dokumen dengan id lapisan tidak aman ditolak saat dibuka",
);

// ---------- speed: a design of 20,000 objects ----------

/** 100 screens of 199 frames each, built directly (20,000 commands one by one would test the builder, not the commands). */
function bigDocument() {
  const big = createDocument("Desain besar");
  const pageId = big.pages[0];
  for (let s = 0; s < 100; s++) {
    const sid = `n_s${s}`;
    big.nodes[pageId].children.push(sid);
    big.nodes[sid] = { ...runCommand(big, create("screen", pageId, {}, "n_tmp")).doc.nodes.n_tmp, id: sid, children: [] };
    for (let c = 0; c < 199; c++) {
      const cid = `n_s${s}c${c}`;
      big.nodes[sid].children.push(cid);
      big.nodes[cid] = { ...big.nodes[sid], id: cid, type: "frame", name: `Objek ${c}`, parent: sid, children: [], width: 100, height: 40 };
    }
  }
  return big;
}
const big = bigDocument();
const count = Object.keys(big.nodes).length;
let started = performance.now();
validateDocument(big);
const validateMs = performance.now() - started;
check(count >= 20_000 && validateMs < 1000, `dokumen ${count} objek lolos pemeriksaan dalam ${validateMs.toFixed(0)} ms`);
/** Average milliseconds of one run of `make()` over `n` runs, after a few warm-up runs. */
const timed = (n, make) => {
  for (let i = 0; i < 5; i++) make(i);
  const t = performance.now();
  for (let i = 0; i < n; i++) make(i);
  return (performance.now() - t) / n;
};
const speeds = {
  "node.update": timed(50, (i) => runCommand(big, update(`n_s${i % 100}c5`, { width: 120 + i }))),
  "node.move (urutan)": timed(50, (i) => runCommand(big, move(`n_s${i % 100}c7`, `n_s${i % 100}`, 0))),
  "node.move (induk lain)": timed(50, (i) => runCommand(big, move(`n_s${i % 100}c9`, `n_s${(i + 1) % 100}c0`, 0))),
  "node.create": timed(50, (i) => runCommand(big, create("rect", `n_s${i % 100}`, { name: `Baru ${i}` }))),
  "node.delete": timed(50, (i) => runCommand(big, { name: "node.delete", params: { id: `n_s${i % 100}c3` } })),
  "node.duplicate": timed(50, (i) => runCommand(big, { name: "node.duplicate", params: { id: `n_s${i % 100}c4` } })),
};
const bigHistory = createHistory(big);
for (let i = 0; i < 20; i++) bigHistory.run(update(`n_s${i}c1`, { width: 150 + i }));
speeds["Ctrl+Z"] = timed(20, () => bigHistory.undo() || bigHistory.redo());
// The same design with a button component and 300 copies of it: changing the component reaches all of them.
let withCopies = runAll(big, [
  create("frame", big.pages[0], { name: "Tombol", x: -400, width: 120, height: 44 }, "n_bigbtn"),
  create("text", "n_bigbtn", { name: "Label" }, "n_bigbtn_label"),
  create("icon", "n_bigbtn", { name: "Ikon" }, "n_bigbtn_icon"),
  { name: "node.convert", params: { id: "n_bigbtn", to: "component" } },
]).doc;
for (let i = 0; i < 300; i++) withCopies = runCommand(withCopies, create("instance", `n_s${i % 100}`, { componentId: "n_bigbtn", x: i, y: 10 }, `n_bigcopy${i}`)).doc;
// Every command copies the 20,000-entry map first (D-1), which slows down with the whole computer; what keeping the
// copies in step adds on top is measured against a plain command at the same moment.
const plainMs = timed(20, (i) => runCommand(withCopies, update("n_s5c5", { width: 100 + i })));
const componentMs = timed(20, (i) => runCommand(withCopies, update("n_bigbtn_label", { text: { content: `Tombol ${i}` } })));
check(componentMs - plainMs < 8, `ubah komponen dengan 300 salinan: ${componentMs.toFixed(2)} ms, ${(componentMs - plainMs).toFixed(2)} ms lebih dari perintah biasa (batas tambahan 8 ms)`);
for (const [what, ms] of Object.entries(speeds)) check(ms < 16, `${what} pada ${count} objek: ${ms.toFixed(2)} ms per perintah (batas 16 ms)`);

// ---------- the design inside BWA (the part behind the window, on this computer): folders, saving, versions ----------

const serverData = path.join(scratch, "server-data");
const serverDocs = path.join(scratch, "Documents");
const PORT = Number(process.env.DESIGN_TEST_PORT || 3917);
const base = `http://127.0.0.1:${PORT}`;

/** Starts a private BWA server on the throwaway folders, runs `body`, and stops it. Called twice to test restarting. */
async function withServer(body, env = {}) {
  const { spawn } = await import("node:child_process");
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, PORT: String(PORT), BWA_DATA_DIR: serverData, BWA_DOCUMENTS_DIR: serverDocs, BWA_DESIGN_SAVE_MS: "300", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  let stopping = false;
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  server.once("exit", (code) => {
    if (!stopping) console.log(`\n✗ server BWA berhenti sendiri (kode ${code}). Log terakhir:\n${log.slice(-3000)}`);
  });
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await api("GET", "/health")).ok) break;
      } catch {}
      if (i > 80) throw new Error(`BWA server tidak menyala:\n${log}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    await body();
  } finally {
    stopping = true;
    server.kill();
    await new Promise((r) => (server.exitCode !== null ? r() : server.once("exit", r)));
  }
}
const api = async (method, p, payload) => {
  const res = await fetch(`${base}/api${p}`, { method, headers: { "Content-Type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const json = await res.json().catch(() => ({}));
  return res.ok ? json : { ...json, status: res.status };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const onDisk = (folder) => JSON.parse(fs.readFileSync(path.join(folder, "desain.json"), "utf8"));
const ids = {};

await withServer(async () => {
  // Folders per path: the app path, a website project, and a design on its own.
  const app = await api("POST", "/projects", { prompt: "Aplikasi kasir kantin" });
  ids.app = app.id;
  const appDesign = await api("POST", `/projects/${app.id}/design`, { kind: "app" });
  check(path.resolve(appDesign.design?.folder ?? "") === path.join(serverDocs, "BWA", "Aplikasi kasir kantin", "desain"), `jalur Aplikasi: desain di Documents\\BWA\\<nama>\\desain (${appDesign.design?.folder})`);
  check(fs.existsSync(path.join(appDesign.design.folder, "desain.json")) && fs.existsSync(path.join(appDesign.design.folder, "gambar")) && refusal(() => validateDocument(onDisk(appDesign.design.folder))) === "", "desain.json yang sah dan folder gambar dibuat");
  check((await api("POST", `/projects/${app.id}/design`, { kind: "app" })).design?.folder === appDesign.design.folder, "membuat desain dua kali tetap memakai folder yang sama");
  check((await api("GET", `/projects/${app.id}`)).stage === "design", "Desain dulu: proyek pindah ke tahap Desain, jadi membukanya lagi langsung ke kanvas");

  // "Desain dulu" on the Website path, also on the quick path where the website folder does not exist yet.
  const web = await api("POST", "/projects", { prompt: "Website kafe" });
  const webDesign = await api("POST", `/projects/${web.id}/design`, { kind: "website" });
  const site = await api("GET", `/projects/${web.id}/website`);
  check(
    !!site.website?.folder && path.resolve(webDesign.design?.folder ?? "") === path.join(site.website.folder, "desain"),
    "jalur Website: folder website dibuat bila belum ada, dan desainnya di desain\\ di dalamnya",
  );
  check((await api("GET", `/projects/${web.id}`)).stage === "design", "desain jalur Website: proyek di tahap Desain, bukan Website");
  const preview = await new Promise((resolve) => {
    const u = new URL(site.previewUrl);
    import("node:http").then(({ default: http }) =>
      http.get({ host: "127.0.0.1", port: u.port, path: "/desain/desain.json", headers: { Host: u.host } }, (res) => resolve(res.statusCode)).on("error", () => resolve(0)),
    );
  });
  check(preview === 404, `pratinjau website tidak menyajikan desain\\desain.json (${preview})`);

  const solo = await api("POST", "/projects", { prompt: "Desain aplikasi absensi" });
  ids.solo = solo.id;
  const soloDesign = await api("POST", `/projects/${solo.id}/design`, { kind: "solo" });
  check(path.resolve(soloDesign.design?.folder ?? "") === path.join(serverDocs, "BWA", "Desain", "Desain aplikasi absensi", "desain"), "desain saja: di Documents\\BWA\\Desain\\<nama>\\desain");

  // "Mulai dari desain" on the home page: one call makes the project and its design, ready for the canvas.
  const started = await api("POST", "/designs", { name: "Toko kue Bu Sari" });
  check(
    started.stage === "design" && started.design?.kind === "solo" && path.resolve(started.design.folder) === path.join(serverDocs, "BWA", "Desain", "Toko kue Bu Sari", "desain"),
    "Mulai dari desain: proyek desain saja di tahap Desain, foldernya di Documents\\BWA\\Desain\\<nama>",
  );
  const unnamed = await api("POST", "/designs", {});
  check(unnamed.name === "Desain baru" && unnamed.design?.kind === "solo", "Mulai dari desain tanpa nama: \"Desain baru\"");
  const summaries = await api("GET", "/projects");
  const kindOf = (pid) => summaries.find((s) => s.id === pid)?.design;
  check(kindOf(started.id) === "solo" && kindOf(app.id) === "app" && kindOf(web.id) === "website", "Riwayat tahu jenis desain tiap proyek");

  // Commands from the canvas, Ctrl+Z labels, and saving a moment after the last change.
  const page = appDesign.doc.pages[0];
  const added = await api("POST", `/projects/${app.id}/design/commands`, { commands: [{ name: "node.create", params: { type: "screen", parent: page, id: "n_kasir", props: { name: "Kasir" } } }] });
  check(added.doc?.nodes?.n_kasir?.name === "Kasir" && added.canUndo === true && added.undoLabel === "Buat objek", "perintah dari kanvas: layar dibuat, Ctrl+Z tersedia dengan labelnya");
  check(!onDisk(appDesign.design.folder).nodes.n_kasir, "belum langsung ditulis ke disk (menunggu diam sebentar)");
  await wait(700);
  check(!!onDisk(appDesign.design.folder).nodes.n_kasir, "sesaat setelah diam, desain tersimpan ke desain.json");
  const bad = await api("POST", `/projects/${app.id}/design/commands`, { commands: [{ name: "node.update", params: { id: "n_kasir", props: { width: -1 } } }] });
  check(bad.status === 422 && /width/.test(bad.error), `perintah yang salah ditolak (422) dengan pesannya ("${bad.error}")`);
  const undone = await api("POST", `/projects/${app.id}/design/undo`);
  check(!undone.doc?.nodes?.n_kasir && undone.canRedo === true, "Ctrl+Z lewat API membatalkan layar itu");
  const redone = await api("POST", `/projects/${app.id}/design/redo`);
  check(!!redone.doc?.nodes?.n_kasir, "Ctrl+Y lewat API mengembalikannya dengan id yang sama");

  // The AI's commands: applied, and the user's Ctrl+Z history starts over.
  const byAi = await api("POST", `/agent/projects/${app.id}/design/commands`, { agent: "claude-code", commands: [{ name: "node.update", params: { id: "n_kasir", props: { name: "Kasir (AI)" } } }] });
  const afterAi = await api("GET", `/projects/${app.id}/design`);
  check(byAi.ok === true && afterAi.doc.nodes.n_kasir.name === "Kasir (AI)" && afterAi.canUndo === false, "perintah AI diterapkan, dan riwayat Ctrl+Z pengguna dimulai ulang");

  // Versions: a copy now, a change, then back to the copy (what was there is kept first).
  const saved = await api("POST", `/projects/${app.id}/design/versions`, { label: "Sebelum uji" });
  check(saved.design?.versions?.length === 1 && saved.design.versions[0].label === "Sebelum uji", "versi desain disimpan dengan labelnya");
  await api("POST", `/projects/${app.id}/design/commands`, { commands: [{ name: "node.delete", params: { id: "n_kasir" } }] });
  const restored = await api("POST", `/projects/${app.id}/design/versions/1/restore`);
  check(!!restored.doc?.nodes?.n_kasir && restored.design.versions.length === 2 && restored.canUndo === false, "pulihkan versi 1: layar kembali, keadaan sebelumnya disimpan sebagai versi baru");

  // Export and import .bwadesain.
  const exported = await fetch(`${base}/api/projects/${app.id}/design/export.bwadesain`);
  const exportedDoc = exported.ok ? unpackDesign(new Uint8Array(await exported.arrayBuffer())).doc : null;
  check(exported.ok && /bwadesain/.test(exported.headers.get("content-disposition") ?? "") && same(exportedDoc, restored.doc), "ekspor .bwadesain berisi desain yang sama");
  const imported = await api("POST", "/designs/import", { name: "Kasir kantin.bwadesain", data: Buffer.from(packDesign(restored.doc, {})).toString("base64") });
  ids.imported = imported.id;
  const importedView = imported.id ? await api("GET", `/projects/${imported.id}/design`) : {};
  check(importedView.design?.kind === "solo" && same(importedView.doc, restored.doc), "impor .bwadesain membuat proyek desain baru dengan isi yang sama");
  check(imported.stage === "design", "proyek hasil impor .bwadesain terbuka langsung di kanvas (tahap Desain)");
  check((await api("POST", "/designs/import", { name: "rusak.bwadesain", data: Buffer.from("halo").toString("base64") })).status === 415, "impor berkas yang bukan .bwadesain: 415");

  // Pictures for the canvas: uploaded into desain\gambar\ and served back to the screen.
  const picture = await api("POST", `/projects/${app.id}/design/images`, { name: "Logo Kantin.PNG", data: Buffer.from(LOGO).toString("base64") });
  check(/^gambar\/[\w.-]+\.png$/.test(picture.src ?? "") && fs.existsSync(path.join(appDesign.design.folder, picture.src)), `unggah gambar desain: tersimpan di desain\\gambar dengan nama aman (${picture.src})`);
  const again2 = await api("POST", `/projects/${app.id}/design/images`, { name: "Logo Kantin.PNG", data: Buffer.from(LOGO).toString("base64") });
  check(again2.src && again2.src !== picture.src, "nama gambar yang sama tidak menimpa gambar lama");
  const served = await fetch(`${base}/api/projects/${app.id}/design/${picture.src}`);
  check(served.ok && served.headers.get("content-type") === "image/png" && same([...new Uint8Array(await served.arrayBuffer())], [...LOGO]), "gambar desain disajikan kembali ke kanvas apa adanya");
  check((await api("POST", `/projects/${app.id}/design/images`, { name: "palsu.png", data: Buffer.from("bukan gambar").toString("base64") })).status === 415, "unggah berkas yang bukan gambar: 415");
  const sneaky = await fetch(`${base}/api/projects/${app.id}/design/gambar/..%2Fdesain.json`);
  check(sneaky.status === 404 || sneaky.status === 400, `jalur yang keluar dari folder gambar tidak disajikan (${sneaky.status})`);

  // Ekspor PNG, SVG and PDF need the desktop app's hidden window: outside it the answer says so plainly.
  for (const what of [`png?screen=n_kasir&scale=2`, "svg?screen=n_kasir", "pdf"]) {
    const res = await api("GET", `/projects/${app.id}/design/export/${what}`);
    check(res.status === 503 && /aplikasi BWA desktop/.test(res.error ?? ""), `ekspor ${what.split("?")[0].toUpperCase()} di luar aplikasi desktop: pesan jelas (${res.status})`);
  }
  check((await api("GET", `/projects/${app.id}/design/export/png?screen=n_tidakada`)).status === 404, "ekspor layar yang tidak ada: 404");
});

// After BWA restarts, the design is read back from desain.json; deleting the project cleans BWA's own copies.
await withServer(async () => {
  const again = await api("GET", `/projects/${ids.app}/design`);
  check(again.doc?.nodes?.n_kasir?.name === "Kasir (AI)", "setelah BWA dinyalakan ulang, desain terbaca kembali dari disk");
  const versionsDir = path.join(serverData, "designs", ids.app);
  const hadCopies = fs.existsSync(versionsDir);
  await api("DELETE", `/projects/${ids.app}`);
  check(hadCopies && !fs.existsSync(versionsDir), "hapus proyek: salinan versi desain di folder data BWA ikut dihapus");
  check(fs.existsSync(path.join(serverDocs, "BWA", "Aplikasi kasir kantin", "desain", "desain.json")), "hapus proyek: folder desain di Documents tetap ada (berkas milik pengguna)");
});

// ---------- D-6: the design_* tools through the real MCP bridge, as the assistant uses them ----------

await withServer(async () => {
  const proj = await api("POST", "/projects", { prompt: "Aplikasi perpustakaan sekolah" });
  await api("POST", `/projects/${proj.id}/design`, { kind: "app" });
  const client = new Client({ name: "claude-code", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve(import.meta.dirname, "..", "bridge", "mcp-server.mjs")], env: { ...process.env, BWA_URL: base, BWA_AGENT_NAME: "" } }));
  // The design screen listens for changes like the canvas does: an event stream on the project.
  const events = await fetch(`${base}/api/projects/${proj.id}/events`);
  const reader = events.body.getReader();
  let streamed = "";
  const designEvent = (async () => {
    for (const end = Date.now() + 8000; Date.now() < end && !streamed.includes("event: design"); ) {
      const { value, done } = await reader.read();
      if (done) break;
      streamed += new TextDecoder().decode(value);
    }
    return streamed.includes("event: design");
  })();
  try {
    const tool = async (name, args) => {
      const res = await client.callTool({ name, arguments: { project_id: proj.id, ...args } });
      return { text: res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), isError: !!res.isError, content: res.content };
    };
    const tools = (await client.listTools()).tools;
    check(DESIGN_TOOLS.every((name) => tools.some((t) => t.name === name)), "jembatan MCP mendaftarkan keenam alat desain");
    check(["design_inspect", "design_screenshot", "design_guide", "design_audit"].every((name) => tools.find((t) => t.name === name)?.annotations?.readOnlyHint === true), "alat yang hanya membaca ditandai baca saja");
    const wrote = await tool("design_write_screen", {
      tree: { type: "screen", name: "Katalog", layout: { mode: "column", gap: 12, padding: [24, 24, 24, 24], align: "stretch", justify: "start", wrap: false }, children: [{ type: "text", name: "Judul", text: { content: "Katalog buku", fontSize: 24, fontWeight: 700 } }, { type: "text", name: "Catatan", text: { content: "abu-abu", fontSize: 10, color: "#bbbbbb" } }] },
    });
    const screen = (await api("GET", `/projects/${proj.id}/design`)).doc;
    const katalog = Object.values(screen.nodes).find((n) => n.name === "Katalog");
    check(!wrote.isError && /Layar "Katalog".*ditulis/.test(wrote.text) && !!katalog && katalog.children.length === 2, "design_write_screen menulis layar; desain di kanvas ikut berisi layar itu");
    check(await designEvent, "kanvas mendapat kabar perubahan desain (peristiwa design) saat AI menulis");
    check(/Katalog.*390 × 844/.test((await tool("design_inspect", {})).text) && /Katalog buku/.test((await tool("design_inspect", { layer_id: katalog.id })).text), "design_inspect: ringkasan desain, lalu isi satu layar");
    const changed = await tool("design_run_command", { commands: [{ name: "node.update", params: { id: katalog.children[0], props: { text: { content: "Katalog buku sekolah" } } } }] });
    check(!changed.isError && (await api("GET", `/projects/${proj.id}/design`)).doc.nodes[katalog.children[0]].text.content === "Katalog buku sekolah", "design_run_command mengubah desain");
    const refused = await tool("design_run_command", { commands: [{ name: "node.update", params: { id: katalog.children[0], props: { opacity: 5 } } }] });
    check(refused.isError && /opacity/.test(refused.text), "perintah yang salah ditolak dengan alasannya");
    const badTree = await tool("design_write_screen", { tree: { type: "screen", children: [{ type: "instance", component: "Tidak ada" }] } });
    check(badTree.isError && /children\[0\]/.test(badTree.text), "pohon yang salah ditolak dengan letaknya");
    const audit = await tool("design_audit", { screen_id: katalog.id });
    check(/contrast/.test(audit.text) && /text-size/.test(audit.text), "design_audit melaporkan teks pucat dan terlalu kecil");
    check(!(await tool("design_guide", { topic: "rekomendasi", query: "school library app" })).isError, "design_guide memberi referensi desain");
    const shot = await tool("design_screenshot", { screen_id: katalog.id });
    check(shot.isError && /aplikasi BWA desktop/.test(shot.text), "design_screenshot di luar aplikasi desktop: pesan jelas, bukan galat aneh");

    // An AI job end to end, the test playing the assistant: BWA hands it over, the design changes, and Batalkan
    // undoes the whole job. The job is then marked undone, so no screen (or reload) offers to undo it again.
    const runAgent = async (p, data = {}) => {
      const res = await fetch(`${base}/api${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      if (!res.ok) return { last: { type: "error", status: res.status, ...(await res.json()) } };
      return { last: (await res.text()).trim().split("\n").map((line) => JSON.parse(line)).at(-1) };
    };
    const brainJob = async () => {
      const text = (await client.callTool({ name: "wait_for_brain_job", arguments: { wait_seconds: 20 } })).content.map((c) => c.text ?? "").join("\n");
      return { id: /job (b[0-9a-f]+)/.exec(text)?.[1], text };
    };
    const answer = (job, output) => client.callTool({ name: "submit_brain_result", arguments: { job_id: job.id, output } });
    const title = katalog.children[0];
    const revising = runAgent(`/projects/${proj.id}/agents/design/revise`, { request: "Perbesar judul", selection: [title] });
    const reviseJob = await brainJob();
    check(/Perancang Desain/.test(reviseJob.text) && reviseJob.text.includes(title) && reviseJob.text.includes("Perbesar judul"), "Kirim dari kolom AI sampai ke asisten sebagai pekerjaan Perancang Desain, dengan lapisan terpilih");
    await tool("design_run_command", { commands: [{ name: "node.update", params: { id: title, props: { text: { fontSize: 32 } } } }] });
    await answer(reviseJob, "Judul diperbesar menjadi 32 px.");
    const revised = await revising;
    let state = (await api("GET", `/projects/${proj.id}`)).design;
    check(
      revised.last.type === "done" && state.lastJob?.kind === "revise" && /32 px/.test(state.lastJob.summary ?? "") && typeof state.lastJob.beforeVersion === "number" && !state.lastJob.undone,
      "pekerjaan AI selesai: ringkasannya dan versi sebelum pekerjaan tersimpan",
    );
    const back = await api("POST", `/projects/${proj.id}/design/versions/${state.lastJob.beforeVersion}/restore`);
    check(back.doc?.nodes?.[title]?.text?.fontSize === 24 && back.design?.lastJob?.undone === true, "Batalkan pekerjaan AI: desain kembali, dan pekerjaannya ditandai sudah dibatalkan");

    const making = runAgent(`/projects/${proj.id}/agents/design/system`, { wishes: "hijau toska" });
    const systemJob = await brainJob();
    await tool("design_run_command", { commands: [{ name: "variable.create", params: { name: "Warna/Utama", kind: "color", value: "#0f766e" } }] });
    await answer(systemJob, "Sistem desain dibuat.");
    await making;
    state = (await api("GET", `/projects/${proj.id}`)).design;
    check(state.system === "draft", "sistem desain dari AI menunggu disetujui");
    const unmade = await api("POST", `/projects/${proj.id}/design/versions/${state.lastJob.beforeVersion}/restore`);
    check(
      Object.keys(unmade.doc?.variables ?? { x: 1 }).length === 0 && unmade.design?.system === null && unmade.design.lastJob?.undone === true,
      "Batalkan sistem desain: variabelnya hilang dan asisten kembali ke langkah 1, bukan menawarkan Setujui",
    );

    // D-7: the coding agent reads a screen, and Agent 3 links the tasks it plans to the design's screens. Last in
    // this block: splitting tasks hands the brain session over to coding.
    const read = async (args) => {
      const res = await client.callTool({ name: "get_design_screen", arguments: { project_id: proj.id, ...args } });
      return { text: res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), isError: !!res.isError };
    };
    const katalogRead = await read({ screen_id: "katalog" });
    check(!katalogRead.isError && /# Screen "Katalog"/.test(katalogRead.text) && /desktop app/i.test(katalogRead.text), "get_design_screen lewat jembatan: layar dicari lewat namanya; di luar aplikasi desktop tanpa gambar");
    const screensRead = await read({});
    check(!screensRead.isError && /Katalog/.test(screensRead.text) && /screen_id/.test(screensRead.text), "get_design_screen tanpa layar: daftar layar desain");
    const wrongRead = await read({ screen_id: "Tidak ada" });
    check(wrongRead.isError && /Katalog/.test(wrongRead.text), "layar yang tidak ada: galat yang menyebut layar yang ada");
    check(/## Design/.test((await api("GET", `/agent/projects/${proj.id}/context`)).markdown ?? ""), "konteks proyek dari server menyebut desainnya");

    // Jadikan website: BWA writes the pages from the design first, then the assistant adds behaviour; one version.
    const toSite = runAgent(`/projects/${proj.id}/agents/website/from-design`);
    const siteJob = await brainJob();
    check(/Pembuat Website/.test(siteJob.text) && /written these pages from the user's BWADesain design/.test(siteJob.text) && /index\.html/.test(siteJob.text), "Jadikan website: pekerjaan Pembuat Website yang menyebut halaman dari desain");
    check(/Keep its layout, colours, type/i.test(siteJob.text) && !/website_design_guide with topic/.test(siteJob.text), "AI diminta menjaga tampilan desain, bukan merancang ulang");
    const siteFolder = (await api("GET", `/projects/${proj.id}/website`)).website?.folder ?? "";
    const writtenIndex = siteFolder && fs.existsSync(path.join(siteFolder, "index.html")) ? fs.readFileSync(path.join(siteFolder, "index.html"), "utf8") : "";
    check(/Katalog buku sekolah/.test(writtenIndex) && fs.existsSync(path.join(siteFolder, "css", "desain.css")), "halaman dari desain sudah tertulis di folder website sebelum AI mulai");
    await answer(siteJob, "Website dari desain siap: menu HP dan tampilan responsif.");
    const toSiteDone = await toSite;
    const afterSite = await api("GET", `/projects/${proj.id}`);
    check(
      toSiteDone.last.type === "done" && afterSite.stage === "website" && afterSite.website?.versions?.at(-1)?.label === "Sebelum dibuat dari desain" && afterSite.website.lastJob?.status === "done",
      "satu pekerjaan, satu versi untuk Batalkan; proyek pindah ke tahap Website",
    );
    // A picture the website cannot hold (over 5 MB) stops the job before anything is written, naming the picture.
    const versionsBefore = afterSite.website?.versions?.length;
    const bigPicture = await api("POST", `/projects/${proj.id}/design/images`, { name: "foto-gedung.png", data: Buffer.concat([Buffer.from(LOGO), Buffer.alloc(6 * 1024 * 1024)]).toString("base64") });
    await api("POST", `/projects/${proj.id}/design/commands`, { commands: [create("image", katalog.id, { name: "Foto", image: { src: bigPicture.src, fit: "cover" } }, "n_besar")] });
    const tooBig = (await runAgent(`/projects/${proj.id}/agents/website/from-design`)).last;
    const afterBig = await api("GET", `/projects/${proj.id}`);
    check(tooBig.type === "error" && /foto-gedung\.png/.test(tooBig.message) && /5 MB/.test(tooBig.message), `gambar desain di atas 5 MB: Jadikan website berhenti dan menyebut gambarnya ("${tooBig.message ?? tooBig.type}")`);
    check(afterBig.website?.versions?.length === versionsBefore && !fs.existsSync(path.join(siteFolder, "gambar", "foto-gedung.png")), "penolakan itu terjadi sebelum ada yang ditulis");
    await api("POST", `/projects/${proj.id}/design/commands`, { commands: [{ name: "node.delete", params: { id: "n_besar" } }] });

    await api("PATCH", `/projects/${proj.id}`, { brief: planBrief });
    await api("PUT", `/projects/${proj.id}/topology`, planProject.topology);
    const planning = runAgent(`/projects/${proj.id}/agents/tasks/generate`);
    const planJob = await brainJob();
    check(/Design screens/.test(planJob.text) && /Katalog/.test(planJob.text), "Agent 3 lewat antrean otak menerima daftar layar desain");
    await answer(planJob, JSON.stringify({ phases: [{ id: "P1", name: "MVP" }], tasks: [{ id: "T1", title: "Bangun katalog", phaseId: "P1", type: "frontend", screens: ["Katalog"] }] }));
    const planned = await planning;
    const firstTask = (await api("GET", `/projects/${proj.id}`)).tasks?.[0];
    check(planned.last.type === "done" && firstTask?.screens?.[0]?.name === "Katalog", "task hasil Agent 3 tertaut ke layar Katalog");
  } finally {
    await reader.cancel().catch(() => {});
    await client.close();
  }
}, { BWA_PROVIDER: "mcp" });

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
