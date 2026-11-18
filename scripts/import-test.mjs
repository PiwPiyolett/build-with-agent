// Import of PRDs, briefs and reference pictures: the readers that turn each kind of file into text, and the
// references API that keeps them with a project.
//   node --import tsx scripts/import-test.mjs
// Every sample file is made inside this test, and everything happens in throwaway folders. Nothing needs the internet,
// and your real projects and settings are never touched.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { readDocument } from "../server/references/extract.ts";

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
    await body({ api, data });
  } finally {
    stopping = true;
    server.kill();
    await new Promise((r) => (server.exitCode !== null ? r() : server.once("exit", r)));
  }
}

try {
  await withServer(async ({ api, data }) => {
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
  });
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
