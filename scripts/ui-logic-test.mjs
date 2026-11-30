// The rules behind the screens that can be wrong without looking wrong. Pure logic, so no server is needed.
//   node --import tsx scripts/ui-logic-test.mjs

import { agentWaitView } from "../src/lib/agentWait.ts";
import { estimateLabel, TASK_TYPES, taskTypeLabel } from "../src/lib/format.ts";
import { normalizeNarrative, renderPrd } from "../server/agents/prd.ts";
import { nextGlowSpot } from "../src/lib/glow.ts";
import { projectProgress } from "../src/lib/projectProgress.ts";
import { parseHash } from "../src/lib/router.ts";
import { readPickerMessage } from "../src/lib/websitePreview.ts";
import { ACCEPT_ATTRIBUTE, checkImportFile, ideaStep, pasteAsAttachment, projectPromptFor } from "../src/lib/imports.ts";

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failures++;
};

// ---------- page addresses ----------

check(parseHash("").name === "home", "tanpa alamat: Halaman Utama");
check(parseHash("#/").name === "home", "alamat kosong: Halaman Utama");
check(parseHash("#/riwayat").name === "history", "#/riwayat membuka Riwayat");
check(parseHash("#/bantuan").name === "help", "#/bantuan membuka Bantuan");
check(parseHash("#/entah").name === "home", "alamat tidak dikenal kembali ke Halaman Utama");

const project = parseHash("#/p/p_123/tasks");
check(project.name === "project" && project.id === "p_123" && project.stage === "tasks", "alamat proyek tetap bekerja");
check(parseHash("#/p/p_123/website").stage === "website", "#/p/<id>/website membuka layar Website");

// ---------- progress on a Riwayat card ----------

const strip = (done, rest = 0) => [...Array(done).fill("done"), ...Array(rest).fill("todo")];
const line = (p) => p.steps.map((s) => `${s.label}:${s.state}`).join(" ");

let p = projectProgress({ stage: "idea", taskStrip: [] });
check(p.percent === null, "belum ada task: tidak ada persentase");
check(line(p) === "Ide:current Peta fitur:todo Task:todo Selesai:todo", "tahap ide");

p = projectProgress({ stage: "topology", taskStrip: [] });
check(line(p) === "Ide:done Peta fitur:current Task:todo Selesai:todo", "tahap topologi");

p = projectProgress({ stage: "tasks", taskStrip: strip(7, 5) });
check(p.percent === 58, "7 dari 12 task: 58%");
check(line(p) === "Ide:done Peta fitur:done Task:current Selesai:todo", "task masih berjalan");

p = projectProgress({ stage: "tasks", taskStrip: strip(199, 1) });
check(p.percent === 99, "199 dari 200 belum boleh terbaca 100%");

p = projectProgress({ stage: "tasks", taskStrip: ["done", "blocked", "in_progress", "todo"] });
check(p.percent === 25, "hanya task selesai yang dihitung");

p = projectProgress({ stage: "tasks", taskStrip: strip(14) });
check(p.percent === 100, "semua task selesai: 100%");
check(line(p) === "Ide:done Peta fitur:done Task:done Selesai:current", "semua task selesai: proyek selesai");

p = projectProgress({ stage: "tasks", taskStrip: [] });
check(p.percent === null && line(p) === "Ide:done Peta fitur:done Task:current Selesai:todo", "tahap task tanpa task tidak langsung selesai");

p = projectProgress({ stage: "prd", taskStrip: [] });
check(p.percent === null, "jalur PRD tanpa task: tidak ada persentase");
check(line(p) === "Ide:done Peta fitur:done PRD:done Selesai:current", "PRD sudah ditulis: proyek selesai");

p = projectProgress({ stage: "prd", taskStrip: strip(1, 1) });
check(p.percent === 50, "PRD ditulis setelah task dibagi: progres task tetap terlihat");

