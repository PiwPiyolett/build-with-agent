// The Website feature's backend: the one folder an AI may write into, the safe-path rules, and the version history.
//   node --import tsx scripts/website-test.mjs
// Everything happens in throwaway folders. Your real projects, settings and Documents are never touched.

import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { assetName, deleteFile, freeAssetPath, listFiles, readFile, writeAsset, writeFile } from "../server/website/files.ts";
import { createSiteFolder, defaultWebsiteRoot, folderName } from "../server/website/folder.ts";
import { annotate, editText } from "../server/website/markup.ts";
import { buildJob, reviseJob } from "../server/agents/website.ts";
import { downloadPhoto, searchPhotos } from "../server/website/photos.ts";
import { applyCredits } from "../server/website/credits.ts";
import { exportZip } from "../server/website/export.ts";
import { strFromU8, unzipSync } from "fflate";
import { listVersions, restoreVersion, snapshot, undo } from "../server/website/versions.ts";

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failures++;
};

/** The HTTP status a call fails with, or "ok" when it does not fail. */
const statusOf = (fn) => {
  try {
    fn();
    return "ok";
  } catch (err) {
    return err?.status ?? `bukan HttpError: ${err?.message}`;
  }
};

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bwa-website-test-"));
const freshDir = (name) => {
  const dir = path.join(scratch, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

try {
  // ---------- files: what the AI may read and write ----------

  const site = freshDir("situs");
  writeFile(site, "index.html", "<h1>Halo</h1>");
  writeFile(site, "css/gaya.css", "h1 { color: red; }");
  check(readFile(site, "index.html").content === "<h1>Halo</h1>", "berkas yang ditulis bisa dibaca kembali");
  check(readFile(site, "css/gaya.css").content === "h1 { color: red; }", "subfolder dibuat sendiri saat menulis");
  check(
    listFiles(site).map((f) => f.path).join(" ") === "css/gaya.css index.html",
    "daftar berkas memakai garis miring biasa dan urut abjad",
  );

  const unsafe = {
    "../luar.html": "naik satu folder",
    "css/../../luar.html": "naik lewat subfolder",
    "..\\luar.html": "naik dengan garis miring terbalik",
    "/luar.html": "jalur absolut",
    "C:/Users/luar.html": "jalur dengan huruf drive",
    "C:luar.html": "huruf drive tanpa garis miring",
    "\\\\server\\bagi\\luar.html": "jalur jaringan (UNC)",
    "CON.html": "nama perangkat Windows CON",
    "gambar/nul.css": "nama perangkat Windows NUL di subfolder",
    "a:b.html": "titik dua (aliran data tersembunyi NTFS)",
    ".htaccess.txt": "berkas tersembunyi",
    ".git/config.txt": "folder tersembunyi",
    "index.html.": "titik di akhir nama yang dibuang Windows",
    "": "jalur kosong",
  };
  for (const [rel, why] of Object.entries(unsafe)) {
    check(statusOf(() => writeFile(site, rel, "x")) === 400, `ditolak: ${why}`);
  }
  check(!fs.existsSync(path.join(scratch, "luar.html")), "tidak ada berkas yang tertulis di luar folder website");

  check(writeFile(site, "./tentang.html", "x").path === "tentang.html", "awalan ./ boleh dan dirapikan");
  writeFile(site, "js\\app.js", "console.log(1)");
  check(listFiles(site).some((f) => f.path === "js/app.js"), "garis miring terbalik dari Windows boleh dan dirapikan");

  // A junction is a folder link any Windows user can make without admin rights. The text of the path looks harmless.
  const outside = freshDir("luar");
  fs.writeFileSync(path.join(outside, "rahasia.txt"), "jangan dibaca");
  fs.symlinkSync(outside, path.join(site, "tautan"), "junction");
  check(statusOf(() => writeFile(site, "tautan/x.html", "x")) === 403, "menulis lewat junction ke luar folder ditolak");
  check(statusOf(() => writeFile(site, "tautan/baru/x.html", "x")) === 403, "membuat subfolder baru lewat junction ditolak");
  check(statusOf(() => readFile(site, "tautan/rahasia.txt")) === 403, "membaca lewat junction ke luar folder ditolak");
  check(statusOf(() => deleteFile(site, "tautan/rahasia.txt")) === 403, "menghapus lewat junction ke luar folder ditolak");
  check(fs.readdirSync(outside).join(" ") === "rahasia.txt", "folder di luar tetap utuh");
  check(!listFiles(site).some((f) => f.path.startsWith("tautan")), "isi junction tidak ikut di daftar berkas");

  // ---------- files: which kinds, and how big ----------

  check(statusOf(() => writeFile(site, "kirim.php", "<?php")) === 415, "jenis berkas di luar daftar ditolak (php)");
  check(statusOf(() => writeFile(site, "LISENSI", "x")) === 415, "berkas tanpa ekstensi ditolak");
  check(statusOf(() => writeFile(site, "gambar/logo.png", "x")) === 415, "gambar tidak bisa ditulis lewat alat teks");
  const MB = 1024 * 1024;
  check(statusOf(() => writeFile(site, "pas.html", "a".repeat(MB))) === "ok", "berkas teks tepat 1 MB boleh");
  check(statusOf(() => writeFile(site, "besar.html", "a".repeat(MB + 1))) === 413, "berkas teks lebih dari 1 MB ditolak");
  check(statusOf(() => writeFile(site, "aksen.html", "é".repeat(600_000))) === 413, "batas dihitung dalam byte, bukan jumlah huruf");

  // Files the user put there themselves.
  fs.mkdirSync(path.join(site, "gambar"), { recursive: true });
  fs.writeFileSync(path.join(site, "gambar", "foto.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(site, "desain.psd"), "punya pengguna");
  fs.writeFileSync(path.join(site, "gambar", "raksasa.jpg"), Buffer.alloc(5 * MB + 1));
  fs.writeFileSync(path.join(site, "panjang.js"), "a".repeat(MB + 1));
  const listed = listFiles(site);
  const foto = listed.find((f) => f.path === "gambar/foto.png");
  check(foto?.kind === "image" && foto.size === 4, "gambar milik pengguna ada di daftar sebagai gambar");
  check(listed.find((f) => f.path === "index.html")?.kind === "text", "halaman ada di daftar sebagai teks");
  check(!listed.some((f) => f.path === "desain.psd"), "berkas di luar daftar jenis tidak ikut didaftar");
  check(!listed.some((f) => f.path === "gambar/raksasa.jpg"), "gambar lebih dari 5 MB tidak ikut didaftar");
  check(readFile(site, "gambar/foto.png").content === undefined, "membaca gambar memberi keterangan, bukan isinya");
  check(statusOf(() => readFile(site, "desain.psd")) === 415, "membaca jenis berkas di luar daftar ditolak");
  check(statusOf(() => readFile(site, "panjang.js")) === 413, "membaca berkas teks lebih dari 1 MB ditolak");

  // ---------- files: pictures the user drops in ----------

  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const shop = freshDir("unggah");
  const saved = writeAsset(shop, "gambar/kue.png", PNG);
  check(saved.kind === "image" && listFiles(shop).some((f) => f.path === "gambar/kue.png" && f.size === PNG.length), "gambar yang diunggah tersimpan dan ada di daftar");
  check(statusOf(() => writeAsset(shop, "gambar/palsu.png", Buffer.from("bukan gambar"))) === 415, "isi yang tidak cocok dengan jenisnya ditolak (teks bernama .png)");
  check(statusOf(() => writeAsset(shop, "gambar/foto.png", JPG)) === 415, "JPEG yang diberi nama .png ditolak");
  check(statusOf(() => writeAsset(shop, "catatan.txt", Buffer.from("x"))) === 415, "berkas teks tidak masuk lewat jalur gambar");
  check(statusOf(() => writeAsset(shop, "gambar/besar.jpg", Buffer.concat([JPG, Buffer.alloc(5 * MB)]))) === 413, "gambar lebih dari 5 MB ditolak");
  check(assetName("Foto Toko Kue (1).JPG") === "foto-toko-kue-1.jpg", "nama gambar dirapikan: huruf kecil, tanpa spasi dan kurung");
  check(assetName("  .png") === "gambar.png" && assetName("Kopi Susu.jpeg") === "kopi-susu.jpeg", "nama kosong menjadi gambar, ekstensi dipertahankan");
  check(assetName("logo.bmp") === null, "jenis gambar di luar daftar tidak diberi nama");
  check(freeAssetPath(shop, "kue.png") === "gambar/kue-2.png" && freeAssetPath(shop, "roti.png") === "gambar/roti.png", "nama gambar yang sudah dipakai mendapat -2");

  // ---------- files: deleting, and things that are not there ----------

  deleteFile(site, "tentang.html");
  check(!listFiles(site).some((f) => f.path === "tentang.html"), "berkas yang dihapus hilang dari daftar");
  check(statusOf(() => deleteFile(site, "tidak-ada.html")) === 404, "menghapus berkas yang tidak ada: 404");
  check(statusOf(() => readFile(site, "tidak-ada.html")) === 404, "membaca berkas yang tidak ada: 404");
  fs.mkdirSync(path.join(site, "folder.html"));
  check(statusOf(() => deleteFile(site, "folder.html")) === 404, "folder yang namanya mirip berkas tidak dihapus");
  check(fs.existsSync(path.join(site, "folder.html")), "folder itu tetap ada");
  check(statusOf(() => deleteFile(site, "desain.psd")) === 415, "berkas milik pengguna di luar daftar jenis tidak bisa dihapus");
  check(fs.existsSync(path.join(site, "desain.psd")), "berkas milik pengguna tetap ada");

  const gone = path.join(scratch, "sudah-dihapus");
  check(statusOf(() => writeFile(gone, "index.html", "x")) === 409, "folder website yang sudah dihapus: 409");
  check(!fs.existsSync(gone), "folder yang sudah dihapus tidak dibuat ulang diam-diam");
  check(statusOf(() => listFiles(gone)) === 409, "daftar berkas dari folder yang sudah dihapus: 409");

  // ---------- folder: where a project's website lives ----------

  check(folderName("Toko Kue Bu Sari") === "Toko Kue Bu Sari", "nama proyek biasa dipakai apa adanya");
  check(folderName('Kafe: "Kopi" / Teh?') === "Kafe Kopi Teh", "huruf yang dilarang Windows diganti spasi");
  check(folderName("  Proyek Akhir...  ") === "Proyek Akhir", "titik dan spasi di ujung dibuang");
  check(folderName(".rahasia") === "rahasia", "titik di depan dibuang, jadi folder tidak tersembunyi");
  check(folderName("CON") === "CON (website)", "nama perangkat Windows diberi akhiran");
  check(folderName("") === "Website" && folderName("???") === "Website", "nama kosong menjadi Website");
  check(folderName("a".repeat(100)).length === 60, "nama dipotong paling panjang 60 huruf");

  const docs = path.join(scratch, "Dokumen", "BWA");
  const first = createSiteFolder(docs, "Toko Kue");
  check(first === path.join(docs, "Toko Kue") && fs.statSync(first).isDirectory(), "folder dibuat, termasuk folder BWA-nya");
  check(createSiteFolder(docs, "Toko Kue") === path.join(docs, "Toko Kue (2)"), "nama yang sudah dipakai mendapat (2)");
  check(createSiteFolder(docs, "Toko Kue") === path.join(docs, "Toko Kue (3)"), "lalu (3)");
  fs.writeFileSync(path.join(docs, "Pameran"), "berkas, bukan folder");
  check(createSiteFolder(docs, "Pameran") === path.join(docs, "Pameran (2)"), "berkas dengan nama sama juga dihindari");

  check(defaultWebsiteRoot({ BWA_DOCUMENTS_DIR: "D:\\Dok" }) === path.join("D:\\Dok", "BWA"), "aplikasi desktop memberi tahu letak Documents");
  check(defaultWebsiteRoot({}) === path.join(os.homedir(), "Documents", "BWA"), "versi web memakai Documents di folder pengguna");

  // ---------- versions: a copy before each change, and Batalkan ----------

  const contentOf = (dir, rel) => readFile(dir, rel).content;
  const pathsIn = (dir) => listFiles(dir).map((f) => f.path).join(" ");

  const live = freshDir("riwayat/situs");
  const store = path.join(scratch, "riwayat", "data");
  fs.writeFileSync(path.join(live, "desain.psd"), "punya pengguna");
  writeFile(live, "index.html", "versi 1");
  const v1 = snapshot(live, store, "Sebelum revisi judul");
  check(v1.n === 1 && v1.fileCount === 1 && v1.label === "Sebelum revisi judul", "salinan pertama bernomor 1 dan mencatat isinya");

  writeFile(live, "index.html", "versi 2");
  writeFile(live, "gaya.css", "h1 {}");
  snapshot(live, store, "Sebelum revisi warna");
  writeFile(live, "index.html", "versi 3");
  deleteFile(live, "gaya.css");
  check(pathsIn(live) === "index.html", "salinan disimpan di luar folder website");

  const back = undo(live, store);
  check(back.n === 2 && contentOf(live, "index.html") === "versi 2" && pathsIn(live) === "gaya.css index.html", "Batalkan mengembalikan isi dan berkas yang terhapus");
  check(listVersions(store).map((v) => v.n).join(" ") === "1", "versi yang dibatalkan keluar dari riwayat");
  undo(live, store);
  check(contentOf(live, "index.html") === "versi 1" && pathsIn(live) === "index.html", "Batalkan lagi mundur satu versi lagi, berkas baru ikut hilang");
  check(listVersions(store).length === 0, "riwayat kosong setelah semua dibatalkan");
  check(statusOf(() => undo(live, store)) === 409, "tidak ada lagi yang bisa dibatalkan: 409");
  check(fs.readFileSync(path.join(live, "desain.psd"), "utf8") === "punya pengguna", "berkas milik pengguna tidak tersentuh oleh Batalkan");

  const full = freshDir("penuh/situs");
  const fullStore = path.join(scratch, "penuh", "data");
  for (let i = 1; i <= 25; i++) {
    writeFile(full, "index.html", `isi ${i}`);
    snapshot(full, fullStore, `perubahan ${i}`);
  }
  let kept = listVersions(fullStore);
  check(kept.length === 20 && kept[0].n === 6 && kept.at(-1).n === 25, "hanya 20 versi terakhir yang disimpan");
  check(!fs.existsSync(path.join(fullStore, "versions", "5")), "salinan yang lebih lama benar-benar dibuang dari disk");

  writeFile(full, "index.html", "sekarang");
  const before = restoreVersion(full, fullStore, 6);
  check(contentOf(full, "index.html") === "isi 6", "memulihkan versi tertua saat riwayat penuh tetap berhasil");
  kept = listVersions(fullStore);
  check(before.n === 26 && kept.at(-1).label === "Sebelum memulihkan versi 6", "keadaan sebelum dipulihkan disimpan sebagai versi baru");
  check(kept.length === 20, "riwayat tetap 20 versi setelah memulihkan");
  undo(full, fullStore);
  check(contentOf(full, "index.html") === "sekarang", "memulihkan bisa dibatalkan");
  check(statusOf(() => restoreVersion(full, fullStore, 3)) === 404, "versi yang sudah dibuang: 404");

  // A folder is swapped for a junction after the copy was taken. "zz" sorts after index.html, so a restore that
  // copies file by file would already have changed index.html when it reaches the junction.
  const tricked = freshDir("tipu/situs");
  const trickedStore = path.join(scratch, "tipu", "data");
  const elsewhere = freshDir("tipu/luar");
  writeFile(tricked, "index.html", "lama");
  writeFile(tricked, "zz/gaya.css", "h1 {}");
  snapshot(tricked, trickedStore, "sebelum");
  fs.rmSync(path.join(tricked, "zz"), { recursive: true });
  fs.symlinkSync(elsewhere, path.join(tricked, "zz"), "junction");
  writeFile(tricked, "index.html", "baru");
  check(statusOf(() => undo(tricked, trickedStore)) === 403, "memulihkan lewat junction yang dibuat kemudian ditolak");
  check(fs.readdirSync(elsewhere).length === 0, "tidak ada berkas yang tertulis lewat junction itu");
  check(contentOf(tricked, "index.html") === "baru", "website tidak berubah sebagian saat pemulihan ditolak");
  check(listVersions(trickedStore).length === 1, "versinya tetap ada di riwayat untuk dicoba lagi");

  // ---------- markup: numbering the elements of the source HTML ----------

  const page =
    '<!doctype html>\n<html lang="id">\n<head><title>Toko</title></head>\n<body>\n' +
    '  <h1 class="judul">Halo</h1>\n  <img src="a.png" alt="">\n  <br/>\n</body>\n</html>\n';
  check(
    annotate(page) ===
      '<!doctype html>\n<html lang="id" data-bwa-i="0">\n<head data-bwa-i="1"><title data-bwa-i="2">Toko</title></head>\n<body data-bwa-i="3">\n' +
        '  <h1 class="judul" data-bwa-i="4" data-bwa-e>Halo</h1>\n  <img src="a.png" alt="" data-bwa-i="5">\n  <br data-bwa-i="6"/>\n</body>\n</html>\n',
    "setiap elemen di sumber diberi nomor urut, sisa berkas tidak berubah",
  );
  check(
    annotate("<h1>Hai</h1><p>teks <b>tebal</b></p>") ===
      '<h1 data-bwa-i="0" data-bwa-e>Hai</h1><p data-bwa-i="1">teks <b data-bwa-i="2" data-bwa-e>tebal</b></p>',
    "elemen yang tidak tertulis di sumber (html, body tambahan parser) tidak diberi nomor",
  );
  check(
    annotate('<p>Kopi &amp; Teh</p><div>\n</div><script>var a = 1</script><style>p {}</style>') ===
      '<p data-bwa-i="0" data-bwa-e>Kopi &amp; Teh</p><div data-bwa-i="1">\n</div><script data-bwa-i="2">var a = 1</script><style data-bwa-i="3">p {}</style>',
    "hanya teks murni yang bisa diedit langsung: bukan isi kosong, skrip, atau gaya",
  );
  check(annotate("﻿<p>a</p>") === '﻿<p data-bwa-i="0" data-bwa-e>a</p>', "berkas dengan BOM dari Notepad tetap bernomor tepat");
  check(
    annotate("<body><p>a</p></body>", { inject: '<script src="x"></script>' }) ===
      '<body data-bwa-i="0"><p data-bwa-i="1" data-bwa-e>a</p><script src="x"></script></body>',
    "skrip pemilih disisipkan tepat sebelum </body>",
  );
  check(
    annotate("<p>a</p>", { inject: "<script></script>" }) === '<p data-bwa-i="0" data-bwa-e>a</p><script></script>',
    "tanpa </body>, skrip pemilih ditaruh di akhir",
  );

  // ---------- markup: editing a text in place, without the AI ----------

  check(
    editText(page, { index: 4, before: "Halo", text: "Selamat datang" }) ===
      '<!doctype html>\n<html lang="id">\n<head><title>Toko</title></head>\n<body>\n' +
        '  <h1 class="judul">Selamat datang</h1>\n  <img src="a.png" alt="">\n  <br/>\n</body>\n</html>\n',
    "edit teks hanya mengganti isi elemen itu, nomornya sama dengan di pratinjau",
  );
  check(
    editText("<p>Menu</p>", { index: 0, before: "Menu", text: "Kopi & <Teh>" }) === "<p>Kopi &amp; &lt;Teh&gt;</p>",
    "huruf < dan & dari pengguna tidak menjadi tag",
  );
  check(
    editText("<ul><li>Satu<li>Dua</ul>", { index: 2, before: "Dua", text: "Tiga" }) === "<ul><li>Satu<li>Tiga</ul>",
    "elemen tanpa tag penutup (li) tetap bisa diedit",
  );
  check(
    editText("<h1>\n    Halo\n  </h1>", { index: 0, before: "\n    Halo\n  ", text: "Hai" }) === "<h1>Hai</h1>",
    "spasi dan baris baru di sekitar teks tidak membuat edit ditolak",
  );
  check(editText("﻿<p>a</p>", { index: 0, before: "a", text: "b" }) === "﻿<p>b</p>", "BOM di awal berkas tetap ada setelah edit");
  check(statusOf(() => editText("<p>teks <b>tebal</b></p>", { index: 0, before: "teks tebal", text: "x" })) === 422, "elemen yang berisi elemen lain tidak diedit langsung");
  check(statusOf(() => editText("<script>var a</script>", { index: 0, before: "var a", text: "x" })) === 422, "isi skrip tidak diedit langsung");
  check(statusOf(() => editText("<p>Baru</p>", { index: 0, before: "Lama", text: "x" })) === 409, "teks di berkas sudah berubah sejak halaman dimuat: 409");
  check(statusOf(() => editText("<p>a</p>", { index: 5, before: "a", text: "x" })) === 409, "nomor elemen yang sudah tidak ada: 409");

  // ---------- photos from Openverse, without the internet: a stand-in answers like the real API ----------

  // Shaped like a real answer from api.openverse.org/v1/images/ (fetched on 2026-11-15), cut down to two results.
  const sampleSearch = {
    result_count: 240,
    page_count: 120,
    page_size: 2,
    page: 1,
    results: [
      {
        id: "dea46b78-bb14-43cf-9996-64a4a27a5d18",
        title: "Coffee",
        foreign_landing_url: "https://www.flickr.com/photos/26170836@N05/7760020848",
        url: "https://live.staticflickr.com/7246/7760020848_fdd11c7cd2_b.jpg",
        creator: "sk8geek",
        creator_url: "https://www.flickr.com/photos/26170836@N05",
        license: "by-sa",
        license_version: "2.0",
        license_url: "https://creativecommons.org/licenses/by-sa/2.0/",
        provider: "flickr",
        source: "flickr",
        filesize: null,
        filetype: null,
        tags: [{ name: "coffee" }, { name: "crema" }],
        mature: false,
        height: 1024,
        width: 680,
        thumbnail: "https://api.openverse.org/v1/images/dea46b78-bb14-43cf-9996-64a4a27a5d18/thumb/",
      },
      { id: "", title: "Tanpa alamat gambar", url: null },
    ],
  };
  const answer = (status, body, type = "application/json") =>
    new Response(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers: { "content-type": type } });
  const asked = [];
  const openverse = async (url) => {
    asked.push(String(url));
    return answer(200, sampleSearch);
  };
  const found = await searchPhotos("kopi susu", { fetch: openverse, baseUrl: "https://api.openverse.org" });
  check(found.length === 1 && found[0].id === "dea46b78-bb14-43cf-9996-64a4a27a5d18" && found[0].creator === "sk8geek", "hasil Openverse diurai, hasil tanpa alamat gambar dibuang");
  check(found[0].license === "CC BY-SA 2.0" && found[0].tags.join(",") === "coffee,crema" && found[0].width === 680, "lisensi ditulis rapi dan tag serta ukuran ikut terbawa");
  const searched = new URL(asked[0]);
  check(
    searched.searchParams.get("q") === "kopi susu" && searched.searchParams.get("license") === "by,by-sa,cc0,pdm" && !searched.searchParams.has("license_type"),
    "pencarian hanya meminta lisensi yang disetujui: CC BY, CC BY-SA, CC0, PDM",
  );
  const limited = await searchPhotos("kopi", { fetch: async () => answer(429, { detail: "Request was throttled." }) }).catch((e) => e);
  check(limited.status === 429 && /CSS/.test(limited.message), "batas Openverse habis: AI diminta memakai pengganti CSS");
  const offline = await searchPhotos("kopi", { fetch: async () => { throw new TypeError("fetch failed"); } }).catch((e) => e);
  check(offline.status === 502 && /CSS/.test(offline.message), "Openverse tidak bisa dihubungi: AI diminta memakai pengganti CSS");

  const photo = found[0];
  const thumbJpg = Buffer.concat([JPG, Buffer.alloc(2000)]);
  const tooBig = await downloadPhoto(photo, {
    fetch: async (url) => (String(url) === photo.url ? answer(200, Buffer.concat([JPG, Buffer.alloc(5 * MB)]), "image/jpeg") : answer(200, thumbJpg, "image/jpeg")),
  });
  check(tooBig.ext === ".jpg" && tooBig.bytes.length === thumbJpg.length, "foto asli lebih dari 5 MB: thumbnail Openverse yang dipakai");
  const notPicture = await downloadPhoto(photo, {
    fetch: async (url) => (String(url) === photo.url ? answer(200, "<html>tidak ditemukan</html>", "text/html") : answer(200, thumbJpg, "image/jpeg")),
  });
  check(notPicture.bytes.length === thumbJpg.length, "alamat asli bukan gambar: thumbnail yang dipakai");
  const nothing = await downloadPhoto(photo, { fetch: async () => answer(404, "hilang", "text/plain") }).catch((e) => e);
  check(nothing.status === 502, "foto dan thumbnail sama-sama gagal: 502");

  // ---------- photo credits: BWA keeps one marked block in the footer of each page that shows a photo ----------

  const coffeeCredit = {
    file: "gambar/kopi.jpg",
    title: "Coffee",
    creator: "sk8geek",
    creatorUrl: "https://www.flickr.com/photos/26170836@N05",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://www.flickr.com/photos/26170836@N05/7760020848",
  };
  const cakeCredit = { ...coffeeCredit, file: "gambar/kue.jpg", title: "Kue lapis", creator: "Budi" };
  const withFooter = '<body>\n<img src="gambar/kopi.jpg" alt="Kopi">\n<footer>\n  <p>Kafe Senja</p>\n</footer>\n</body>';
  const credited = applyCredits(withFooter, [coffeeCredit, cakeCredit]);
  check(
    /<p>Kafe Senja<\/p>\n\s*<!-- bwa:kredit-foto -->[\s\S]*<!-- \/bwa:kredit-foto -->\n<\/footer>/.test(credited),
    "kredit foto ditaruh di dalam footer, sesudah isi footer yang ada",
  );
  check(
    credited.includes("Coffee") && credited.includes("sk8geek") && credited.includes("CC BY-SA 2.0") && credited.includes('href="https://creativecommons.org/licenses/by-sa/2.0/"'),
    "kredit menyebut judul, pembuat, dan lisensi beserta tautannya",
  );
  check(!credited.includes("Kue lapis"), "hanya foto yang dipakai di halaman itu yang disebut");
  check(applyCredits(credited, [coffeeCredit, cakeCredit]) === credited, "menjalankan ulang tidak membuat kredit dobel (idempoten)");
  // As the AI writes pages: the closing </footer> indented. Taking the block out must give back the same indent.
  const indented = '<body>\n  <img src="gambar/kopi.jpg">\n  <footer>\n    <p>Kafe Senja</p>\n  </footer>\n</body>';
  const indentedCredited = applyCredits(indented, [coffeeCredit]);
  check(/\n {2}<\/footer>/.test(indentedCredited), "</footer> yang berindentasi tetap berindentasi setelah kredit ditambahkan");
  check(applyCredits(indentedCredited.replace('src="gambar/kopi.jpg"', 'src="gambar/teh.jpg"'), [coffeeCredit]) === indented.replace('src="gambar/kopi.jpg"', 'src="gambar/teh.jpg"'), "menghapus kredit mengembalikan halaman berindentasi persis seperti semula");
  check(applyCredits(credited.replace('src="gambar/kopi.jpg"', 'src="gambar/teh.jpg"'), [coffeeCredit]) === withFooter.replace('src="gambar/kopi.jpg"', 'src="gambar/teh.jpg"'), "foto yang tidak dipakai lagi: blok kreditnya hilang");
  check(applyCredits("<h1>Halo</h1>", [coffeeCredit]) === "<h1>Halo</h1>", "halaman tanpa foto berlisensi tidak diubah");
  check(/<!-- \/bwa:kredit-foto -->\n<\/body>/.test(applyCredits('<body><img src="../gambar/kopi.jpg"></body>', [coffeeCredit])), "tanpa footer, kredit ditaruh sebelum </body>, juga untuk halaman di subfolder");
  check(applyCredits('<body><div class="hero"></div><footer></footer></body>', [coffeeCredit], '.hero { background: url("../gambar/kopi.jpg"); }').includes("Coffee"), "foto yang dipakai lewat CSS halaman itu ikut dikreditkan");
  const sneaky = applyCredits('<body><img src="gambar/kopi.jpg"></body>', [{ ...coffeeCredit, title: "<script>alert(1)</script>", sourceUrl: "javascript:alert(1)" }]);
  check(!sneaky.includes("<script>") && !sneaky.includes("javascript:"), "judul dan tautan dari internet tidak bisa menyisipkan kode");

  // ---------- export: a zip ready to upload ----------

  const ready = freshDir("ekspor/situs");
  writeFile(ready, "index.html", "<!doctype html><h1>Kafe Senja</h1>");
  writeFile(ready, "css/gaya.css", "h1 { color: #c2410c; }");
  writeAsset(ready, "gambar/kopi.png", PNG);
  fs.writeFileSync(path.join(ready, "desain.psd"), "punya pengguna");
  fs.mkdirSync(path.join(ready, ".git"));
  fs.writeFileSync(path.join(ready, ".git", "config.txt"), "rahasia");
  const zipped = unzipSync(exportZip(ready));
  const names = Object.keys(zipped).sort();
  check(names.join(" ") === "CARA-MENGUNGGAH.txt css/gaya.css gambar/kopi.png index.html", "zip berisi berkas website ditambah panduan, langsung di akar tanpa folder pembungkus");
  check(strFromU8(zipped["index.html"]) === "<!doctype html><h1>Kafe Senja</h1>" && Buffer.from(zipped["gambar/kopi.png"]).equals(PNG), "isi setiap berkas di zip sama persis dengan aslinya");
  const guide = strFromU8(zipped["CARA-MENGUNGGAH.txt"]);
  check(/Netlify/.test(guide) && /GitHub Pages/.test(guide) && /public_html/.test(guide), "panduan unggah menyebut Netlify, GitHub Pages, dan hosting sendiri");
  check(!names.some((n) => n.includes("psd") || n.startsWith(".")), "berkas pribadi dan tersembunyi tidak ikut diekspor");

  // ---------- the instructions the AI gets for building the website ----------

  const bakery = {
    id: "p_ab12cd34",
    name: "Toko Kue Bu Sari",
    prompt: "website toko kue rumahan",
    idea: null,
    brief: {
      name: "Toko Kue Bu Sari",
      oneLiner: "Kue rumahan yang bisa dipesan lewat WhatsApp.",
      problem: "Pelanggan tidak tahu menu dan harga.",
      solution: "Website satu halaman berisi menu, harga, dan cara pesan.",
      targetUsers: ["Warga sekitar"],
      platforms: ["Web"],
      coreValue: "Pesan kue tanpa bertanya dulu.",
      keyCapabilities: ["Daftar menu", "Tombol pesan WhatsApp"],
      monetization: "Penjualan kue",
      techStack: ["HTML"],
      mvpScope: "Menu dan cara pesan.",
      constraints: [],
    },
    topology: {
      direction: "LR",
      manualLayout: false,
      nodes: [
        { id: "web", label: "Website toko", kind: "product", description: "", parentId: null, priority: "must", complexity: 2 },
        { id: "menu", label: "Daftar menu kue", kind: "feature", description: "Kue dan harganya", parentId: "web", priority: "must", complexity: 2 },
      ],
      links: [],
    },
  };
  const wishes = "warna biru, gaya ceria, ada bagian galeri";
  const build = buildJob(bakery, { wishes, files: [], rebuild: false });
  check(/website_write_file/.test(build.system) && /p_ab12cd34/.test(build.system), "instruksi bangun menyebut alat website_* dan id proyeknya");
  check(/Indonesian/.test(build.system) && /responsive/i.test(build.system), "instruksi bangun meminta bahasa Indonesia dan tampilan responsif");
  check(/internet/i.test(build.system) && /CDN/.test(build.system), "instruksi bangun melarang memuat apa pun dari internet");
  check(/relative/i.test(build.system), "instruksi bangun meminta jalur relatif");
  check(/submit_brain_result/.test(build.system) && /summary/i.test(build.system), "instruksi bangun diakhiri ringkasan lewat submit_brain_result");
  check(/own file tools|run commands/i.test(build.system), "instruksi bangun melarang alat berkas dan perintah milik asisten sendiri");
  check(build.user.includes("Kue rumahan yang bisa dipesan lewat WhatsApp.") && build.user.includes("Daftar menu kue"), "brief dan topologi ikut terkirim");
  check(build.user.includes(wishes), "keinginan tambahan pengguna ikut terkirim");
  const quick = buildJob({ ...bakery, topology: null }, { wishes: "", files: [], rebuild: false });
  check(quick.user.includes("Pelanggan tidak tahu menu dan harga.") && !quick.user.includes("Daftar menu kue"), "jalur cepat tanpa topologi tetap membawa brief");
  const rebuild = buildJob(bakery, { wishes: "", files: [{ path: "index.html", size: 900, kind: "text" }, { path: "lama.html", size: 300, kind: "text" }], rebuild: true });
  check(rebuild.user.includes("lama.html") && /delete/i.test(rebuild.user), "bangun ulang menyebut berkas lama dan meminta yang tak terpakai dihapus");
  const withPictures = buildJob(bakery, { wishes: "", files: [{ path: "gambar/kue-lapis.jpg", size: 90000, kind: "image" }], rebuild: false });
  check(/Pictures the user added[^\n]*\n- gambar\/kue-lapis\.jpg/.test(withPictures.user), "gambar milik pengguna didaftar tersendiri supaya dipakai lebih dulu");
  check(/website_search_photos/.test(build.system) && /website_use_photo/.test(build.system), "instruksi menjelaskan cara mencari dan menyimpan foto Openverse");
  check(build.system.includes("<!-- bwa:kredit-foto -->") && /footer/i.test(build.system), "instruksi meminta AI membiarkan blok kredit foto di footer");

  // ---------- the instructions the AI gets for a revision ----------

  const heading = { file: "index.html", index: 13, selector: "body > section.hero > h1", tag: "h1", html: "<h1>Kue rumahan, dibuat pagi ini</h1>", text: "Kue rumahan, dibuat pagi ini" };
  const files = [{ path: "index.html", size: 2100, kind: "text" }, { path: "css/gaya.css", size: 900, kind: "text" }];
  const one = reviseJob(bakery, [{ id: "r1", request: "Judulnya jadikan lebih pendek dan tebal", element: heading, createdAt: "2026-11-15T01:00:00.000Z" }], files);
  check(/website_write_file/.test(one.system) && /only what/i.test(one.system), "instruksi revisi memakai alat website_* dan hanya mengubah yang diminta");
  check(one.user.includes("Judulnya jadikan lebih pendek dan tebal"), "permintaan revisi ikut terkirim");
  check(
    one.user.includes("body > section.hero > h1") && one.user.includes("<h1>Kue rumahan, dibuat pagi ini</h1>") && one.user.includes("index.html"),
    "konteks elemen terpilih (berkas, selector, potongan HTML) ikut terkirim",
  );
  check(one.user.includes("css/gaya.css"), "daftar berkas sekarang ikut terkirim");
  const fromScript = reviseJob(bakery, [{ id: "r2", request: "Ganti sapaannya", element: { ...heading, index: null, tag: "p", html: "<p>Selamat datang</p>" }, createdAt: "2026-11-15T01:00:00.000Z" }], files);
  check(/JavaScript/.test(fromScript.user), "elemen buatan JavaScript ditandai supaya AI mencarinya di berkas JS");
  const list = reviseJob(
    bakery,
    [
      { id: "r3", request: "Tombol pesan jadi hijau", element: null, createdAt: "2026-11-15T01:00:00.000Z" },
      { id: "r4", request: "Tambah bagian testimoni", element: null, createdAt: "2026-11-15T01:01:00.000Z" },
    ],
    files,
  );
  check(/^1\. .*Tombol pesan jadi hijau/m.test(list.user) && /^2\. .*Tambah bagian testimoni/m.test(list.user), "daftar revisi dikirim bernomor, semuanya dalam satu pekerjaan");

  // ---------- the running app: BWA's server, and the MCP bridge an AI talks to ----------

  // A stand-in for api.openverse.org on this computer: the same answers, no internet, no daily limit used up.
  const coffeeJpg = Buffer.concat([JPG, Buffer.alloc(3000)]);
  const fakeOpenverse = http.createServer((req, res) => {
    const asked = new URL(req.url ?? "/", "http://openverse");
    const here = `http://127.0.0.1:${fakeOpenverse.address().port}`;
    if (asked.pathname === "/v1/images/") {
      if (asked.searchParams.get("q") === "habis") {
        res.writeHead(429, { "content-type": "application/json" });
        return res.end('{"detail":"Request was throttled."}');
      }
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ ...sampleSearch, results: [{ ...sampleSearch.results[0], url: `${here}/foto/kopi.jpg`, thumbnail: `${here}/thumb/kopi.jpg` }] }));
    }
    if (asked.pathname === "/foto/kopi.jpg") {
      res.writeHead(200, { "content-type": "image/jpeg" });
      return res.end(coffeeJpg);
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => fakeOpenverse.listen(0, "127.0.0.1", r));
  const openverseUrl = `http://127.0.0.1:${fakeOpenverse.address().port}`;

  // A stand-in for Fontsource, its font files and the google/fonts license texts.
  const woff2 = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(2000)]);
  const fakeFonts = http.createServer((req, res) => {
    const asked = new URL(req.url ?? "/", "http://fonts");
    const here = `http://127.0.0.1:${fakeFonts.address().port}`;
    if (asked.pathname === "/v1/fonts/nunito-sans") {
      const files = (w) => ({ normal: { latin: { url: { woff2: `${here}/files/latin-${w}.woff2` } }, "latin-ext": { url: { woff2: `${here}/files/latin-ext-${w}.woff2` } } } });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(
        JSON.stringify({
          id: "nunito-sans",
          family: "Nunito Sans",
          category: "sans-serif",
          license: "OFL-1.1",
          weights: [400, 700],
          styles: ["normal"],
          subsets: ["latin", "latin-ext"],
          unicodeRange: { latin: "U+0000-00FF", "latin-ext": "U+0100-02BA" },
          variants: { 400: files(400), 700: files(700) },
        }),
      );
    }
    if (asked.pathname.startsWith("/files/")) {
      res.writeHead(200, { "content-type": "font/woff2" });
      return res.end(woff2);
    }
    if (asked.pathname === "/ofl/nunitosans/OFL.txt") {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("Copyright 2016 The Nunito Sans Project Authors\nSIL Open Font License, Version 1.1");
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((r) => fakeFonts.listen(0, "127.0.0.1", r));
  const fontsUrl = `http://127.0.0.1:${fakeFonts.address().port}`;

  await withServer(async ({ api, tool, runAgent, client, docs, data, url }) => {
    // What the assistant reads before any job: brain jobs stay tool-free, except website jobs and their website_* tools.
    const instructions = client.getInstructions() ?? "";
    check(/website_write_file/.test(instructions) && /website job/i.test(instructions), "instruksi BWA untuk asisten mengizinkan alat website_* pada pekerjaan website");
    const starter = (await client.getPrompt({ name: "jadi_otak", arguments: {} })).messages.map((m) => m.content.text).join("\n");
    check(/website_\*/.test(starter) && /pekerjaan website/i.test(starter), "perintah jadi_otak menjelaskan pengecualian untuk pekerjaan website");
    const skill = fs.readFileSync(path.join(import.meta.dirname, "..", "plugins", "bwa", "skills", "start", "SKILL.md"), "utf8");
    const allowed = /^allowed-tools: (.*)$/m.exec(skill)?.[1] ?? "";
    check(
      ["website_list_files", "website_read_file", "website_write_file", "website_delete_file", "website_search_photos", "website_use_photo"].every((t) =>
        allowed.includes(`mcp__bwa__${t}`),
      ),
      "perintah /bwa di Claude Code tidak meminta izin untuk setiap berkas website",
    );

    let project = await api("POST", "/projects", { prompt: "website toko kue rumahan" });
    project = await api("PATCH", `/projects/${project.id}`, { name: "Toko Kue Bu Sari" });
    const id = project.id;

    const early = await tool("website_write_file", { project_id: id, path: "index.html", content: "x" });
    check(early.isError && /belum punya website/.test(early.text), "AI tidak bisa menulis sebelum pengguna membuat website");

    const created = await api("POST", `/projects/${id}/website`);
    const folder = path.join(docs, "BWA", "Toko Kue Bu Sari");
    check(created.website?.folder === folder && fs.statSync(folder).isDirectory(), "membuat website menyiapkan Documents\\BWA\\<nama proyek>");
    check((await api("POST", `/projects/${id}/website`)).website?.folder === folder, "membuat website dua kali tetap memakai folder yang sama");
    const afterCreate = await api("GET", `/projects/${id}`);
    check(afterCreate.website?.folder === folder, "folder website tercatat di proyek");
    check(afterCreate.stage === "website", "membuat website memindahkan proyek ke tahap Website");
    const summaryOf = async () => (await api("GET", "/projects")).find((p) => p.id === id);
    let summary = await summaryOf();
    check(summary?.website === "empty" && summary?.hasTopology === false, "Riwayat tahu websitenya belum punya halaman, dan jalurnya tanpa Topologi");

    const page = "<!doctype html>\n<h1>Toko Kue Bu Sari</h1>\n";
    const wrote = await tool("website_write_file", { project_id: id, path: "index.html", content: page });
    check(!wrote.isError && fs.readFileSync(path.join(folder, "index.html"), "utf8") === page, "website_write_file menulis ke folder website");
    summary = await summaryOf();
    check(summary?.website === "built", "Riwayat tahu websitenya sudah punya index.html");
    check((await tool("website_read_file", { project_id: id, path: "index.html" })).text === page, "website_read_file membaca isi berkas apa adanya");
    await tool("website_write_file", { project_id: id, path: "css/gaya.css", content: "h1 { color: #e11d48; }" });
    const listing = await tool("website_list_files", { project_id: id });
    check(/index\.html/.test(listing.text) && /css\/gaya\.css/.test(listing.text), "website_list_files mendaftar berkasnya");

    const escape = await tool("website_write_file", { project_id: id, path: "../luar.html", content: "x" });
    check(escape.isError && !fs.existsSync(path.join(docs, "BWA", "luar.html")), "AI yang mencoba menulis ke luar folder ditolak");

    const removed = await tool("website_delete_file", { project_id: id, path: "css/gaya.css" });
    check(!removed.isError && !fs.existsSync(path.join(folder, "css", "gaya.css")), "website_delete_file menghapus berkas");
    const view = await api("GET", `/projects/${id}/website`);
    check(view.files?.map((f) => f.path).join(" ") === "index.html", "layar Website bisa membaca daftar berkas");

    // ---------- the history through the app: one version per stretch of work ----------

    let gallery = await api("POST", "/projects", { prompt: "galeri karya siswa" });
    gallery = await api("PATCH", `/projects/${gallery.id}`, { name: "Pameran Seni" });
    const g = gallery.id;
    const galleryFolder = (await api("POST", `/projects/${g}/website`)).website?.folder;
    const versionsOf = async () => (await api("GET", `/projects/${g}/website`)).website?.versions ?? [];
    const write = (p, content) => tool("website_write_file", { project_id: g, path: p, content });
    const quiet = () => new Promise((r) => setTimeout(r, 3300));

    await write("index.html", "satu");
    await write("gaya.css", "body {}");
    let versions = await versionsOf();
    check(versions.length === 1 && versions[0].fileCount === 0, "dua tulisan beruntun: satu salinan, diambil saat folder masih kosong");
    check(/claude-code/.test(versions[0]?.label ?? ""), "salinan mencatat siapa yang akan mengubah");
    check(fs.readdirSync(galleryFolder).sort().join(" ") === "gaya.css index.html", "salinan tidak disimpan di folder website");

    await quiet();
    await write("../keluar.html", "x");
    check((await versionsOf()).length === 1, "tulisan yang ditolak tidak membuat versi baru");
    await write("index.html", "dua");
    check((await versionsOf()).length === 2, "setelah jeda tenang, tulisan berikutnya membuat versi baru");

    const undone = await api("POST", `/projects/${g}/website/undo`);
    check(fs.readFileSync(path.join(galleryFolder, "index.html"), "utf8") === "satu", "Batalkan lewat aplikasi mengembalikan isi sebelumnya");
    check(undone.website?.versions.length === 1, "Batalkan lewat aplikasi mengurangi riwayat");
    await write("index.html", "tiga");
    check((await versionsOf()).length === 2, "setelah Batalkan, perubahan berikutnya langsung tercatat tanpa menunggu jeda");

    const restored = await api("POST", `/projects/${g}/website/versions/1/restore`);
    check(restored.files?.length === 0, "memulihkan versi 1 mengembalikan folder ke keadaan kosong");
    check(restored.website?.versions.at(-1)?.label === "Sebelum memulihkan versi 1", "keadaan sebelum dipulihkan tersimpan di riwayat");
    await api("POST", `/projects/${g}/website/undo`);
    check(fs.readFileSync(path.join(galleryFolder, "index.html"), "utf8") === "tiga", "memulihkan lewat aplikasi bisa dibatalkan");
    check((await api("POST", `/projects/${g}/website/versions/99/restore`)).status === 404, "versi yang tidak ada: 404");
    check((await api("POST", `/projects/${g}/website/versions/abc/restore`)).status === 400, "nomor versi yang bukan angka: 400");
    const bare = await api("POST", "/projects", { prompt: "belum ada website" });
    check((await api("POST", `/projects/${bare.id}/website/undo`)).status === 409, "Batalkan pada proyek tanpa website: 409");
    check((await api("POST", `/projects/${bare.id}/website/open-folder`)).status === 409, "Buka folder pada proyek tanpa website: 409");

    // ---------- Settings: where new website folders go ----------

    check((await api("PUT", "/settings", { websiteRoot: "folder/relatif" })).status === 400, "lokasi folder website harus jalur lengkap");
    const elsewhereRoot = freshDir("server/Website Lain");
    const settings = await api("PUT", "/settings", { websiteRoot: elsewhereRoot });
    check(settings.websiteRoot === elsewhereRoot, "lokasi folder website bisa diganti");
    const later = await api("POST", `/projects/${bare.id}/website`);
    check(later.website?.folder === path.join(elsewhereRoot, "belum ada website"), "website baru dibuat di lokasi pilihan");
    check((await api("GET", `/projects/${id}/website`)).website?.folder === folder, "website yang sudah ada tetap di foldernya");
    const reset = await api("PUT", "/settings", { websiteRoot: "" });
    check(reset.websiteRoot === "" && reset.websiteRootDefault === path.join(docs, "BWA"), "lokasi bisa dikembalikan ke Documents\\BWA");

    // ---------- the preview: each project's site at its own address ----------

    const previewUrl = (await api("GET", `/projects/${id}/website`)).previewUrl ?? "";
    check(/^http:\/\/p-[a-f0-9]+\.localhost:\d+\/$/.test(previewUrl), "setiap website punya alamat pratinjau sendiri (p-<id>.localhost)");
    const site2 = "<!doctype html>\n<html><body>\n<h1>Toko Kue Bu Sari</h1>\n<p>Kue <b>lezat</b></p>\n</body></html>\n";
    await tool("website_write_file", { project_id: id, path: "index.html", content: site2 });
    await tool("website_write_file", { project_id: id, path: "css/gaya.css", content: "h1 { color: #e11d48; }" });

    let res = await preview(previewUrl, "/");
    check(res.status === 200 && /^text\/html/.test(res.headers["content-type"] ?? ""), "alamat / menyajikan index.html");
    check(/<h1 data-bwa-i="2" data-bwa-e>Toko Kue Bu Sari<\/h1>/.test(res.body), "elemen di pratinjau diberi nomor yang sama dengan berkas");
    check(/<script src="\/__bwa\/picker\.js" data-bwa-file="index\.html" defer><\/script>\n?<\/body>/.test(res.body), "skrip pemilih disisipkan sebelum </body>");
    const picker = await preview(previewUrl, "/__bwa/picker.js");
    check(picker.status === 200 && /javascript/.test(picker.headers["content-type"] ?? "") && /bwa:select/.test(picker.body), "skrip pemilih bisa dimuat dari alamat pratinjau");
    check(res.headers["cache-control"] === "no-store", "pratinjau tidak disimpan di cache, jadi selalu yang terbaru");
    check(fs.readFileSync(path.join(folder, "index.html"), "utf8") === site2, "berkas di folder tetap bersih tanpa penanda");
    res = await preview(previewUrl, "/css/gaya.css");
    check(res.status === 200 && /^text\/css/.test(res.headers["content-type"] ?? "") && res.body === "h1 { color: #e11d48; }", "berkas CSS disajikan apa adanya");
    fs.writeFileSync(path.join(folder, "desain.psd"), "punya pengguna");
    check((await preview(previewUrl, "/desain.psd")).status === 404, "berkas di luar daftar jenis tidak disajikan");
    check((await preview(previewUrl, "/..%2f..%2fdata%2fsettings.json")).status !== 200, "jalur yang keluar folder tidak disajikan");
    check((await preview(previewUrl, "/api/projects")).status === 404, "server pratinjau tidak punya /api");
    check((await preview(previewUrl, "/", { method: "POST" })).status === 405, "pratinjau hanya bisa dibaca");
    check((await preview(previewUrl, "/", { host: "jahat.example" })).status === 403, "host lain ditolak (melindungi dari DNS rebinding)");
    check((await preview(previewUrl, "/", { host: "p-0123456789.localhost" })).status === 404, "alamat proyek yang tidak ada: 404");

    const previewOrigin = previewUrl.replace(/\/$/, "");
    const fromPreview = await fetch(`${url}/api/projects`, { headers: { Origin: previewOrigin } });
    check(fromPreview.status === 403, "API utama BWA menolak permintaan dari halaman pratinjau");
    const fromDev = await fetch(`${url}/api/projects`, { headers: { Origin: "http://localhost:5173" } });
    check(fromDev.status === 200, "API utama tetap menerima UI BWA sendiri");

    // The preview reloads itself when a file in the folder changes, whoever changed it.
    const reload = waitForEvent(previewUrl, "reload", 4000);
    await new Promise((r) => setTimeout(r, 300));
    fs.writeFileSync(path.join(folder, "css", "gaya.css"), "h1 { color: navy; }");
    check(await reload, "mengubah berkas di folder membuat pratinjau dimuat ulang");

    // ---------- editing a text from the preview, without the AI ----------

    const countVersions = async () => (await api("GET", `/projects/${id}/website`)).website?.versions.length ?? -1;
    const edit = (body) => api("POST", `/projects/${id}/website/edit-text`, { file: "index.html", ...body });
    const start = await countVersions();
    let edited = await edit({ index: 2, before: "Toko Kue Bu Sari", text: "Toko Kue Bu Sari & Anak" });
    check(
      fs.readFileSync(path.join(folder, "index.html"), "utf8") === site2.replace("<h1>Toko Kue Bu Sari</h1>", "<h1>Toko Kue Bu Sari &amp; Anak</h1>"),
      "edit teks dari pratinjau mengubah berkasnya, dan hanya bagian itu",
    );
    check(
      edited.website?.versions.length === start + 1 && /pengguna/.test(edited.website.versions.at(-1).label),
      "edit pertama sesudah kerja AI membuat versi baru atas nama pengguna",
    );
    edited = await edit({ index: 2, before: "Toko Kue Bu Sari & Anak", text: "Toko Kue Bu Sari" });
    check(edited.website?.versions.length === start + 1, "edit beruntun oleh pengguna masuk versi yang sama");
    await tool("website_write_file", { project_id: id, path: "css/gaya.css", content: "h1 { color: teal; }" });
    check((await countVersions()) === start + 2, "AI yang menulis sesudah pengguna selalu memulai versi baru");

    check((await edit({ index: 2, before: "Judul lama", text: "x" })).status === 409, "teks yang sudah berubah di berkas: 409");
    check((await edit({ index: 3, before: "Kue lezat", text: "x" })).status === 422, "paragraf berisi elemen lain: 422");
    check((await edit({ file: "css/gaya.css", index: 0, before: "x", text: "y" })).status === 400, "edit teks hanya untuk halaman HTML");
    check((await edit({ file: "hilang.html", index: 0, before: "x", text: "y" })).status === 404, "halaman yang tidak ada: 404");
    check((await countVersions()) === start + 2, "edit yang ditolak tidak membuat versi");

    // ---------- building with the AI: the test plays the assistant through the real bridge ----------

    let cafe = await api("POST", "/projects", { prompt: "website kafe senja di purwokerto" });
    cafe = await api("PATCH", `/projects/${cafe.id}`, { name: "Kafe Senja" });
    const k = cafe.id;
    const building = runAgent(`/projects/${k}/agents/website/build`, { wishes: "warna jingga, gaya hangat" });
    const job = await tool("wait_for_brain_job", { wait_seconds: 20 });
    const jobId = /job (b[0-9a-f]+)/.exec(job.text)?.[1];
    check(!!jobId && /Pembuat Website/.test(job.text), "Bangun website sampai ke asisten sebagai pekerjaan Pembuat Website");
    check(/website_write_file/.test(job.text) && !/Do not read or edit files/.test(job.text), "pekerjaan website mengizinkan alat website_*, bukan melarang semua alat");
    check(job.text.includes("warna jingga, gaya hangat"), "keinginan pengguna sampai ke asisten");
    await tool("website_write_file", { project_id: k, path: "index.html", content: "<!doctype html>\n<h1>Kafe Senja</h1>\n" });
    // Longer than the quiet gap: inside a job, the writes still belong to one version.
    await quiet();
    await tool("website_write_file", { project_id: k, path: "css/gaya.css", content: "h1 { color: #c2410c; }" });
    await tool("submit_brain_result", { job_id: jobId, output: "Website Kafe Senja sudah jadi: beranda dengan menu dan lokasi." });
    const built = await building;
    check(built.last.type === "done", "pekerjaan bangun selesai");
    check(
      built.statuses.some((s) => /Menulis index\.html/.test(s)) && built.statuses.some((s) => /Menulis css\/gaya\.css/.test(s)),
      "setiap berkas yang ditulis AI terlihat di jendela proses",
    );
    let cafeSite = (await api("GET", `/projects/${k}/website`)).website;
    check(cafeSite?.versions.length === 1 && cafeSite.versions[0].label === "Sebelum dibangun", "satu pekerjaan, satu versi, meski AI menulis lebih lama dari jeda tenang");
    check(cafeSite?.lastJob?.status === "done" && /Kafe Senja sudah jadi/.test(cafeSite.lastJob.summary ?? ""), "ringkasan dari AI tersimpan untuk layar Website");
    check((await api("GET", `/projects/${k}`)).stage === "website", "bangun website dari proyek tanpa folder membuat foldernya dan pindah ke tahap Website");
    const afterJob = await api("POST", `/projects/${k}/website/edit-text`, { file: "index.html", index: 0, before: "Kafe Senja", text: "Kafe Senja Purwokerto" });
    check(afterJob.website?.versions.length === 2, "sesudah pekerjaan selesai, edit pengguna langsung menjadi versi baru");

    // ---------- the revision list, and revising with the AI ----------

    const cafeIndex = path.join(cafeSite.folder, "index.html");
    const siteOf = async () => (await api("GET", `/projects/${k}/website`)).website;
    const titleEl = { file: "index.html", index: 0, selector: "h1", tag: "h1", html: "<h1>Kafe Senja Purwokerto</h1>", text: "Kafe Senja Purwokerto" };
    await api("POST", `/projects/${k}/website/revisions`, { request: "Judul jadi jingga", element: titleEl });
    let queued = await api("POST", `/projects/${k}/website/revisions`, { request: "Tambah bagian jam buka", element: null });
    check(queued.website?.revisions.length === 2 && queued.website.revisions[0].element?.selector === "h1", "Tambah ke daftar menyimpan permintaan beserta elemennya");
    queued = await api("POST", `/projects/${k}/website/revisions`, { request: "Hapus ini nanti" });
    const dropped = await api("DELETE", `/projects/${k}/website/revisions/${queued.website.revisions.at(-1).id}`);
    check(dropped.website?.revisions.length === 2, "permintaan bisa dihapus dari daftar");
    check((await api("POST", `/projects/${k}/website/revisions`, { request: "   " })).status === 400, "permintaan kosong ditolak");

    // Kirim semua, and the assistant gives up halfway: the list stays, and the screen can undo the half-done work.
    const failing = runAgent(`/projects/${k}/agents/website/revise`, { queue: true });
    const failJob = await tool("wait_for_brain_job", { wait_seconds: 20 });
    const failId = /job (b[0-9a-f]+)/.exec(failJob.text)?.[1];
    check(
      /^1\. Judul jadi jingga/m.test(failJob.text) && /^2\. Tambah bagian jam buka/m.test(failJob.text) && failJob.text.includes("<h1>Kafe Senja Purwokerto</h1>"),
      "Kirim semua mengirim seluruh daftar bernomor beserta elemennya",
    );
    await tool("website_write_file", { project_id: k, path: "index.html", content: "<!doctype html>\n<h1>Setengah jadi</h1>\n" });
    await tool("fail_brain_job", { job_id: failId, reason: "Berkasnya membingungkan" });
    const failed = await failing;
    check(failed.last.type === "error", "pekerjaan yang gagal dilaporkan sebagai galat");
    cafeSite = await siteOf();
    check(cafeSite?.revisions.length === 2, "daftar revisi tetap utuh kalau pekerjaannya gagal");
    check(
      cafeSite?.lastJob?.status === "failed" && cafeSite.lastJob.beforeVersion === cafeSite.versions.at(-1)?.n && cafeSite.versions.at(-1)?.label === "Sebelum revisi",
      "pekerjaan gagal tercatat beserta versi sebelum pekerjaan itu",
    );
    check(fs.readFileSync(cafeIndex, "utf8").includes("Setengah jadi"), "berkas yang sudah ditulis AI dibiarkan apa adanya");
    await api("POST", `/projects/${k}/website/versions/${cafeSite.lastJob.beforeVersion}/restore`);
    check(fs.readFileSync(cafeIndex, "utf8").includes("Kafe Senja Purwokerto"), "memulihkan versi sebelum pekerjaan mengembalikan website");

    // Kirim semua again, and this time it works. A request added meanwhile was not sent, so it stays.
    const revising = runAgent(`/projects/${k}/agents/website/revise`, { queue: true });
    const okJob = await tool("wait_for_brain_job", { wait_seconds: 20 });
    await api("POST", `/projects/${k}/website/revisions`, { request: "Ganti font judul" });
    const busyEdit = await api("POST", `/projects/${k}/website/edit-text`, { file: "index.html", index: 0, before: "Kafe Senja Purwokerto", text: "x" });
    check(busyEdit.status === 409, "selama AI bekerja, edit pengguna menunggu");
    await tool("website_write_file", { project_id: k, path: "index.html", content: "<!doctype html>\n<h1 style=\"color:#c2410c\">Kafe Senja Purwokerto</h1>\n<p>Buka 08.00-22.00</p>\n" });
    await tool("submit_brain_result", { job_id: /job (b[0-9a-f]+)/.exec(okJob.text)?.[1], output: "Judul kini jingga dan ada jam buka." });
    const revised = await revising;
    cafeSite = await siteOf();
    check(revised.last.type === "done" && cafeSite?.revisions.map((r) => r.request).join("|") === "Ganti font judul", "daftar dikosongkan hanya untuk permintaan yang terkirim");

    // Kirim sekarang: one request straight away; the list keeps waiting.
    const sending = runAgent(`/projects/${k}/agents/website/revise`, { request: "Latar jadi krem", element: titleEl });
    const nowJob = await tool("wait_for_brain_job", { wait_seconds: 20 });
    check(nowJob.text.includes("Latar jadi krem") && !nowJob.text.includes("Ganti font judul"), "Kirim sekarang hanya mengirim permintaan itu");
    await tool("submit_brain_result", { job_id: /job (b[0-9a-f]+)/.exec(nowJob.text)?.[1], output: "Latar sudah krem." });
    check((await sending).last.type === "done" && (await siteOf())?.revisions.length === 1, "Kirim sekarang tidak menyentuh daftar revisi");
    check((await runAgent(`/projects/${k}/agents/website/revise`, { request: "" })).last.status === 400, "permintaan revisi kosong ditolak sebelum dikirim");

    // ---------- pictures the user drops on the Website screen ----------

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
    const beforeUpload = (await siteOf())?.versions.length ?? 0;
    const upload = (name, bytes = pngBytes) => api("POST", `/projects/${k}/website/assets`, { name, data: bytes.toString("base64") });
    const droppedPicture = await upload("Foto Kafe (1).PNG");
    check(droppedPicture.file?.path === "gambar/foto-kafe-1.png" && fs.existsSync(path.join(cafeSite.folder, "gambar", "foto-kafe-1.png")), "gambar yang diseret masuk ke gambar/ dengan nama rapi");
    check((await upload("Foto Kafe (1).PNG")).file?.path === "gambar/foto-kafe-1-2.png", "gambar dengan nama sama tidak menimpa yang lama");
    check(droppedPicture.website?.versions.length === beforeUpload + 1 && /pengguna/.test(droppedPicture.website.versions.at(-1).label), "unggahan tercatat di riwayat sebagai perubahan pengguna");
    check((await upload("palsu.png", Buffer.from("bukan gambar"))).status === 415, "unggahan yang isinya bukan gambar ditolak");
    check((await upload("dokumen.pdf")).status === 415, "jenis berkas di luar daftar ditolak saat diunggah");

    // ---------- photos from Openverse through the bridge, with the stand-in answering ----------

    const coffeeId = "dea46b78-bb14-43cf-9996-64a4a27a5d18";
    const results = await tool("website_search_photos", { project_id: k, query: "coffee" });
    check(!results.isError && results.text.includes(coffeeId) && results.text.includes("CC BY-SA 2.0"), "website_search_photos mendaftar foto beserta lisensinya");
    const usedPhoto = await tool("website_use_photo", { project_id: k, photo_id: coffeeId, name: "kopi" });
    check(!usedPhoto.isError && /gambar\/kopi\.jpg/.test(usedPhoto.text) && fs.existsSync(path.join(cafeSite.folder, "gambar", "kopi.jpg")), "website_use_photo mengunduh foto ke gambar/");
    check(!!(await siteOf())?.credits?.some((c) => c.file === "gambar/kopi.jpg" && c.creator === "sk8geek"), "kredit foto tercatat di proyek");
    const photoPage = '<!doctype html>\n<html lang="id"><body>\n<img src="gambar/kopi.jpg" alt="Kopi">\n<footer>\n<p>Kafe Senja</p>\n</footer>\n</body></html>\n';
    await tool("website_write_file", { project_id: k, path: "index.html", content: photoPage });
    check(/<footer>[\s\S]*bwa:kredit-foto[\s\S]*Coffee[\s\S]*<\/footer>/.test(fs.readFileSync(cafeIndex, "utf8")), "halaman yang memakai foto langsung mendapat kredit di footer");
    await tool("website_write_file", { project_id: k, path: "index.html", content: photoPage });
    check((fs.readFileSync(cafeIndex, "utf8").match(/<!-- bwa:kredit-foto -->/g) ?? []).length === 1, "AI yang menulis ulang halaman tidak bisa menghapus atau menggandakan kredit");
    const limitHit = await tool("website_search_photos", { project_id: k, query: "habis" });
    check(limitHit.isError && /CSS/.test(limitHit.text), "batas Openverse habis: alatnya menyuruh AI memakai pengganti CSS");
    const stranger = await tool("website_use_photo", { project_id: k, photo_id: "foto-entah-dari-mana" });
    check(stranger.isError && /website_search_photos/.test(stranger.text), "foto yang bukan dari hasil pencarian ditolak, dengan arahan mencari dulu");
    await tool("website_delete_file", { project_id: k, path: "gambar/kopi.jpg" });
    check(
      !(await siteOf())?.credits?.some((c) => c.file === "gambar/kopi.jpg") && !fs.readFileSync(cafeIndex, "utf8").includes("bwa:kredit-foto"),
      "foto yang dihapus: kreditnya ikut hilang dari proyek dan halaman",
    );

    // ---------- the design skill: references and fonts through the bridge ----------

    const toolNames = (await client.listTools()).tools.map((t) => t.name);
    check(toolNames.includes("website_design_guide") && toolNames.includes("website_use_font"), "alat desain terdaftar di jembatan MCP");
    const guide = await tool("website_design_guide", { project_id: k, topic: "rekomendasi", query: "coffee cafe" });
    check(!guide.isError && /Bakery\/Cafe/.test(guide.text) && /#[0-9A-F]{6}/i.test(guide.text), "website_design_guide memberi referensi gaya dan palet");
    const font = await tool("website_use_font", { project_id: k, family: "Nunito Sans", weights: [400, 700] });
    const fontsDir = path.join(cafeSite.folder, "fonts");
    check(!font.isError && /fonts\/nunito-sans\.css/.test(font.text) && /font-family: "Nunito Sans"/.test(font.text), "website_use_font memberi cara menautkan hurufnya");
    check(
      fs.existsSync(path.join(fontsDir, "nunito-sans.css")) &&
        fs.existsSync(path.join(fontsDir, "nunito-sans-latin-400-normal.woff2")) &&
        fs.readFileSync(path.join(fontsDir, "nunito-sans-LISENSI.txt"), "utf8").includes("Nunito Sans Project Authors"),
      "berkas huruf, CSS-nya, dan lisensinya tersimpan di fonts/",
    );
    const missingFont = await tool("website_use_font", { project_id: k, family: "Huruf Khayalan" });
    check(missingFont.isError && /huruf sistem/i.test(missingFont.text), "huruf yang tidak ada ditolak, dengan arahan memakai huruf sistem");
    const cafePreview = (await api("GET", `/projects/${k}/website`)).previewUrl;
    const fontCss = await preview(cafePreview, "/fonts/nunito-sans.css");
    const fontFile = await preview(cafePreview, "/fonts/nunito-sans-latin-400-normal.woff2");
    check(fontCss.status === 200 && /text\/css/.test(fontCss.headers["content-type"] ?? "") && fontFile.status === 200, "pratinjau menyajikan huruf yang dipasang");

    // ---------- Ekspor through the app, and the folder picker ----------

    const zipRes = await fetch(`${url}/api/projects/${k}/website/export.zip`);
    const disposition = zipRes.headers.get("content-disposition") ?? "";
    check(zipRes.status === 200 && zipRes.headers.get("content-type") === "application/zip" && /^attachment;/.test(disposition), "Ekspor mengunduh berkas zip");
    check(decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(disposition)?.[1] ?? "") === "Kafe Senja.zip", "nama zip mengikuti nama folder website");
    const exported = Object.keys(unzipSync(new Uint8Array(await zipRes.arrayBuffer())));
    check(exported.includes("index.html") && exported.includes("CARA-MENGUNGGAH.txt"), "zip dari aplikasi berisi website dan panduan unggah");
    check(exported.includes("fonts/nunito-sans.css") && exported.includes("fonts/nunito-sans-LISENSI.txt"), "zip membawa huruf beserta lisensinya, jadi tetap jalan tanpa internet");
    const emptyExport = await fetch(`${url}/api/projects/${bare.id}/website/export.zip`);
    check(emptyExport.status === 409, "website yang belum dibangun belum bisa diekspor");
    check((await api("POST", "/system/pick-folder")).status === 403, "jendela pilih folder hanya ada di aplikasi desktop");

    // ---------- deleting a project ----------

    await api("DELETE", `/projects/${g}`);
    check(!fs.existsSync(path.join(data, "websites", g)), "menghapus proyek membuang salinan versinya dari folder data BWA");
    check(fs.existsSync(path.join(galleryFolder, "index.html")), "folder website di Documents tetap milik pengguna dan tidak dihapus");
  }, { BWA_OPENVERSE_URL: openverseUrl, BWA_FONTSOURCE_URL: fontsUrl, BWA_FONT_LICENSE_URL: fontsUrl });
  fakeOpenverse.close();
  fakeFonts.close();
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

/**
 * A request to the preview server. Node cannot resolve *.localhost on Windows (Chromium can), so it connects to
 * 127.0.0.1 and sends the preview address in the Host header, which is what a browser does.
 */
function preview(previewUrl, urlPath, { host, method = "GET" } = {}) {
  const target = new URL(previewUrl);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: "127.0.0.1", port: target.port, path: urlPath, method, headers: { Host: host ?? target.host } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (d) => (body += d));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** Listens to the preview's event stream and resolves true when `name` arrives, false after `ms`. */
function waitForEvent(previewUrl, name, ms) {
  const target = new URL(previewUrl);
  return new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port: target.port, path: "/__bwa/events", headers: { Host: target.host } }, (res) => {
      let seen = "";
      res.setEncoding("utf8");
      res.on("data", (d) => {
        seen += d;
        if (seen.includes(`event: ${name}`)) finish(true);
      });
    });
    req.on("error", () => finish(false));
    const timer = setTimeout(() => finish(false), ms);
    function finish(ok) {
      clearTimeout(timer);
      req.destroy();
      resolve(ok);
    }
  });
}

