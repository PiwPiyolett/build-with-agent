// Import of PRDs, briefs and reference pictures: the readers that turn each kind of file into text, and the
// references API that keeps them with a project.
//   node --import tsx scripts/import-test.mjs
// Every sample file is made inside this test, and everything happens in throwaway folders. Nothing needs the internet,
// and your real projects and settings are never touched.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { strToU8, zipSync } from "fflate";
import { BRAIN_STARTER } from "../src/lib/bridgeConfig.ts";
import { REFERENCE_TOOLS } from "../shared/referenceTools.ts";
import { chatViaBrain, failJob, waitForJob } from "../server/brainQueue.ts";
import { readDocument } from "../server/references/extract.ts";
import { FULL_TEXT_BUDGET, referenceSection, summariesNeeded } from "../server/references/prompt.ts";
import { normalizeAssessment } from "../server/agents/assess.ts";

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failures++;
};

const bytes = (text) => new TextEncoder().encode(text);

/** The HTTP status and message a call fails with, or "ok" when it does not fail. */
const refusal = async (fn) => {
  try {
    await fn();
    return { status: "ok", message: "" };
  } catch (err) {
    return { status: err?.status ?? `bukan HttpError: ${err?.message}`, message: err?.message ?? "" };
  }
};

// ---------- reading each kind of file ----------

const txt = await readDocument("brief.txt", bytes("Toko kue Bu Sari\r\nJual kue basah.\r\n"));
check(txt.kind === "text" && txt.text === "Toko kue Bu Sari\nJual kue basah.", ".txt dibaca apa adanya, baris Windows jadi baris biasa");

const md = await readDocument("PRD.md", bytes("﻿# PRD\n\n- fitur satu\n- fitur dua\n"));
check(md.kind === "text" && md.text === "# PRD\n\n- fitur satu\n- fitur dua", ".md dibaca apa adanya, tanpa BOM di depan");

const exe = await refusal(() => readDocument("setup.exe", bytes("MZ\x90\x00")));
check(exe.status === 415 && exe.message.includes(".docx") && exe.message.includes(".png"), "berkas .exe ditolak (415) dengan daftar jenis yang diterima");
check((await refusal(() => readDocument("tanpa-ekstensi", bytes("halo")))).status === 415, "berkas tanpa ekstensi ditolak (415)");

const big = await refusal(() => readDocument("besar.txt", new Uint8Array(20 * 1024 * 1024 + 1)));
check(big.status === 413 && big.message.includes("20 MB"), "berkas lebih dari 20 MB ditolak (413) dan batasnya disebut");
check((await readDocument("pas.txt", new Uint8Array(20 * 1024 * 1024).fill(97))).kind === "text", "berkas tepat 20 MB masih diterima");

// Pictures: only the first bytes of each format, which is all the reader looks at.
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = Uint8Array.from([...bytes("RIFF"), 0x24, 0, 0, 0, ...bytes("WEBPVP8 ")]);
const png = await readDocument("acuan.png", PNG);
check(png.kind === "image" && png.mime === "image/png", ".png dikenali sebagai gambar PNG");
check((await readDocument("foto.JPG", JPG)).mime === "image/jpeg", ".JPG (huruf besar) dikenali sebagai JPEG");
check((await readDocument("foto.jpeg", JPG)).mime === "image/jpeg", ".jpeg juga diterima");
check((await readDocument("contoh.webp", WEBP)).mime === "image/webp", ".webp dikenali sebagai WebP");
const fakePng = await refusal(() => readDocument("palsu.png", bytes("ini sebenarnya teks")));
check(fakePng.status === 415 && fakePng.message.includes("palsu.png"), "berkas .png yang isinya bukan PNG ditolak (415)");
check((await refusal(() => readDocument("tertukar.webp", PNG))).status === 415, "PNG yang diberi nama .webp ditolak (415)");

const html = await readDocument(
  "brief.html",
  bytes(
    "<!doctype html><html><head><title>Judul tab</title><style>p { color: red }</style><script>alert('x')</script></head>" +
      "<body><h1>Toko Kue</h1><p>Kue   basah &amp; <b>kering</b>,<br>dikirim hari itu.</p>" +
      "<h2>Fitur</h2><ul><li>Pesan lewat WA</li><li>Daftar harga</li></ul><ol><li>Pilih kue</li><li>Bayar</li></ol></body></html>",
  ),
);
check(
  html.kind === "text" &&
    html.text === "# Toko Kue\n\nKue basah & kering,\ndikirim hari itu.\n\n## Fitur\n\n- Pesan lewat WA\n- Daftar harga\n\n1. Pilih kue\n2. Bayar",
  ".html jadi teks: judul jadi #, daftar jadi - dan 1., skrip dan gaya dibuang",
);
check((await readDocument("lama.htm", bytes("<p>Halo</p>"))).text === "Halo", ".htm juga dibaca sebagai HTML");

const emptyHtml = await refusal(() => readDocument("kosong.html", bytes("<html><body><script>x()</script></body></html>")));
check(emptyHtml.status === 422 && emptyHtml.message.includes("kosong.html"), "HTML tanpa teks ditolak (422), bukan diterima kosong");
check((await refusal(() => readDocument("kosong.txt", bytes(" \r\n ")))).status === 422, ".txt yang hanya berisi spasi ditolak (422)");

/** The smallest Word file: a heading style and some paragraphs, zipped the way Word does. */
function makeDocx(bodyXml) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    ),
    "word/styles.xml": strToU8(
      `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`,
    ),
    "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${bodyXml}</w:body></w:document>`),
  });
}
const wPara = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