// The Website path: done once the site has a front page, and the quick path never shows a Topologi step.
p = projectProgress({ stage: "website", taskStrip: [], website: "empty", hasTopology: true });
check(p.percent === null && line(p) === "Ide:done Peta fitur:done Website:current Selesai:todo", "jalur Website, belum ada halaman");
p = projectProgress({ stage: "website", taskStrip: [], website: "built", hasTopology: true });
check(line(p) === "Ide:done Peta fitur:done Website:done Selesai:current", "jalur Website dengan index.html: proyek selesai");
p = projectProgress({ stage: "website", taskStrip: [], website: "empty", hasTopology: false });
check(line(p) === "Ide:done Website:current Selesai:todo", "jalur cepat tanpa peta fitur tidak menampilkan langkahnya");
p = projectProgress({ stage: "website", taskStrip: [], website: "built", hasTopology: false });
check(line(p) === "Ide:done Website:done Selesai:current", "jalur cepat yang sudah punya halaman: selesai");

// BWADesain: its own step on the Task and Website paths, and the only step of a design on its own. The PRD path
// never gets one.
p = projectProgress({ stage: "design", taskStrip: [], design: "solo" });
check(p.percent === null && line(p) === "Desain:current", "desain saja: satu langkah, Desain");
p = projectProgress({ stage: "design", taskStrip: [], design: "app", hasTopology: true });
check(line(p) === "Ide:done Peta fitur:done Desain:current Task:todo Selesai:todo", "jalur Aplikasi: Desain sebelum Task");
p = projectProgress({ stage: "tasks", taskStrip: strip(2, 2), design: "app", hasTopology: true });
check(p.percent === 50 && line(p) === "Ide:done Peta fitur:done Desain:done Task:current Selesai:todo", "sesudah desain, task berjalan: Desain tetap tampil selesai");
p = projectProgress({ stage: "design", taskStrip: [], design: "website", website: "empty", hasTopology: false });
check(line(p) === "Ide:done Desain:current Website:todo Selesai:todo", "jalur cepat Website dengan desain: Desain sebelum Website");
p = projectProgress({ stage: "website", taskStrip: [], design: "website", website: "built", hasTopology: true });
check(line(p) === "Ide:done Peta fitur:done Desain:done Website:done Selesai:current", "website dari desain sudah punya halaman: selesai");
p = projectProgress({ stage: "prd", taskStrip: [], design: "app" });
check(line(p) === "Ide:done Peta fitur:done PRD:done Selesai:current", "jalur PRD tidak mendapat langkah Desain");

// ---------- messages from the website preview ----------

const PREVIEW = "http://p-ab12.localhost:51457/";
const FROM = "http://p-ab12.localhost:51457";
const select = {
  type: "bwa:select",
  file: "index.html",
  index: 8,
  editable: true,
  selector: "body > header > h1",
  tag: "h1",
  html: "<h1>Toko</h1>",
  text: "Toko",
  rect: { x: 0, y: 0, width: 10, height: 10 },
};
check(readPickerMessage(FROM, select, PREVIEW)?.type === "bwa:select", "pesan dari pratinjau proyek ini diterima");
check(readPickerMessage("http://p-cd34.localhost:51457", select, PREVIEW) === null, "pesan dari pratinjau proyek lain ditolak");
check(readPickerMessage("http://127.0.0.1:3900", select, PREVIEW) === null, "pesan dari alamat lain ditolak");
check(readPickerMessage(FROM, select, null) === null, "tanpa pratinjau, tidak ada pesan yang diterima");
check(readPickerMessage(FROM, { ...select, type: "bwa:hapus-semua" }, PREVIEW) === null, "jenis pesan yang tidak dikenal ditolak");
check(readPickerMessage(FROM, "bwa:select", PREVIEW) === null, "pesan yang bukan objek ditolak");
const edit = { type: "bwa:edit-text", file: "index.html", index: 8, before: "Toko", text: "Toko Kue" };
check(readPickerMessage(FROM, edit, PREVIEW)?.type === "bwa:edit-text", "edit teks yang lengkap diterima");
check(readPickerMessage(FROM, { ...edit, index: "8" }, PREVIEW) === null, "edit teks dengan nomor elemen yang bukan angka ditolak");
check(readPickerMessage(FROM, { ...edit, text: 5 }, PREVIEW) === null, "edit teks tanpa teks ditolak");
check(
  readPickerMessage(FROM, { type: "bwa:edit-refused", file: "index.html", index: null, reason: "made-by-script" }, PREVIEW)?.type === "bwa:edit-refused",
  "penolakan edit untuk elemen buatan JavaScript diterima",
);

