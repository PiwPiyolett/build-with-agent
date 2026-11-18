// BWADesain's core: the design document, the one list of commands that hands, the Ctrl+K palette and the AI all use,
// undo and redo, and document validation. Pure logic, so no server is needed.
//   node --import tsx scripts/design-test.mjs
import { createDocument, createHistory, runCommand, validateDocument } from "../shared/design/index.ts";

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

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