const docx = await readDocument(
  "PRD Toko Kue.docx",
  makeDocx(wPara("PRD Toko Kue", "Heading1") + wPara("Pelanggan memesan kue lewat WA.") + '<w:p><w:r><w:t>Harga </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>mulai 5 ribu</w:t></w:r></w:p>'),
);
check(
  docx.kind === "text" && docx.text === "# PRD Toko Kue\n\nPelanggan memesan kue lewat WA.\n\nHarga mulai 5 ribu",
  ".docx dibaca: gaya Heading 1 jadi #, paragraf terpisah, huruf tebal tidak memecah kalimat",
);
const fakeDocx = await refusal(() => readDocument("rusak.docx", bytes("bukan berkas Word")));
check(fakeDocx.status === 415 && fakeDocx.message.includes("rusak.docx"), ".docx yang isinya bukan berkas Word ditolak (415)");
const notWord = await refusal(() => readDocument("arsip.docx", zipSync({ "catatan.txt": strToU8("halo") })));
check(notWord.status === 415, "zip biasa yang diberi nama .docx ditolak (415)");
check((await refusal(() => readDocument("kosong.docx", makeDocx("<w:p/>")))).status === 422, ".docx tanpa teks ditolak (422)");

/** The smallest OpenDocument text (LibreOffice Writer): a mimetype entry and content.xml. */
const makeOdt = (bodyXml) =>
  zipSync({
    mimetype: strToU8("application/vnd.oasis.opendocument.text"),
    "content.xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
        `xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text>${bodyXml}</office:text></office:body></office:document-content>`,
    ),
  });
const odt = await readDocument(
  "brief.odt",
  makeOdt(
    '<text:h text:outline-level="1">Les Matematika</text:h>' +
      '<text:p>Untuk siswa <text:span>SMP</text:span> &amp; SMA.<text:line-break/>Jadwal sore.</text:p>' +
      "<text:p/>" +
      '<text:h text:outline-level="2">Fitur</text:h>' +
      "<text:list><text:list-item><text:p>Daftar<text:s/>kelas</text:p></text:list-item><text:list-item><text:p>Bayar</text:p></text:list-item></text:list>",
  ),
);
check(
  odt.kind === "text" && odt.text === "# Les Matematika\n\nUntuk siswa SMP & SMA.\nJadwal sore.\n\n## Fitur\n\n- Daftar kelas\n- Bayar",
  ".odt dibaca: judul jadi #, baris baru, spasi khusus, dan daftar tetap terbaca",
);
check((await refusal(() => readDocument("rusak.odt", bytes("bukan odt")))).status === 415, ".odt yang isinya bukan OpenDocument ditolak (415)");
check((await refusal(() => readDocument("kosong.odt", makeOdt("<text:p/>")))).status === 422, ".odt tanpa teks ditolak (422)");

// RTF as WordPad writes it: font and colour tables, an ignorable {\*...} group, Windows-1252 bytes as \'hh, and
// Unicode as \uN followed by a fallback character.
const rtf = await readDocument(
  "catatan.rtf",
  bytes(
    "{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Calibri;}}{\\colortbl ;\\red0\\green0\\blue255;}\r\n" +
      "{\\*\\generator Riched20 10.0.22621}\\viewkind4\\uc1\\pard\\b\\f0\\fs28 Toko Kue\\b0\\fs22\\par\r\n" +
      "Harga \\'b1 5 ribu, caf\\'e9 di Purwokerto.\\par\r\n" +
      "Baris satu\\line baris dua\\tab dan \\{kurung\\} \\\\ garis.\\par\r\n" +
      "Mata uang \\u8364? euro.\\par\r\n}",
  ),
);
check(
  rtf.kind === "text" && rtf.text === "Toko Kue\nHarga ± 5 ribu, café di Purwokerto.\nBaris satu\nbaris dua dan {kurung} \\ garis.\nMata uang € euro.",
  ".rtf dibaca: tabel font dan warna dilewati, \\'hh dan \\u jadi huruf yang benar",
);
check((await refusal(() => readDocument("palsu.rtf", bytes("teks biasa")))).status === 415, ".rtf yang isinya bukan RTF ditolak (415)");
check((await refusal(() => readDocument("kosong.rtf", bytes("{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\par}")))).status === 422, ".rtf tanpa teks ditolak (422)");

