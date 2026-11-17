// Ekspor: the website as one zip, ready to upload. The files sit at the zip's root, so what comes out of it goes
// straight into public_html, a GitHub repository or Netlify Drop. BWA's version copies live in its data folder and
// never come along; neither do the user's own files that BWA does not manage.
import { strToU8, zipSync, type Zippable } from "fflate";
import { listFiles, readBytes } from "./files.ts";

export const GUIDE_NAME = "CARA-MENGUNGGAH.txt";

/** Windows line breaks, so even an old Notepad shows it as lines. */
export const UPLOAD_GUIDE = [
  "CARA MENGUNGGAH WEBSITE INI",
  "Dibuat dengan Build With Agent (BWA)",
  "",
  "Isi zip ini sudah siap dipakai: index.html adalah halaman depannya.",
  "Ekstrak dulu zip ini ke sebuah folder baru, lalu pilih salah satu cara di bawah.",
  "",
  "1. Netlify Drop (gratis, tanpa kode)",
  "   - Buka https://app.netlify.com/drop, lalu masuk atau buat akun Netlify supaya websitenya tidak hilang.",
  "   - Seret folder hasil ekstrak ke halaman itu.",
  "   - Netlify memberi alamat website, misalnya https://nama-acak.netlify.app. Namanya bisa diganti di pengaturan situs.",
  "",
  "2. GitHub Pages (gratis, butuh akun GitHub)",
  "   - Buat repository baru yang Public di https://github.com/new.",
  '   - Klik "uploading an existing file", seret semua ISI folder hasil ekstrak (bukan foldernya), lalu klik Commit changes.',
  "   - Buka Settings > Pages, pilih Deploy from a branch, Branch: main, folder / (root), lalu Save.",
  "   - Beberapa menit kemudian website muncul di https://<akunmu>.github.io/<nama-repository>/.",
  "",
  "3. Hosting sendiri atau milik sekolah (cPanel)",
  "   - Masuk ke cPanel, buka File Manager, lalu masuk ke folder public_html (atau folder subdomainnya).",
  "   - Unggah zip ini lalu klik kanan > Extract, atau unggah semua isi folder hasil ekstrak.",
  "   - Pastikan index.html berada langsung di public_html, bukan di dalam folder lain.",
  "",
  "Catatan",
  "- Website ini tidak butuh database atau server khusus: isinya hanya HTML, CSS, JavaScript, dan gambar.",
  "- Kalau website memakai foto dari Openverse, kredit foto di bagian bawah halaman wajib tetap ada.",
  "- Untuk mengubah website: buka lagi proyeknya di BWA, revisi, lalu ekspor ulang.",
  "",
].join("\r\n");

/** Every managed file at its own path, plus the upload guide. Pictures and fonts are already compressed, so they are stored as they are. */
export function exportZip(folder: string): Uint8Array {
  const entries: Zippable = {};
  for (const file of listFiles(folder)) {
    const { bytes } = readBytes(folder, file.path);
    entries[file.path] = file.kind === "text" ? bytes : [bytes, { level: 0 }];
  }
  entries[GUIDE_NAME] = strToU8(UPLOAD_GUIDE);
  return zipSync(entries, { level: 6 });
}