// ---------- where the moving red glow goes next ----------

// A "random" that hands out chosen numbers: 0 is the far left or top of the range, 0.5 is the middle of the screen.
const sequence = (...numbers) => {
  let i = 0;
  return () => numbers[i++ % numbers.length];
};
const near = (a, b) => Math.abs(a - b) < 0.01;

let spot = nextGlowSpot([], { width: 1000, height: 1000 }, sequence(0.5, 0.5));
check(near(spot.x, 50) && near(spot.y, 50), "tidak ada cahaya lain: titik pertama langsung dipakai");

spot = nextGlowSpot([], { width: 1000, height: 1000 }, sequence(0, 0));
check(near(spot.x, -12) && near(spot.y, -12), "batas kiri atas sedikit di luar layar");

spot = nextGlowSpot([], { width: 1000, height: 1000 }, sequence(1, 1));
check(near(spot.x, 112) && near(spot.y, 112), "batas kanan bawah sedikit di luar layar");

spot = nextGlowSpot([{ x: 50, y: 50 }], { width: 1000, height: 1000 }, sequence(0.5, 0.5, 0.9, 0.9));
check(near(spot.x, 99.6) && near(spot.y, 99.6), "terlalu dekat cahaya lain: pilih titik lain");

// On a wide window 10% across is 200px but 30% down is only 150px. The rule keeps 190px apart, so it must count pixels.
spot = nextGlowSpot([{ x: 50, y: 50 }], { width: 2000, height: 500 }, sequence(0.5806451613, 0.5));
check(near(spot.x, 60), "jarak dihitung dalam piksel: geser 200px mendatar sudah cukup jauh");

spot = nextGlowSpot([{ x: 50, y: 50 }], { width: 2000, height: 500 }, sequence(0.5, 0.7419354839, 0.9, 0.9));
check(near(spot.x, 99.6), "jarak dihitung dalam piksel: geser 150px menurun masih terlalu dekat");

spot = nextGlowSpot([{ x: 50, y: 50 }], { width: 1000, height: 1000 }, sequence(0.5, 0.5));
check(near(spot.x, 50), "tidak ada titik yang cukup jauh: tetap bergerak, tidak macet");

// ---------- importing PRDs and briefs: what the Idea screen does by itself ----------

const doc = { id: "r_1", name: "PRD.docx", kind: "text" };
const pic = { id: "r_2", name: "gaya.png", kind: "image" };
const assessment = (chosen) => ({ checklist: [], start: "topology", reason: "", at: "2026-11-18T00:00:00.000Z", chosen });
const projectWith = (fields) => ({ idea: null, brief: null, references: [], assessment: null, ...fields });