/** A PDF with one page per content stream, Helvetica as its font, and a correct cross-reference table. */
function makePdf(pageStreams) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", null];
  const kids = [];
  for (const stream of pageStreams) {
    const page = objects.length + 1;
    kids.push(`${page} 0 R`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${page + 1} 0 R /Resources << /Font << /F1 ${page + 2} 0 R >> >> >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${kids.length} >>`;
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return bytes(pdf);
}
const textPage = (...lines) => `BT /F1 20 Tf 72 760 Td ${lines.map((l) => `(${l}) Tj 0 -30 Td`).join(" ")} ET`;

const pdf = await readDocument("PRD.pdf", makePdf([textPage("PRD Toko Kue", "Pesan lewat WA."), textPage("Halaman dua")]));
check(
  pdf.kind === "text" && pdf.text.includes("PRD Toko Kue") && pdf.text.includes("Pesan lewat WA.") && pdf.text.includes("Halaman dua"),
  ".pdf berisi teks: teks setiap halaman terbaca",
);
check(pdf.text.indexOf("PRD Toko Kue") < pdf.text.indexOf("Halaman dua"), ".pdf: halaman dibaca berurutan");
const scanned = await refusal(() => readDocument("pindaian.pdf", makePdf(["0 0 1 rg 72 72 300 300 re f"])));
check(scanned.status === 422 && scanned.message.includes("pindai"), ".pdf hasil pindai (tanpa teks) ditolak (422) dengan pesan bahwa teksnya tidak terbaca");
check((await refusal(() => readDocument("palsu.pdf", bytes("bukan PDF")))).status === 415, ".pdf yang isinya bukan PDF ditolak (415)");
check((await refusal(() => readDocument("putus.pdf", bytes("%PDF-1.4\n1 0 obj\n<< /Type")))).status === 415, ".pdf yang terpotong ditolak (415), bukan membuat server macet");

// ---------- the "Reference documents" part of every agent's instructions ----------

let refCount = 0;
/** A reference as the project lists it; `text` is what was read from it. */
const docRef = (name, text, extra = {}) => ({
  ref: { id: `r_${String(++refCount).padStart(4, "0")}`, name, kind: "text", size: text.length, addedAt: "2026-11-18T00:00:00.000Z", chars: text.length, summary: null, caption: "", ...extra },
  text,
});
const section = (docs, opts = {}) =>
  referenceSection(
    docs.map((d) => d.ref),
    (ref) => docs.find((d) => d.ref.id === ref.id)?.text ?? "",
    { projectId: "p_ab12", images: false, ...opts },
  );

check(section([]) === "", "tanpa acuan: bagian acuan kosong, instruksi agen tidak berubah");
const shortDoc = docRef("PRD Toko Kue.docx", "# PRD Toko Kue\n\nPesan lewat WA.");
const oneDoc = section([shortDoc]);
check(oneDoc.includes("PRD Toko Kue.docx") && oneDoc.includes(shortDoc.ref.id) && oneDoc.includes("# PRD Toko Kue\n\nPesan lewat WA."), "satu dokumen pendek: nama, id, dan teks utuhnya masuk");
check(/reference/i.test(oneDoc) && /brief|choices/i.test(oneDoc), "bagian acuan menjelaskan bahwa pilihan pengguna di BWA tetap didahulukan");

check(FULL_TEXT_BUDGET === 30_000, "batas teks utuh per pekerjaan agen: 30.000 huruf");
const exact = docRef("pas.txt", "a".repeat(30_000));
check(section([exact]).includes("a".repeat(30_000)) && summariesNeeded([exact.ref]).length === 0, "dokumen tepat 30.000 huruf masih dikirim utuh");
const over = docRef("panjang.pdf", `AWAL ${"b".repeat(30_000)}`, { summary: "RINGKASAN DOKUMEN PANJANG" });
const overSection = section([over]);
check(!overSection.includes("b".repeat(1000)) && overSection.includes("RINGKASAN DOKUMEN PANJANG"), "dokumen lebih dari 30.000 huruf: dikirim ringkasannya, bukan teks utuhnya");
check(
  overSection.includes("get_reference_doc") && overSection.includes(over.ref.id) && overSection.includes('"p_ab12"') && overSection.includes("30.005"),
  "dokumen yang diringkas: disebut panjang aslinya dan cara membacanya dengan get_reference_doc (project_id dan ref_id)",
);
const bigDoc = docRef("besar.docx", "B".repeat(25_000));
const midDoc = docRef("sedang.pdf", "M".repeat(10_000), { summary: "ringkasan sedang" });
const smallDoc = docRef("kecil.txt", "K".repeat(3_000));
const mixed = section([bigDoc, midDoc, smallDoc]);
check(
  mixed.includes("B".repeat(25_000)) && !mixed.includes("M".repeat(100)) && mixed.includes("ringkasan sedang") && mixed.includes("K".repeat(3_000)),
  "beberapa dokumen: yang muat dikirim utuh berurutan, yang tidak muat diringkas, dokumen kecil sesudahnya tetap utuh",
);
check(
  summariesNeeded([bigDoc.ref, { ...midDoc.ref, summary: null }, smallDoc.ref]).map((r) => r.id).join() === midDoc.ref.id,
  "perlu diringkas: hanya dokumen yang tidak muat dan belum punya ringkasan",
);
check(summariesNeeded([bigDoc.ref, midDoc.ref, smallDoc.ref]).length === 0, "dokumen yang sudah punya ringkasan tidak diringkas lagi");

const unsummarised = docRef("belum.pdf", `PEMBUKA ${"x".repeat(2_992)}SETELAH-3000 ${"y".repeat(30_000)}`);
const fallback = section([unsummarised]);
check(
  fallback.includes("PEMBUKA") && !fallback.includes("SETELAH-3000") && !fallback.includes("null") && fallback.includes("get_reference_doc"),
  "dokumen panjang tanpa ringkasan (pekerjaan ringkasnya gagal): dikirim 3.000 huruf pertamanya, bukan null",
);

const styleShot = docRef("gaya-pastel.png", "", { kind: "image", mime: "image/png", chars: 0, caption: "Warna pastel, huruf bulat." });
const bareShot = docRef("tanpa-keterangan.jpg", "", { kind: "image", mime: "image/jpeg", chars: 0 });
check(section([styleShot, bareShot]) === "", "agen selain Website: gambar acuan tidak disebut sama sekali");
check(!section([shortDoc, styleShot]).includes("gaya-pastel.png"), "agen selain Website: dokumen tetap dikirim, gambarnya tidak");
const withImages = section([shortDoc, styleShot, bareShot], { images: true });
check(
  withImages.includes("gaya-pastel.png") && withImages.includes(styleShot.ref.id) && withImages.includes("Warna pastel, huruf bulat.") && withImages.includes("get_reference_image"),
  "agen Website: gambar acuan disebut dengan id, keterangan, dan cara melihatnya (get_reference_image)",
);
check(withImages.includes("tanpa-keterangan.jpg") && /no description/i.test(withImages), "gambar tanpa keterangan tetap disebut, dengan tanda belum ada keterangan");
check(section([styleShot], { images: true }).includes("gaya-pastel.png"), "agen Website: gambar saja (tanpa dokumen) tetap membuat bagian acuan");

// ---------- the assessment: how complete the imported documents are, and where to start ----------

const KEYS = ["problem", "users", "features", "screens", "tech", "constraints"];
const allPresent = KEYS.map((key) => ({ key, present: true, note: `ada: ${key}` }));
const full = normalizeAssessment({ checklist: allPresent, start: "path", reason: "PRD-nya lengkap." });
check(full.checklist.map((i) => i.key).join() === KEYS.join() && full.checklist.every((i) => i.present), "penilaian rapi: enam butir dalam urutan tetap, semuanya ada");
check(full.checklist[2].note === "ada: features" && full.start === "path" && full.reason === "PRD-nya lengkap.", "penilaian rapi: catatan, usulan titik mulai, dan alasannya dipakai");

const keyed = normalizeAssessment({
  checklist: { problem: { status: "ada", note: "jelas" }, users: "kurang", features: { present: "yes" }, screens: false, tech: { status: "missing" }, budget: true },
  start: "idea",
});
check(
  keyed.checklist.map((i) => `${i.key}:${i.present}`).join() === "problem:true,users:false,features:true,screens:false,tech:false,constraints:false",
  "penilaian tidak rapi: daftar periksa berbentuk objek, status berupa kata (ada, kurang, yes, missing) tetap terbaca",
);
check(keyed.checklist[0].note === "jelas" && !keyed.checklist.some((i) => i.key === "budget"), "penilaian tidak rapi: catatan terbaca, kunci asing dibuang");
const sparse = normalizeAssessment({ checklist: [{ key: "problem", present: true, note: "x".repeat(500) }] });
check(sparse.checklist.length === 6 && sparse.checklist.filter((i) => i.present).length === 1, "butir yang tidak dijawab AI dianggap kurang");
check(sparse.checklist[0].note.length === 200, "catatan butir dipotong menjadi 200 huruf");
check(normalizeAssessment({ checklist: allPresent, start: "langsung coding" }).start === "idea", "titik mulai yang tidak sah: kembali ke Ide");
const garbage = normalizeAssessment("bukan json");
check(garbage.checklist.length === 6 && garbage.checklist.every((i) => !i.present) && garbage.start === "idea", "jawaban yang bukan objek: semua butir kurang, mulai dari Ide");

/** A checklist with everything present except the given keys. */
const without = (...missing) => KEYS.map((key) => ({ key, present: !missing.includes(key), note: "" }));
check(normalizeAssessment({ checklist: without("tech", "constraints"), start: "path" }).start === "path", "pengaman: pilihan jalur cukup dengan masalah, pengguna, fitur, dan layar (teknologi dan batasan boleh kurang)");
const noScreens = normalizeAssessment({ checklist: without("screens"), start: "path", reason: "lengkap" });
check(noScreens.start === "topology", "pengaman: usulan pilihan jalur tanpa layar diturunkan ke Peta fitur");
check(noScreens.reason.includes("lengkap") && /layar/i.test(noScreens.reason), "pengaman: alasan menjelaskan kenapa usulannya diturunkan");
check(/Dimulai dari Peta fitur karena/.test(noScreens.reason), "pengaman: alasannya memakai nama tahap yang tampil (Peta fitur)");
check(normalizeAssessment({ checklist: without("users"), start: "topology" }).start === "idea", "pengaman: usulan Peta fitur tanpa pengguna diturunkan ke Ide");
check(normalizeAssessment({ checklist: without("features"), start: "path" }).start === "idea", "pengaman: usulan pilihan jalur tanpa fitur turun sampai Ide");
check(normalizeAssessment({ checklist: allPresent, start: "idea" }).start === "idea", "pengaman: usulan Ide untuk dokumen lengkap tidak dinaikkan");

// ---------- every place that tells the assistant about brain jobs names the reference tools ----------

{
  const bridgeSrc = fs.readFileSync("bridge/mcp-server.mjs", "utf8");
  const instructions = bridgeSrc.slice(bridgeSrc.indexOf("const INSTRUCTIONS"), bridgeSrc.indexOf("const server = new McpServer"));
  const brainPrompt = bridgeSrc.slice(bridgeSrc.indexOf('"jadi_otak"'), bridgeSrc.indexOf('"kerjakan_task"'));
  const startSkill = fs.readFileSync("plugins/bwa/skills/start/SKILL.md", "utf8");
  const allowed = startSkill.split("\n").find((l) => l.startsWith("allowed-tools:")) ?? "";
  const codexSkill = fs.readFileSync("plugins/bwa/codex/SKILL.md", "utf8");
  // The job text an assistant really receives when INPUT lists references, taken from the queue as a worker would.
  const pending = chatViaBrain({ agent: "idea", system: "s", user: "u", references: { projectId: "p_ab12" } }, 30).catch(() => {});
  const delivery = await waitForJob("penguji", 1);
  failJob("penguji", delivery?.id ?? "", "selesai diuji");
  await pending;
  check(REFERENCE_TOOLS.join(" ") === "get_reference_doc get_reference_image", "daftar alat acuan ada di satu tempat, dua alat");
  const places = {
    "instruksi jembatan MCP": (t) => instructions.includes(t),
    "prompt jadi_otak": (t) => brainPrompt.includes(t),
    "pendaftaran alat di jembatan": (t) => bridgeSrc.includes(`"${t}",`),
    "BRAIN_STARTER (Codex)": (t) => BRAIN_STARTER.includes(t),
    "allowed-tools di /bwa": (t) => allowed.includes(`mcp__bwa__${t}`),
    "aturan otak di /bwa": (t) => startSkill.replace(allowed, "").includes(t),
    "aturan otak di $bwa (Codex)": (t) => codexSkill.includes(t),
    "teks pekerjaan otak dari brainQueue": (t) => (delivery?.markdown ?? "").includes(t),
  };
  for (const [place, has] of Object.entries(places)) {
    const missing = REFERENCE_TOOLS.filter((t) => !has(t));
    check(missing.length === 0, `${place} menyebut alat acuan${missing.length ? ` (kurang: ${missing.join(", ")})` : ""}`);
  }
}

// ---------- the references API: a project's imported documents and pictures ----------

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-import-test-"));
const base64 = (data) => Buffer.from(data).toString("base64");

/** Starts a private BWA server on a throwaway data folder, runs `body` with an API helper, and stops it again. */
async function withServer(body) {
  const port = Number(process.env.IMPORT_TEST_PORT || 3916);
  const url = `http://127.0.0.1:${port}`;
  const data = path.join(scratch, "data");
  const root = path.resolve(import.meta.dirname, "..");
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), BWA_DATA_DIR: data, BWA_DOCUMENTS_DIR: path.join(scratch, "Documents") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  let stopping = false;
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  server.once("exit", (code) => {
    if (!stopping) console.log(`\n✗ server BWA berhenti sendiri (kode ${code}). Log terakhir:\n${log.slice(-3000)}`);
  });
  const api = async (method, p, payload) => {
    const res = await fetch(`${url}/api${p}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const json = await res.json();
    return res.ok ? json : { ...json, status: res.status };
  };
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await api("GET", "/health")).ok) break;
      } catch {
        /* not up yet */
      }
      if (i > 80) throw new Error(`BWA server tidak menyala:\n${log}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    /** A streaming agent run, as the screen starts it: resolves with its last NDJSON event. */
    const runAgent = async (p, payload = {}) => {
      const res = await fetch(`${url}/api${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) return { type: "error", status: res.status, ...(await res.json()) };
      return (await res.text()).trim().split("\n").map((line) => JSON.parse(line)).at(-1);
    };
    /** A stand-in for the user's assistant in brain mode: takes the next job, and answers or fails it. */
    const brain = {
      next: async () => (await api("POST", "/agent/brain/wait", { agent: "claude-code", waitSec: 15 })).job,
      answer: (job, output) => api("POST", `/agent/brain/jobs/${job.id}/result`, { agent: "claude-code", output }),
      fail: (job) => api("POST", `/agent/brain/jobs/${job.id}/fail`, { agent: "claude-code", reason: "cukup dilihat isinya" }),
    };
    /** The real MCP bridge, connected like Claude Code connects to it. */
    const mcp = async () => {
      const client = new Client({ name: "claude-code", version: "0.0.0" });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [path.join(root, "bridge", "mcp-server.mjs")],
          env: { ...process.env, BWA_URL: url, BWA_AGENT_NAME: "" },
        }),
      );
      return client;
    };
    await body({ api, data, runAgent, brain, mcp });
  } finally {
    stopping = true;
    server.kill();
    await new Promise((r) => (server.exitCode !== null ? r() : server.once("exit", r)));
  }
}

try {
  await withServer(async ({ api, data, runAgent, brain, mcp }) => {
    const project = await api("POST", "/projects", { prompt: "Toko kue Bu Sari" });
    const refsDir = path.join(data, "references", project.id);
    const prd = makeDocx(wPara("PRD Toko Kue", "Heading1") + wPara("Pelanggan memesan kue lewat WA."));

    const added = await api("POST", `/projects/${project.id}/references`, { name: "PRD.docx", data: base64(prd) });
    check(added.name === "PRD.docx" && added.kind === "text" && added.size === prd.length, "unggah .docx: acuan baru dengan nama, jenis, dan ukurannya");
    check(added.chars === "# PRD Toko Kue\n\nPelanggan memesan kue lewat WA.".length, "unggah .docx: jumlah huruf teks hasil bacaan tercatat");
    const listed = await api("GET", `/projects/${project.id}/references`);
    check(listed.length === 1 && listed[0].id === added.id, "daftar acuan berisi dokumen yang baru diunggah");
    check(!!added.id && (await api("GET", `/projects/${project.id}`)).references?.[0]?.id === added.id, "acuan ikut tersimpan di data proyek");
    const saved = fs.existsSync(refsDir) ? fs.readdirSync(refsDir).sort() : [];
    check(saved.length === 2 && saved.some((f) => f.endsWith(".docx")) && saved.some((f) => f.endsWith(".txt")), "berkas asli dan teks hasil bacaannya disimpan di folder data references/<proyek>");

    // The same name again: the screen asks the user whether to replace the old one or keep both.
    const prd2 = makeDocx(wPara("PRD Toko Kue versi 2", "Heading1") + wPara("Sekarang juga bisa pesan lewat situs."));
    const clash = await api("POST", `/projects/${project.id}/references`, { name: "PRD.docx", data: base64(prd2) });
    check(clash.status === 409 && clash.code === "name-taken" && clash.existing?.id === added.id, "nama yang sama tanpa pilihan: 409 berisi acuan lama, supaya layar bisa bertanya");
    check((await api("GET", `/projects/${project.id}/references`)).length === 1, "nama yang sama tanpa pilihan: belum ada yang berubah");
    const kept = await api("POST", `/projects/${project.id}/references`, { name: "PRD.docx", data: base64(prd2), conflict: "keep" });
    check(kept.name === "PRD (2).docx", 'pilihan "simpan keduanya": yang baru menjadi "PRD (2).docx"');
    const replaced = await api("POST", `/projects/${project.id}/references`, { name: "PRD.docx", data: base64(prd2), conflict: "replace" });
    const afterReplace = await api("GET", `/projects/${project.id}/references`);
    check(
      afterReplace.map((r) => r.name).sort().join("|") === "PRD (2).docx|PRD.docx" && afterReplace.find((r) => r.name === "PRD.docx")?.id === replaced.id,
      'pilihan "ganti": PRD.docx sekarang berisi versi baru, acuan lain tetap',
    );
    check(!fs.readdirSync(refsDir).some((f) => f.startsWith(added.id)), 'pilihan "ganti": berkas acuan lama ikut dihapus dari folder data');

    const before = fs.readdirSync(refsDir).length;
    const exeUpload = await api("POST", `/projects/${project.id}/references`, { name: "setup.exe", data: base64(bytes("MZ")) });
    check(exeUpload.status === 415 && exeUpload.error.includes("setup.exe"), "unggah .exe lewat API: 415 dengan pesan yang menyebut berkasnya");
    check(fs.readdirSync(refsDir).length === before && (await api("GET", `/projects/${project.id}/references`)).length === 2, "berkas yang ditolak tidak meninggalkan apa pun");
    check((await api("POST", `/projects/${project.id}/references`, { name: "brief.txt" })).status === 400, "unggah tanpa isi berkas: 400");
    check((await api("POST", "/projects/p_0000/references", { name: "a.txt", data: base64(bytes("halo")) })).status === 404, "unggah ke proyek yang tidak ada: 404");

    const picture = await api("POST", `/projects/${project.id}/references`, { name: "contoh-gaya.png", data: base64(PNG) });
    check(picture.kind === "image" && picture.mime === "image/png" && picture.chars === 0 && picture.caption === "", "unggah .png: acuan gambar tanpa teks dan tanpa keterangan");
    check(fs.readdirSync(refsDir).filter((f) => f.startsWith(picture.id)).length === 1, "gambar disimpan sekali, tanpa berkas teks");
    const captioned = await api("PATCH", `/projects/${project.id}/references/${picture.id}`, { caption: "  Warna pastel, huruf bulat, banyak foto kue.  " });
    check(captioned.caption === "Warna pastel, huruf bulat, banyak foto kue.", "keterangan gambar disimpan, tanpa spasi di tepinya");
    check((await api("GET", `/projects/${project.id}/references`)).find((r) => r.id === picture.id)?.caption === captioned.caption, "keterangan gambar ikut di daftar acuan");
    const long = await api("PATCH", `/projects/${project.id}/references/${picture.id}`, { caption: "a".repeat(900) });
    check(long.caption?.length === 500, "keterangan yang terlalu panjang dipotong menjadi 500 huruf");
    check((await api("PATCH", `/projects/${project.id}/references/${replaced.id}`, { caption: "x" })).status === 400, "keterangan untuk dokumen teks ditolak (400): keterangan hanya untuk gambar");
    check((await api("PATCH", `/projects/${project.id}/references/r_0000`, { caption: "x" })).status === 404, "keterangan untuk acuan yang tidak ada: 404");

    const removed = await api("DELETE", `/projects/${project.id}/references/${kept.id}`);
    const afterDelete = await api("GET", `/projects/${project.id}/references`);
    check(removed.ok === true && !afterDelete.some((r) => r.id === kept.id) && afterDelete.length === 2, "hapus acuan: hilang dari daftar, acuan lain tetap");
    check(!fs.readdirSync(refsDir).some((f) => f.startsWith(kept.id)), "hapus acuan: berkas asli dan teksnya ikut terhapus");
    check(fs.readdirSync(refsDir).some((f) => f.startsWith(replaced.id)), "hapus acuan: berkas acuan lain tidak tersentuh");
    check((await api("DELETE", `/projects/${project.id}/references/${kept.id}`)).status === 404, "hapus acuan yang sudah tidak ada: 404");

    // At most 20 references per project.
    const full = await api("POST", "/projects", { prompt: "Proyek dengan banyak acuan" });
    for (let n = 1; n <= 20; n++) await api("POST", `/projects/${full.id}/references`, { name: `catatan-${n}.txt`, data: base64(bytes(`Catatan ${n}`)) });
    check((await api("GET", `/projects/${full.id}/references`)).length === 20, "20 acuan bisa disimpan");
    const tooMany = await api("POST", `/projects/${full.id}/references`, { name: "catatan-21.txt", data: base64(bytes("Catatan 21")) });
    check(tooMany.status === 409 && tooMany.code === "limit" && tooMany.error.includes("20"), "acuan ke-21 ditolak (409) dengan pesan yang menyebut batas 20");
    const swap = await api("POST", `/projects/${full.id}/references`, { name: "catatan-3.txt", data: base64(bytes("Catatan 3, versi baru")), conflict: "replace" });
    check(swap.name === "catatan-3.txt" && (await api("GET", `/projects/${full.id}/references`)).length === 20, "saat penuh, mengganti acuan yang sudah ada tetap boleh");
    const keepWhenFull = await api("POST", `/projects/${full.id}/references`, { name: "catatan-3.txt", data: base64(bytes("lagi")), conflict: "keep" });
    check(keepWhenFull.status === 409 && keepWhenFull.code === "limit", 'saat penuh, "simpan keduanya" ditolak karena menambah jumlah');

    check(fs.existsSync(path.join(data, "references", full.id)), "sebelum proyek dihapus, folder acuannya ada");
    await api("DELETE", `/projects/${full.id}`);
    check(!fs.existsSync(path.join(data, "references", full.id)), "hapus proyek: seluruh folder acuannya ikut dihapus");
    check(fs.existsSync(refsDir), "hapus proyek: acuan proyek lain tidak tersentuh");

    // ---------- every agent's job carries the references, as the assistant receives it ----------
    const les = await api("POST", "/projects", { prompt: "Les matematika online" });
    const upload = (name, content) => api("POST", `/projects/${les.id}/references`, { name, data: base64(content) });
    await upload("brief-singkat.txt", bytes("BRIEF-SINGKAT: les untuk siswa SMP, kelas sore."));
    const silabus = await upload("silabus.txt", bytes(`SILABUS-AWAL ${"materi aljabar ".repeat(2_500)}`));
    await upload("gaya.png", PNG);
    /** The INPUT part of a job, and the rules above SYSTEM that say which tools it may use. */
    const partsOf = (job) => {
      const md = job?.markdown ?? "";
      return { rules: md.slice(0, md.indexOf("## SYSTEM")), input: md.slice(md.indexOf("## INPUT")), md };
    };
    const carriesReferences = (job) => {
      const { input } = partsOf(job);
      return input.includes("BRIEF-SINGKAT: les untuk siswa SMP") && input.includes("RINGKASAN-SILABUS") && !input.includes("materi aljabar materi aljabar materi aljabar");
    };

    const exploring = runAgent(`/projects/${les.id}/agents/idea/explore`);
    const summaryJob = await brain.next();
    check(/reference\.summary/.test(summaryJob?.markdown ?? "") && summaryJob.markdown.includes("SILABUS-AWAL"), "dokumen panjang: pekerjaan pertama adalah meringkasnya, dengan teks dokumennya");
    await brain.answer(summaryJob, "RINGKASAN-SILABUS: aljabar dan geometri untuk kelas 7 sampai 9.");
    const exploreJob = await brain.next();
    check(carriesReferences(exploreJob), "Ide (jelajah): membawa dokumen pendek utuh dan ringkasan dokumen panjang, bukan teks panjangnya");
    check(partsOf(exploreJob).input.includes("get_reference_doc") && partsOf(exploreJob).input.includes(silabus.id), "Ide (jelajah): menunjuk get_reference_doc untuk dokumen yang diringkas");
    check(partsOf(exploreJob).rules.includes("get_reference_doc") && partsOf(exploreJob).rules.includes(`"${les.id}"`), "aturan pekerjaan mengizinkan get_reference_doc untuk proyek ini");
    check(!partsOf(exploreJob).md.includes("gaya.png"), "Ide (jelajah): gambar acuan tidak disebut");
    await brain.fail(exploreJob);
    await exploring;
    check((await api("GET", `/projects/${les.id}/references`)).find((r) => r.id === silabus.id)?.summary?.startsWith("RINGKASAN-SILABUS"), "ringkasan disimpan bersama acuannya");

    // The other agents need an idea, a brief, a topology and a website folder: set through the API.
    const patched = await api("PATCH", `/projects/${les.id}`, {
      idea: { title: "Les Matematika", summary: "Les sore untuk SMP", dimensions: [{ label: "Bentuk kelas", options: [{ label: "Kelompok kecil" }] }] },
      brief: { name: "Les Matematika", oneLiner: "Les sore untuk SMP" },
    });
    if (!patched.idea || !patched.brief) console.log(`  (persiapan: PATCH ide dan brief gagal: ${JSON.stringify(patched).slice(0, 300)})`);
    await api("PUT", `/projects/${les.id}/topology`, { nodes: [{ id: "kelas", label: "Daftar kelas" }], edges: [] });
    await api("POST", `/projects/${les.id}/website`);
    const agents = [
      ["Ide (brief)", "/agents/idea/brief", 1],
      ["Topologi", "/agents/topology/generate", 1],
      ["Task", "/agents/tasks/generate", 1],
      ["PRD", "/agents/prd/generate", 2],
      ["Website", "/agents/website/build", 1],
    ];
    const jobsOf = {};
    for (const [label, route, jobCount] of agents) {
      const running = runAgent(`/projects/${les.id}${route}`);
      const jobs = [];
      for (let n = 0; n < jobCount; n++) jobs.push(await brain.next());
      jobsOf[label] = jobs;
      // No job at all means the route refused before asking the brain: say why, instead of failing obscurely.
      if (jobs.some((j) => !j)) console.log(`  (${label}: tidak ada pekerjaan; jawaban rute: ${JSON.stringify(await running)})`);
      check(jobs.every((j) => j && !/reference\.summary/.test(j.markdown)), `${label}: ringkasan tidak dibuat ulang`);
      check(jobs.every(carriesReferences), `${label}: ${jobCount > 1 ? "setiap pekerjaannya membawa" : "membawa"} dokumen acuan`);
      for (const j of jobs) if (j) await brain.fail(j);
      await running;
    }
    const site = partsOf(jobsOf.Website[0]);
    check(site.input.includes("gaya.png") && site.input.includes("get_reference_image"), "Website: gambar acuan disebut dengan cara melihatnya");
    check(site.rules.includes("get_reference_doc") && site.rules.includes("get_reference_image"), "Website: aturan pekerjaannya mengizinkan alat acuan di samping alat website");
    check(!partsOf(jobsOf.Topologi[0]).md.includes("gaya.png"), "Topologi: gambar acuan tidak disebut");

    const plain = await api("POST", "/projects", { prompt: "Proyek tanpa acuan" });
    const plainRun = runAgent(`/projects/${plain.id}/agents/idea/explore`);
    const plainJob = await brain.next();
    check(!/reference/i.test(partsOf(plainJob).md), "proyek tanpa acuan: pekerjaannya tidak menyebut acuan sama sekali");
    await brain.fail(plainJob);
    await plainRun;

    // ---------- the assistant reads references through BWA's MCP tools ----------
    const client = await mcp();
    try {
      const call = async (name, args) => {
        const res = await client.callTool({ name, arguments: args });
        return { content: res.content, text: res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), isError: !!res.isError };
      };
      const tools = (await client.listTools()).tools;
      check(
        REFERENCE_TOOLS.every((name) => tools.some((t) => t.name === name && t.annotations?.readOnlyHint === true)),
        "jembatan MCP mendaftarkan get_reference_doc dan get_reference_image sebagai alat baca saja",
      );
      const silabusRef = (await api("GET", `/projects/${les.id}/references`)).find((r) => r.name === "silabus.txt");
      const parts = Math.ceil(silabusRef.chars / 20_000);
      const part1 = await call("get_reference_doc", { project_id: les.id, ref_id: silabusRef.id });
      check(!part1.isError && part1.text.includes("SILABUS-AWAL") && part1.text.includes(`1 of ${parts}`), "get_reference_doc tanpa nomor bagian: bagian pertama, dengan jumlah bagiannya");
      const part2 = await call("get_reference_doc", { project_id: les.id, ref_id: silabusRef.id, part: 2 });
      check(!part2.isError && part2.text.includes(`2 of ${parts}`) && !part2.text.includes("SILABUS-AWAL"), "get_reference_doc bagian 2: lanjutan teksnya, bukan awal lagi");
      const beyond = await call("get_reference_doc", { project_id: les.id, ref_id: silabusRef.id, part: parts + 1 });
      check(beyond.isError && beyond.text.includes(String(parts)), "get_reference_doc bagian yang tidak ada: galat yang menyebut jumlah bagiannya");
      const briefRef = (await api("GET", `/projects/${les.id}/references`)).find((r) => r.name === "brief-singkat.txt");
      const whole = await call("get_reference_doc", { project_id: les.id, ref_id: briefRef.id });
      check(whole.text.includes("BRIEF-SINGKAT: les untuk siswa SMP, kelas sore.") && whole.text.includes("1 of 1"), "get_reference_doc dokumen pendek: seluruh teks dalam satu bagian");
      const styleRef = (await api("GET", `/projects/${les.id}/references`)).find((r) => r.name === "gaya.png");
      check((await call("get_reference_doc", { project_id: les.id, ref_id: styleRef.id })).text.includes("get_reference_image"), "get_reference_doc untuk gambar: diarahkan ke get_reference_image");
      check((await call("get_reference_doc", { project_id: les.id, ref_id: "r_0000" })).isError, "get_reference_doc untuk acuan yang tidak ada: galat");

      await api("PATCH", `/projects/${les.id}/references/${styleRef.id}`, { caption: "Warna pastel, sudut membulat." });
      const seen = await call("get_reference_image", { project_id: les.id, ref_id: styleRef.id });
      const image = seen.content.find((c) => c.type === "image");
      check(!seen.isError && image?.mimeType === "image/png" && image?.data === base64(PNG), "get_reference_image: gambarnya dikirim sebagai konten gambar MCP");
      check(seen.text.includes("gaya.png") && seen.text.includes("Warna pastel, sudut membulat."), "get_reference_image: nama dan keterangan ikut dikirim sebagai teks");
      check((await call("get_reference_image", { project_id: les.id, ref_id: briefRef.id })).text.includes("get_reference_doc"), "get_reference_image untuk dokumen: diarahkan ke get_reference_doc");
      const hugePng = new Uint8Array(4 * 1024 * 1024);
      hugePng.set(PNG);
      const huge = await upload("foto-besar.png", hugePng);
      await api("PATCH", `/projects/${les.id}/references/${huge.id}`, { caption: "Foto toko dari depan." });
      const tooBig = await call("get_reference_image", { project_id: les.id, ref_id: huge.id });
      check(!tooBig.content.some((c) => c.type === "image") && tooBig.text.includes("Foto toko dari depan."), "gambar terlalu besar untuk asisten: dikirim keterangannya saja, dengan penjelasan");
    } finally {
      await client.close().catch(() => {});
    }

    // ---------- assessing imported documents, then starting where the user chose ----------
    const PRD_TEXT = "PRD-TOKO: Toko kue Bu Sari. Masalah: pesanan lewat WA berantakan. Pengguna: pelanggan dan Bu Sari. Fitur: katalog, pesan, bayar. Layar: beranda, katalog, keranjang.";
    const newImport = async (prompt) => {
      const p = await api("POST", "/projects", { prompt });
      await api("POST", `/projects/${p.id}/references`, { name: "PRD.txt", data: base64(bytes(PRD_TEXT)) });
      return p;
    };
    const assessWith = async (projectId, answer) => {
      const running = runAgent(`/projects/${projectId}/agents/import/assess`);
      const job = await brain.next();
      await brain.answer(job, JSON.stringify(answer));
      return { job, last: await running };
    };
    const everything = { checklist: KEYS.map((key) => ({ key, present: true, note: "ada" })), start: "path", reason: "PRD-nya lengkap." };

    const onlyPicture = await api("POST", "/projects", { prompt: "Hanya gambar" });
    await api("POST", `/projects/${onlyPicture.id}/references`, { name: "contoh.png", data: base64(PNG) });
    const noText = await runAgent(`/projects/${onlyPicture.id}/agents/import/assess`);
    check(noText.status === 400 && /dokumen/i.test(noText.error), "penilaian tanpa dokumen teks (hanya gambar): 400 dengan pesan yang jelas");

    const toko = await newImport("Toko kue Bu Sari");
    const assessed = await assessWith(toko.id, everything);
    const assessInput = partsOf(assessed.job).input;
    check(/import\.assess/.test(assessed.job.markdown) && assessInput.includes("PRD-TOKO") && KEYS.every((k) => assessed.job.markdown.includes(k)), "penilaian: pekerjaannya membawa dokumen acuan dan meminta keenam butir");
    const savedAssessment = (await api("GET", `/projects/${toko.id}`)).assessment;
    check(assessed.last.type === "done" && savedAssessment?.start === "path" && savedAssessment.checklist.length === 6 && savedAssessment.chosen === null && !!savedAssessment.at, "penilaian: hasilnya tersimpan di proyek, belum ada titik mulai yang dipilih");

    check((await runAgent(`/projects/${toko.id}/agents/import/start`, { start: "coding" })).status === 400, "mulai dari titik yang tidak sah: 400");
    const unassessed = await newImport("Belum dinilai");
    check((await runAgent(`/projects/${unassessed.id}/agents/import/start`, { start: "idea" })).status === 409, "mulai sebelum dokumennya dinilai: 409");

    const fromIdea = await runAgent(`/projects/${toko.id}/agents/import/start`, { start: "idea" });
    const afterIdea = await api("GET", `/projects/${toko.id}`);
    check(fromIdea.type === "done" && afterIdea.stage === "idea" && afterIdea.assessment.chosen === "idea" && afterIdea.brief === null, "mulai dari Ide: tanpa pekerjaan AI, proyek di tahap Ide dengan dokumen sebagai acuan");

    const fromPath = runAgent(`/projects/${toko.id}/agents/import/start`, { start: "path" });
    const briefJob = await brain.next();
    check(/import\.brief/.test(briefJob?.markdown ?? "") && partsOf(briefJob).input.includes("PRD-TOKO"), "mulai dari pilihan jalur: AI menyusun brief dari dokumen acuan");
    await brain.answer(briefJob, JSON.stringify({ name: "Kue Bu Sari", oneLiner: "Pesan kue tanpa ribet.", keyCapabilities: ["katalog", "pesan", "bayar"] }));
    const topoJob = await brain.next();
    check(/topology\.generate/.test(topoJob?.markdown ?? "") && partsOf(topoJob).input.includes("Kue Bu Sari") && partsOf(topoJob).input.includes("PRD-TOKO"), "mulai dari pilihan jalur: lalu agen Topologi memetakan fitur dari brief itu dan dokumen acuan");
    await brain.answer(
      topoJob,
      JSON.stringify({
        nodes: [
          { id: "root", label: "Kue Bu Sari", kind: "product", parentId: null },
          { id: "pesan", label: "Pemesanan", kind: "module", parentId: "root" },
          { id: "katalog", label: "Katalog kue", kind: "feature", parentId: "pesan" },
        ],
        links: [],
      }),
    );
    const pathDone = await fromPath;
    const afterPath = await api("GET", `/projects/${toko.id}`);
    check(
      pathDone.type === "done" && afterPath.brief?.name === "Kue Bu Sari" && afterPath.topology?.nodes.length === 3 && afterPath.stage === "topology" && afterPath.assessment.chosen === "path",
      "mulai dari pilihan jalur: brief dan topologi tersimpan, proyek di tahap Topologi, titik mulai tercatat",
    );
    const overwrite = await runAgent(`/projects/${toko.id}/agents/import/start`, { start: "path" });
    check(overwrite.status === 409 && /brief|topologi/i.test(overwrite.error), "mulai ulang di proyek yang sudah punya brief atau topologi: 409, tidak menimpa diam-diam");

    const kursus = await newImport("Kursus gitar");
    await assessWith(kursus.id, { ...everything, start: "topology" });
    const fromTopology = runAgent(`/projects/${kursus.id}/agents/import/start`, { start: "topology" });
    const kursusBrief = await brain.next();
    await brain.answer(kursusBrief, JSON.stringify({ name: "Gitar Sore", oneLiner: "Kursus gitar." }));
    const topologyDone = await fromTopology;
    const afterTopology = await api("GET", `/projects/${kursus.id}`);
    check(
      topologyDone.type === "done" && afterTopology.brief?.name === "Gitar Sore" && afterTopology.topology === null && afterTopology.assessment.chosen === "topology",
      "mulai dari Topologi: hanya brief yang disusun, topologi dipetakan di langkah berikutnya",
    );
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
