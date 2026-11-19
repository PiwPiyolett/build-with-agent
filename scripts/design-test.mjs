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
import { nodeStyle } from "../shared/design/css.ts";
import { fitTo, MAX_ZOOM, MIN_ZOOM, toCanvas, toScreen, visibleIds, zoomAt } from "../src/design/viewport.ts";
import { geometryCommand, moveRect, resizeRect, shownSize } from "../src/design/geometry.ts";
import { PALETTE, searchPalette } from "../src/design/palette.ts";
import { clickTarget, doubleClickTarget } from "../src/design/picking.ts";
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
for (const [what, ms] of Object.entries(speeds)) check(ms < 16, `${what} pada ${count} objek: ${ms.toFixed(2)} ms per perintah (batas 16 ms)`);

// ---------- the design inside BWA (the part behind the window, on this computer): folders, saving, versions ----------

const serverData = path.join(scratch, "server-data");
const serverDocs = path.join(scratch, "Documents");
const PORT = Number(process.env.DESIGN_TEST_PORT || 3917);
const base = `http://127.0.0.1:${PORT}`;

/** Starts a private BWA server on the throwaway folders, runs `body`, and stops it. Called twice to test restarting. */
async function withServer(body) {
  const { spawn } = await import("node:child_process");
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, PORT: String(PORT), BWA_DATA_DIR: serverData, BWA_DOCUMENTS_DIR: serverDocs, BWA_DESIGN_SAVE_MS: "300" },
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

  const web = await api("POST", "/projects", { prompt: "Website kafe" });
  check((await api("POST", `/projects/${web.id}/design`, { kind: "website" })).status === 409, "desain jalur Website sebelum websitenya ada: 409");
  const site = await api("POST", `/projects/${web.id}/website`);
  const webDesign = await api("POST", `/projects/${web.id}/design`, { kind: "website" });
  check(path.resolve(webDesign.design?.folder ?? "") === path.join(site.website.folder, "desain"), "jalur Website: desain di dalam folder website, di desain\\");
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

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