check(ideaStep(projectWith({})) === "explore", "Ide tanpa acuan: mengembangkan idenya seperti biasa");
check(ideaStep(projectWith({ references: [doc, pic] })) === "assess", "Ide dengan dokumen yang belum dinilai: menilai dokumennya dulu, bukan menjelajah");
check(ideaStep(projectWith({ references: [pic] })) === "explore", "Ide dengan gambar saja: tidak ada yang bisa dinilai, jadi menjelajah seperti biasa");
check(ideaStep(projectWith({ references: [doc], assessment: assessment(null) })) === "choose", "dokumen sudah dinilai, titik mulai belum dipilih: menampilkan dialog daftar periksa");
check(ideaStep(projectWith({ references: [doc], assessment: assessment("idea") })) === "explore", "titik mulai Ide dipilih: menjelajah dengan dokumen sebagai acuan");
check(ideaStep(projectWith({ references: [doc], assessment: assessment("topology"), brief: { name: "Kue" } })) === "brief", "brief dari dokumen sudah ada, ide belum: menampilkan brief dan langkah Petakan fitur");
check(ideaStep(projectWith({ references: [doc], assessment: assessment(null), idea: { title: "x" } })) === "ideas", "ide sudah dijelajah: pilihan biasa, penilaian tidak mengganggu");
check(ideaStep(projectWith({ idea: { title: "x" }, brief: { name: "Kue" } })) === "ideas", "proyek biasa dengan ide dan brief: pilihan biasa");

// ---------- importing: which files can be sent, what a paste becomes, the project's name ----------

const MB = 1024 * 1024;
check(checkImportFile({ name: "PRD Toko Kue.docx", size: 300_000 }) === null, "berkas .docx kecil boleh dikirim");
check(checkImportFile({ name: "FOTO.JPEG", size: 2 * MB }) === null, "berkas .JPEG (huruf besar, nama lain .jpg) boleh dikirim");
const exeError = checkImportFile({ name: "setup.exe", size: 1000 });
check(!!exeError && exeError.includes("setup.exe") && exeError.includes(".docx"), "berkas .exe ditolak sebelum dikirim, dengan daftar jenis yang diterima");
const bigError = checkImportFile({ name: "laporan.pdf", size: 20 * MB + 1 });
check(!!bigError && bigError.includes("laporan.pdf") && bigError.includes("20 MB"), "berkas lebih dari 20 MB ditolak sebelum dikirim");
check(checkImportFile({ name: "pas.pdf", size: 20 * MB }) === null, "berkas tepat 20 MB masih boleh");
check(checkImportFile({ name: "lewat.pdf", size: 20 * MB + 10 })?.includes("20,1 MB"), "berkas sedikit di atas 20 MB disebut 20,1 MB, bukan 20,0 MB");
check(ACCEPT_ATTRIBUTE.includes(".docx") && ACCEPT_ATTRIBUTE.includes(".png") && !ACCEPT_ATTRIBUTE.includes(".exe"), "jendela pilih berkas hanya menawarkan jenis yang diterima");

check(pasteAsAttachment("Aplikasi kas kelas", []) === null, "tempelan pendek tetap menjadi teks ide");
check(pasteAsAttachment("a".repeat(1000), []) === null, "tempelan tepat 1.000 huruf tetap menjadi teks ide");
const pasted = pasteAsAttachment(`Brief: ${"b".repeat(1000)}`, []);
check(pasted?.name === "Teks tempelan.txt" && pasted.text.startsWith("Brief: "), "tempelan lebih dari 1.000 huruf menjadi lampiran Teks tempelan.txt");
check(pasteAsAttachment("c".repeat(1500), ["Teks tempelan.txt"])?.name === "Teks tempelan (2).txt", "tempelan panjang kedua mendapat nama yang belum dipakai");

check(projectPromptFor("  aplikasi kas kelas  ", [{ name: "PRD.docx" }]) === "aplikasi kas kelas", "nama proyek dari ide yang diketik, kalau ada");
check(projectPromptFor("", [{ name: "PRD Toko Kue.docx" }, { name: "gaya.png" }]) === "PRD Toko Kue", "tanpa ide yang diketik: nama proyek dari berkas pertama, tanpa ekstensi");
check(projectPromptFor(" ", []) === "", "tanpa ide dan tanpa berkas: kosong, jadi tombol mulai tetap mati");

// ---------- the agent overlay: what it says while waiting, and when it offers to connect an assistant ----------