/**
 * Starts a private BWA server on throwaway data and Documents folders, connects to it through the real MCP bridge
 * like Claude Code would, runs `body`, and shuts both down again.
 */
async function withServer(body, extraEnv = {}) {
  const port = Number(process.env.WEBSITE_TEST_PORT || 3915);
  const url = `http://127.0.0.1:${port}`;
  const docs = freshDir("server/Documents");
  const data = freshDir("server/data");
  const root = path.resolve(import.meta.dirname, "..");
  const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port),
      BWA_DATA_DIR: data,
      BWA_DOCUMENTS_DIR: docs,
      // A short quiet gap, so the test can wait it out quickly.
      BWA_WEBSITE_QUIET_MS: "3000",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  let stopping = false;
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  // A server that dies mid-test would only show up as "fetch failed". Its own last words say why.
  server.once("exit", (code) => {
    if (!stopping) console.log(`\n✗ server BWA berhenti sendiri (kode ${code}). Log terakhir:\n${log.slice(-3000)}`);
  });

  const api = async (method, p, data) => {
    const res = await fetch(`${url}/api${p}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const json = await res.json();
    return res.ok ? json : { ...json, status: res.status };
  };

  /** A streaming agent run, as the screen starts it: resolves with its last NDJSON event and its status lines. */
  const runAgent = async (p, data = {}) => {
    const res = await fetch(`${url}/api${p}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    if (!res.ok) return { last: { type: "error", status: res.status, ...(await res.json()) }, statuses: [] };
    const events = (await res.text()).trim().split("\n").map((line) => JSON.parse(line));
    return { last: events.at(-1), statuses: events.filter((e) => e.type === "status").map((e) => e.message) };
  };

  let client;
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await api("GET", "/health")).ok) break;
      } catch {
        /* not up yet */
      }
      if (i > 60) throw new Error(`BWA server tidak menyala:\n${log}`);
      await new Promise((r) => setTimeout(r, 250));
    }
    client = new Client({ name: "claude-code", version: "0.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(root, "bridge", "mcp-server.mjs")],
        env: { ...process.env, BWA_URL: url, BWA_AGENT_NAME: "" },
      }),
    );
    const tool = async (name, args = {}) => {
      const res = await client.callTool({ name, arguments: args });
      return { text: res.content.map((c) => c.text).join("\n"), isError: !!res.isError };
    };
    await body({ api, tool, runAgent, client, docs, data, url });
  } finally {
    await client?.close().catch(() => {});
    stopping = true;
    server.kill();
    await new Promise((r) => (server.exitCode !== null ? r() : server.once("exit", r)));
  }
}

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