const wait = (over) => agentWaitView({ mcp: true, standby: true, failed: false, waitedLong: false, received: false, ...over });
let w = wait({ standby: false });
check(w.title === "Menunggu asisten AI" && w.offerConnect, "tanpa asisten siaga: langsung bilang menunggu asisten, bukan agent sedang bekerja");
check(/belum terhubung/.test(w.note ?? "") && /\/bwa/.test(w.note ?? "") && !/1 sampai 3 menit/.test(w.note ?? ""), "tanpa asisten siaga: cara menghubungkan, tanpa janji 1 sampai 3 menit");
w = wait({});
check(w.title === "Agent sedang bekerja" && !w.offerConnect && w.note === null, "asisten siaga, baru mulai: tanpa catatan dan tanpa tombol hubungkan");
check(/1 sampai 3 menit/.test(wait({ waitedLong: true }).note ?? ""), "asisten siaga, lama belum ada jawaban: catatan 1 sampai 3 menit");
check(wait({ waitedLong: true, received: true }).note === null, "jawaban sudah mengalir: catatan tunggu hilang");
w = wait({ failed: true, standby: false });
check(w.title === "Agent berhenti" && w.offerConnect, "berhenti karena tidak ada asisten: ada tombol Hubungkan asisten AI");
check(!wait({ failed: true }).offerConnect, "berhenti padahal asisten siaga (misalnya timeout): tanpa tombol hubungkan");
w = agentWaitView({ mcp: false, standby: false, failed: false, waitedLong: true, received: false });
check(w.title === "Agent sedang bekerja" && !w.offerConnect && /30 sampai 90 detik/.test(w.note ?? ""), "mode 9router tidak pernah menawarkan menghubungkan asisten");

// ---------- task cards: kinds and estimates in plain Indonesian, stored values untouched ----------

check(TASK_TYPES.every((t) => taskTypeLabel(t) !== t), "setiap jenis task punya nama Indonesia");
check(taskTypeLabel("backend") === "Server" && taskTypeLabel("frontend") === "Tampilan" && taskTypeLabel("docs") === "Dokumen", "backend, frontend, docs: Server, Tampilan, Dokumen");
check(taskTypeLabel("migrasi-khusus") === "migrasi-khusus", "jenis yang tidak dikenal ditampilkan apa adanya");
check(estimateLabel("S") === "< 1 jam" && estimateLabel("M") === "1–3 jam" && estimateLabel("L") === "3–6 jam", "estimasi S, M, L: < 1 jam, 1–3 jam, 3–6 jam");
check(estimateLabel("m") === "1–3 jam", "estimasi huruf kecil tetap dikenali");
check(estimateLabel("2 hari") === "2 hari" && estimateLabel("") === "", "estimasi lain ditampilkan apa adanya");

// ---------- the PRD's "made with" line names the brain that really wrote it ----------

const prdProject = {
  prompt: "Aplikasi perpustakaan",
  brief: { name: "Pinjam Buku", oneLiner: "", problem: "", solution: "", targetUsers: [], platforms: [], coreValue: "", keyCapabilities: [], monetization: "", techStack: [], mvpScope: "", constraints: [] },
  topology: { name: "Pinjam Buku", nodes: [{ id: "root", kind: "product", label: "Pinjam Buku", parentId: null, description: "", priority: "must", complexity: 1 }], links: [] },
};
const prdTopology = prdProject.topology;
const madeWith = (language, provider) => {
  const md = renderPrd(prdProject, normalizeNarrative({ language }, {}, prdTopology), provider);
  return /\*\*(?:Disusun dengan|Prepared with):\*\* ([^\n]*)/.exec(md)?.[1] ?? "";
};
check(!/9router/.test(madeWith("id", "mcp")) && /asisten AI/.test(madeWith("id", "mcp")), "PRD dari asisten AI (MCP) tidak menyebut 9router");
check(!/9router/.test(madeWith("en", "mcp")) && /AI assistant/.test(madeWith("en", "mcp")), "PRD berbahasa Inggris dari asisten AI tidak menyebut 9router");
check(/9router/.test(madeWith("id", "9router")), "PRD yang memang ditulis lewat 9router tetap menyebutnya");

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
