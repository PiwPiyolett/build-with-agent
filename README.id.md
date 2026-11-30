# Build With Agent (BWA)

[English](README.md) · **Bahasa Indonesia**

Dari satu kalimat ide (atau PRD dan brief yang sudah kamu punya) ke desain layar, task yang dikerjakan dan dicentang agent coding, PRD yang siap dibagikan, atau website yang bisa kamu lihat dan revisi dengan mengkliknya. BWA hadir dalam dua edisi dari kode yang sama: edisi bertema SMK Telkom Purwokerto, dan edisi umum tanpa merek sekolah (lihat Untuk pengembang).

**[Unduh versi terbaru](https://github.com/PiwPiyolett/build-with-agent/releases/latest)** untuk Windows, macOS, atau Linux. BWA gratis dan berjalan di komputermu sendiri.

| Edisi SMK Telkom Purwokerto | Edisi umum |
| --- | --- |
| ![Halaman Utama BWA edisi SMK Telkom Purwokerto: gedung sekolah di bagian atas, judul, dan kotak untuk menulis ide](docs/home.jpg) | ![Halaman Utama BWA edisi umum: peta fitur berwarna indigo di bagian atas, judul, dan kotak untuk menulis ide](docs/home-umum.jpg) |

**[Lihat tur lengkap BWA](docs/TUR.md)**: 17 gambar dari ide sampai website, dengan penjelasan.

| Ide | Peta fitur |
| --- | --- |
| [![Tahap Ide: arah pengembangan dan pilihan yang tinggal diklik](docs/tur/03-ide.jpg)](docs/TUR.md#2-ide) | [![Peta fitur: modul, fitur, dan integrasi tersusun seperti diagram](docs/tur/04-peta-fitur.jpg)](docs/TUR.md#3-peta-fitur) |
| **Task untuk agent coding** | **Website** |
| [![Papan task dengan progres dan aktivitas agent](docs/tur/07-task.jpg)](docs/TUR.md#5-task-untuk-agent-coding) | [![Pratinjau website perpustakaan di layar Website](docs/tur/10-website.jpg)](docs/TUR.md#7-website) |

## Fungsinya

BWA menjalankan tiga agent AI. Otaknya adalah agent coding yang sudah kamu pakai, yaitu **Claude Code atau Codex**, yang tersambung lewat MCP dan memakai langganan atau modelnya sendiri. Tidak perlu API key.

1. **Agent 1 · Pengembang Ide**: mengubah ide mentah menjadi arah pengembangan dan kelompok pilihan yang bisa diklik (pengguna, platform, fitur, stack, cakupan MVP), lalu merangkum pilihanmu menjadi brief proyek.
2. **Agent 2 · Arsitek Fitur**: memetakan brief menjadi peta fitur (produk → modul → fitur, integrasi, dependensi) yang bisa diedit seperti diagram jaringan.
3. **Agent 3**: setelah peta fitur siap, pilih jalurnya:
   - **Kerjakan dengan agent coding**: Agent 3 membagi fitur menjadi task berurutan. Claude Code, Codex, Cursor, dan agent lain mengambilnya lewat MCP, mengerjakannya di repository-mu, lalu mencentangnya di BWA secara langsung.
   - **Jadikan PRD (.md)**: Product Requirements Document lengkap untuk tim, klien, dosen, atau investor.
   - **Jadikan website**: asistenmu membangun website tampilan (HTML, CSS, JavaScript) di foldernya sendiri. Kamu melihatnya langsung di BWA, merevisinya dengan mengklik bagian yang mau diubah, lalu mengekspornya sebagai zip siap unggah. Jalur ini juga bisa dimulai langsung dari tahap Ide, tanpa peta fitur.

Sebelum task atau website, kamu bisa merancang layarnya dulu di **BWADesain**, kanvas desain di dalam BWA (lihat [Mendesain dengan BWADesain](#mendesain-dengan-bwadesain)).

Sudah punya PRD atau brief? Seret ke kotak ide: Agent 1 menilai kelengkapannya, mengusulkan titik mulai, dan semua agen memakainya sebagai acuan (lihat [Impor PRD atau brief](#impor-prd-atau-brief)).

## Pasang

Unduh installer untuk sistemmu dari [rilis terbaru](https://github.com/PiwPiyolett/build-with-agent/releases/latest):

| Sistem | File | Saat pertama dibuka |
| --- | --- | --- |
| Windows | `BWA-Setup-<versi>.exe` | SmartScreen bisa memperingatkan karena installer tidak bertanda tangan: **More info → Run anyway** |
| macOS (Apple Silicon / Intel) | `BWA-<versi>-mac-arm64.dmg` / `-mac-x64.dmg` | Aplikasi tidak bertanda tangan. Kalau macOS bilang aplikasinya rusak atau tidak bisa dibuka, jalankan `xattr -cr /Applications/BWA.app` |
| Linux | `BWA-<versi>-linux-x86_64.AppImage` | `chmod +x BWA-*.AppImage`, lalu jalankan |

Setiap build dinyalakan di Windows, macOS, dan Linux di CI untuk memastikan aplikasinya berjalan dan menyajikan UI. Build macOS dan Linux belum dicoba di perangkat pribadi, jadi laporan sangat diterima.

Aplikasi tetap berjalan di tray (menu bar di macOS) saat jendelanya ditutup, supaya agent tetap bisa menjawab dan mencentang task. Proyek dan pengaturan tersimpan di folder data aplikasi (Windows `%APPDATA%\Build With Agent\data`, macOS `~/Library/Application Support/Build With Agent/data`, Linux `~/.config/Build With Agent/data`).

## Sambungkan Claude Code atau Codex

### Cara A: satu klik di BWA (disarankan)

Saat pertama dibuka, BWA menampilkan panduan **Hubungkan asisten AI**. Panduan ini bisa dibuka lagi dari **Bantuan** atau **Pengaturan** (kanan atas). Ikuti empat langkahnya: pasang aplikasi Claude atau ChatGPT, masuk ke akunmu, klik **Hubungkan**, lalu mulai percakapan baru. Langkah yang bisa diperiksa BWA akan tercentang sendiri. Sebelum mengubah apa pun, BWA menampilkan apa saja yang akan diubah:

- **Claude Code**: menjalankan `claude mcp add bwa --scope user …` dan memasang perintah `/bwa`. BWA juga menemukan `claude` bawaan aplikasi desktop Claude, termasuk versi Microsoft Store, walaupun tidak ada di PATH.
- **Codex**: menulis bagian `[mcp_servers.bwa]` di `~/.codex/config.toml` dan memasang perintah `$bwa` di `~/.agents/skills/bwa`. Isi lain file itu tidak disentuh, dan versi sebelumnya disimpan sebagai `config.toml.bak-bwa`.

Kalau BWA dipindah, dipasang ulang, atau diperbarui, kartunya berubah kuning ("sambungan perlu diperbarui") dan **Perbarui** membereskannya. **Putuskan** mencabut pendaftaran BWA dari agent itu. Tombol ini *bukan* untuk menghentikan asisten: untuk itu cukup tekan Esc atau tutup percakapannya. Perintah manualnya ada di bagian cara manual, di bawah kartu.

### Cara B: plugin Claude Code

Di Claude Code:

```
/plugin marketplace add PiwPiyolett/build-with-agent
/plugin install bwa@build-with-agent
```

Plugin ini menambahkan `/bwa:start`. Saat pertama kali dijalankan dan BWA sedang menyala, perintah ini mendaftarkan MCP server `bwa` sendiri. Setelah itu buka sesi baru dan jalankan lagi.

## Cara pakai

```
Sesi Claude Code, dibuka di folder proyekmu → /bwa
  │ Ide dan Peta fitur: kamu bekerja di BWA, sesi itu menjawab tiap langkah di latar
  ▼
"Bagi jadi task" → task terbentuk
  ▼
Serah-terima: sesi yang sama menjadi agent coding proyek itu
  ├─ "Tunggu perintahku": meringkas rencana, lalu bertanya "Mulai dari T01?"
  └─ "Langsung kerjakan": mengambil, mengerjakan, dan mencentang task satu per satu
```

1. Buka **sesi baru** agent di **folder repository proyekmu** (tempat kodenya akan ditulis).
2. Claude Code: ketik `/bwa` (atau `/bwa:start` dari plugin). Codex: ketik `$bwa`.
3. Lampu di BWA berubah hijau ("Asisten AI siap · Claude"). Kerjakan Ide dan Peta fitur di BWA, dan biarkan sesinya tetap terbuka. Kalau sudah selesai, tutup sesinya, karena selama menunggu pun ia memakai sedikit jatah langgananmu.
4. Pilih apa yang terjadi setelah task terbentuk, di dialog **Mau diapakan idenya?** (di atas tombol "Bagi jadi task") atau di Pengaturan:

| Mode | Yang dilakukan sesi agent |
| --- | --- |
| Tunggu perintahku (default) | Meringkas proyek (fase, jumlah task, task pertama), bertanya "Mulai dari T01?", lalu menunggu jawabanmu |
| Langsung kerjakan | Meringkas singkat, lalu mengambil, mengerjakan, dan mencentang task sampai habis. Kamu tetap bisa menyela lewat chat |

Untuk melanjutkan proyek di sesi baru, ketik `/bwa task` (atau `/bwa task p_xxxx`).

<details>
<summary><b>Perlu diketahui</b></summary>

- Kalau tidak ada agent yang standby selama sekitar 45 detik, run berhenti dengan petunjuk. Job tersimpan di memori, jadi ikut hilang saat BWA ditutup.
- Timeout di Pengaturan membatasi lama agent menjawab satu job setelah mengambilnya. Waktu menunggu di antrean tidak dihitung.
- Satu sesi mengerjakan satu job dalam satu waktu. PRD terdiri dari dua job, jadi lebih cepat kalau ada dua sesi yang standby.
- Kualitas dan kecepatan ditentukan model agent itu sendiri. Untuk ganti model di tengah jalan (misalnya Sonnet untuk ide, Opus untuk peta fitur dan task): tekan Esc, jalankan `/model`, lalu ketik `/bwa` atau "lanjut". Job yang masuk selama jeda menunggu di antrean sekitar dua menit.
- Selama mode otak, sesi agent tidak menyentuh file. Kode baru ditulis setelah serah-terima. Pengecualiannya adalah pekerjaan website, yang hanya menulis ke folder website proyek itu lewat alat `website_*` milik BWA, dan pekerjaan desain, yang hanya mengubah desain BWADesain proyek itu lewat alat `design_*`. Pekerjaan yang membawa dokumen acuanmu juga boleh membacanya (hanya membaca) lewat `get_reference_doc` dan `get_reference_image`.

</details>

<details>
<summary><b>Cara kerjanya</b></summary>

Setiap kali kamu menjalankan agent di UI, BWA menaruh prompt-nya di antrean. Sesi yang standby memanggil `wait_for_brain_job` (long-poll sekitar 100 detik kalau disambungkan lewat BWA, 40 detik kalau manual), menjawab persis sesuai instruksi job, lalu mengirimnya dengan `submit_brain_result`. BWA mengubah jawabannya menjadi ide, peta fitur, atau task. Tiap jawaban kosong memakai satu giliran model, jadi waktu tunggu yang lebih panjang lebih hemat jatah.

</details>

## Jalur PRD

Dari peta fitur, klik **Lanjut: pilih jalur** lalu **Tulis PRD**. Agent 3 menulis strategi dan rincian kebutuhan secara paralel, lalu BWA menyusunnya bersama peta fitur yang sudah kamu edit menjadi satu dokumen: ringkasan, latar belakang, tujuan dan batasan, metrik keberhasilan, persona, platform dan arsitektur, entitas data, cakupan fitur per modul (prioritas MoSCoW, kebutuhan FR-xx), integrasi, dependensi, user story dengan kriteria penerimaan, alur pengguna, kebutuhan non-fungsional, rencana rilis, risiko, pertanyaan terbuka, dan glosarium. Diagram Mermaid tampil sebagai gambar di GitHub dan Notion. Kamu bisa melihat pratinjau, mengedit (tersimpan otomatis), menyalin, atau mengunduh `.md`-nya.

## Jalur Website

Pilih **Jadikan website** setelah peta fitur, atau **Langsung bangun website** di tahap Ide untuk melewati peta fitur. BWA membuat folder untuk websitenya di `Documents\BWA\<nama proyek>` (lokasinya bisa diganti di Pengaturan → Lanjutan), lalu asistenmu menulis seluruh websitenya dalam satu kali kerja lewat alat MCP `website_*` milik BWA, yang tidak bisa menjangkau apa pun di luar folder itu.

- **Bangun**: tambahkan keinginan kalau ada (warna, gaya, bagian). Websitenya HTML, CSS, dan JavaScript biasa, responsif, berbahasa Indonesia kecuali kamu minta lain, dan tidak memuat apa pun dari internet, jadi tetap jalan tanpa internet dan dari zip.
- **Desain**: sebelum menulis kode, asisten membaca referensi desain yang disimpan BWA (gaya, palet warna, pasangan huruf, pola halaman, dan aturan UX dari data ui-ux-pro-max), lalu merencanakan warna dan huruf yang cocok dengan topiknya. Huruf yang dipilih diunduh dari [Fontsource](https://fontsource.org) ke folder `fonts/` website bersama lisensinya (hanya OFL, Apache, atau UFL), jadi website tetap jalan tanpa internet. Kalau tidak ada internet, asisten memakai huruf bawaan sistem.
- **Pratinjau**: website berjalan di dalam BWA dengan alamatnya sendiri (`http://p-<id>.localhost:<port>/`), dalam lebar HP, tablet, atau desktop, dan memuat ulang sendiri saat ada berkas yang berubah.
- **Revisi**: di mode Revisi, klik bagian halaman lalu tulis perubahannya. Kirim sekarang, atau tambahkan ke daftar dan kirim seluruh daftar dalam satu kali kerja. Klik dua kali pada teks biasa untuk mengeditnya langsung, tanpa AI.
- **Riwayat**: BWA menyalin website sebelum setiap perubahan (satu salinan per pekerjaan AI), menyimpan 20 terakhir, dan bisa membatalkan atau memulihkan salinan mana pun.
- **Gambar**: seret gambarmu sendiri ke layar; selebihnya asisten memilih foto berlisensi terbuka dari [Openverse](https://openverse.org) (CC0, Public Domain Mark, CC BY, CC BY-SA), menyimpannya ke folder, dan BWA menulis kreditnya di footer setiap halaman yang menampilkannya. Tanpa API key, Openverse membolehkan 20 pencarian per menit dan 200 per hari untuk satu alamat internet.
- **Ekspor**: unduh zip berisi website di akar zip dan `CARA-MENGUNGGAH.txt`, panduan untuk Netlify Drop, GitHub Pages, dan hosting cPanel.

Di aplikasi Claude, izinkan alat BWA secara permanen saat diminta. Kalau tidak, membangun website akan meminta izin sekali untuk setiap berkas. Perintah `/bwa` di Claude Code sudah mengizinkannya.

## Mendesain dengan BWADesain

![BWADesain: daftar halaman dan lapisan di kiri, kanvas berisi layar di tengah, properti di kanan, dan kolom permintaan untuk AI di bawah](docs/tur/12-desain.jpg)

BWADesain adalah kanvas untuk merancang layar aplikasi atau website di dalam BWA. Mulai lewat **Mulai dari desain** di Halaman Utama, atau pilih **Desain dulu** sebelum membagi task atau membuat website. Semua jalur tetap bisa berjalan tanpa desain.

- **Kanvas**: layar, bingkai, kotak, elips, teks, gambar, dan ikon Lucide, dengan auto layout, beberapa halaman, Ctrl+Z, dan palet perintah (Ctrl+K). Desain 20.000 objek tetap bisa diubah dengan lancar di laptop yang terhubung ke listrik.
- **Komponen dan variabel**: komponen dengan varian, salinan yang ikut berubah, serta variabel warna, angka, dan huruf dengan mode (misalnya Terang dan Gelap) per layar.
- **Prototipe dan gerak**: hubungkan layar dengan panah, atur transisi dan gerak tiap lapisan, lalu tekan **Putar**. Semua gerak berhenti kalau komputermu diatur untuk mengurangi animasi.
- **AI**: tulis permintaan di bawah kanvas (lapisan yang dipilih ikut menjadi konteks), kirim sekarang atau kumpulkan di daftar. **Buat desain dengan AI** membuat sistem desain dulu, lalu layar yang kamu centang. Satu tombol **Batalkan** membatalkan satu pekerjaan AI. Pekerjaan ini memakai asisten yang sama dengan bagian BWA lainnya.
- **Audit desain**: memeriksa kontras teks, ukuran target sentuh, ukuran huruf, dan panjang baris, lalu bisa meminta tinjauan AI.
- **Ke task**: **Bagi jadi task** membuat Agent 3 menautkan task ke layarnya. Agent coding membaca layar itu lewat alat MCP `get_design_screen` (lapisan, variabel, HTML/CSS acuan, dan gambar kalau BWA berjalan sebagai aplikasi desktop).
- **Ke website**: **Jadikan website** menulis satu halaman per layar (satu berkas CSS, tautan dari prototipe, dan gerak) dengan hasil yang sama setiap kali, lalu asisten hanya menambahkan perilaku seperti menu HP dan tampilan responsif. Satu **Batalkan** di layar Website mengembalikan keduanya. Gambar untuk website paling besar 5 MB.
- **Ekspor**: PNG (1× atau 2×), SVG berisi bentuk dan teks asli, dan PDF semua layar hanya tersedia di aplikasi desktop. Berkas `.bwadesain` untuk berbagi tersedia di mana saja, dan dibuka lewat **Buka .bwadesain**.

Desain disimpan di `Documents\BWA\<nama proyek>\desain` (desain saja di `Documents\BWA\Desain\<nama>\desain`). BWADesain terinspirasi cara kerja [FigCraft](https://github.com/storytold/figcraft): satu daftar perintah untuk tangan, palet, dan AI. Tidak ada kode FigCraft di dalamnya. BWA tidak membuka berkas Figma, dan belum mendukung edit vektor, Smart Animate, atau kolaborasi.

## Impor PRD atau brief

Sudah punya dokumen? Seret ke kotak ide di Halaman Utama, lampirkan lewat ikon klip, atau tempel isinya (tempelan lebih dari 1.000 huruf otomatis menjadi lampiran, jadi tidak ada yang terpotong). Lalu klik **Impor dan nilai**.

- **Berkas**: PDF, Word (.docx), OpenDocument (.odt), RTF, HTML, Markdown, dan teks biasa, ditambah gambar PNG, JPG, dan WebP sebagai contoh tampilan yang kamu mau. Paling besar 20 MB per berkas dan 20 acuan per proyek. Gambar di dalam PDF atau Word tidak dibaca. PDF hasil pindai (gambar halaman, tanpa teks) ditolak dengan pesan yang jelas, karena BWA tidak membaca tulisan di dalam gambar.
- **Penilaian**: Agent 1 mengecek enam hal (masalah, pengguna, fitur, layar, teknologi, batasan) lalu mengusulkan titik mulai. Usulannya tidak pernah melampaui daftar periksanya sendiri, dan kamu bebas memilih titik mana pun:
  - **Mulai dari Ide**: Agent 1 mengembangkan idenya seperti biasa, dengan dokumenmu sebagai acuan.
  - **Mulai dari Peta fitur**: Agent 1 menyusun brief dari dokumenmu; kamu memeriksanya, lalu memetakan fitur.
  - **Langsung pilih jalur**: brief dan peta fitur disusun dari dokumenmu, lalu pilihan jalur langsung terbuka.
- **Acuan untuk semua agen**: Ide, Peta fitur, Task, PRD, dan Website menerima dokumenmu, utuh sampai 30.000 huruf per pekerjaan. Dokumen yang lebih panjang dikirim sebagai ringkasan, yang dibuat sekali oleh asistenmu saat pertama kali dibutuhkan; teks lengkapnya tetap bisa dibaca lewat alat `get_reference_doc`. Hanya agen Website yang menerima gambar (`get_reference_image`), beserta keteranganmu untuk asisten yang tidak bisa melihat gambar.
- **Dokumen acuan**: ikon klip di samping nama proyek membuka acuan proyek itu di tahap mana pun. Tambah atau hapus berkas, dan beri keterangan pada gambar. Kalau namanya sudah ada, pilih mengganti berkas lama atau menyimpan keduanya.

## Untuk pengembang

<details>
<summary><b>Agent coding lain</b></summary>

Agent yang hanya mengerjakan task (tanpa mode otak) bisa disambungkan dari halaman Task lewat **Hubungkan agent**, yang memberi perintah siap salin untuk Claude Code, Codex, Cursor, Gemini CLI, Windsurf, Cline, dan Claude Desktop (semuanya memakai format `mcpServers` yang sama).

Tool MCP: `list_projects`, `get_project_context`, `get_prd`, `get_design_screen`, `list_tasks`, `get_next_task`, `get_task`, `claim_task`, `add_task_note`, `complete_task`, `block_task`, `release_task`, `create_task`, prompt `kerjakan_task`, serta untuk mode otak `wait_for_brain_job`, `submit_brain_result`, `fail_brain_job`, dan prompt `jadi_otak`. Pekerjaan website memakai alat `website_*`, dan pekerjaan desain memakai `design_inspect`, `design_write_screen`, `design_run_command`, `design_screenshot`, `design_guide`, dan `design_audit`.

Agent tanpa MCP bisa memakai CLI (`node bridge/cli.mjs help`) atau REST API di `/api/agent/projects/:id/…` (`context`, `prd`, `tasks`, `tasks/next`, `tasks/:taskId/claim`, `note`, `complete`, `block`, `release`).

</details>

<details>
<summary><b>Menjalankan dari kode sumber</b></summary>

Butuh Node.js 22.6 atau lebih baru.

```bash
npm install
npm run dev        # API di http://127.0.0.1:3900, UI di http://localhost:5173
```

Mode produksi (satu port): `npm run build && npm start`, lalu buka http://127.0.0.1:3900.

Aplikasi desktop: `npm run desktop` untuk mencoba, atau bangun installer dengan `npm run desktop:dist` (Windows), `desktop:dist:mac`, atau `desktop:dist:linux`. Setiap tag `v*` yang di-push membangun ketiganya di [GitHub Actions](.github/workflows/release.yml) dan melampirkannya ke draft release.

Edisi umum: aplikasi yang sama tanpa nama, logo, dan gambar sekolah, dengan warna indigo. Bangun installer Windows-nya dengan `npm run desktop:dist:umum` (`release/BWA-Umum-Setup-<versi>.exe`), atau coba UI web-nya dengan `BWA_EDITION=umum npm run dev`. Kedua edisi memakai app id dan folder data yang sama, karena keduanya mendaftarkan server MCP yang sama dan hanya satu BWA yang bisa berjalan sekaligus. Jadi memasang satu edisi akan menggantikan edisi lain, dan proyeknya tetap ada.

Versi web dan desktop memakai kode dan port yang sama (3900), jadi jalankan salah satu saja. Datanya terpisah (versi web memakai folder `data/`).

Tes (masing-masing memakai server, folder data, dan folder konfigurasi Claude Code/Codex sementara, jadi pengaturanmu tidak tersentuh):

```bash
node scripts/brain-smoke-test.mjs     # otak MCP dari ujung ke ujung
node scripts/connect-smoke-test.mjs   # sambungkan satu klik (butuh Claude Code terpasang; BWA_TEST_CODEX=1 juga memeriksa lewat Codex CLI sungguhan)
node --import tsx scripts/setup-guide-test.mjs   # logika langkah panduan Hubungkan asisten AI
node --import tsx scripts/ui-logic-test.mjs      # alamat halaman, progres di Riwayat, arah gerak pendaran merah
node --import tsx scripts/desktop-shell-test.mjs # menu aplikasi dan pesan saat menutup jendela di tiap sistem operasi
node --import tsx scripts/website-test.mjs        # jalur Website: berkas yang aman, versi, pratinjau, foto, kredit, ekspor
node --import tsx scripts/website-design-test.mjs # referensi desain, huruf tanpa internet, satu daftar alat website
node --import tsx scripts/import-test.mjs         # impor PRD dan brief: pembaca berkas, API acuan, pekerjaan agen, penilaian
node --import tsx scripts/design-test.mjs         # BWADesain: dokumen dan perintah, komponen, prototipe, gerak, pekerjaan AI, audit, website, ekspor
node scripts/launch-test.mjs          # menyalakan aplikasi desktop hasil build dari release/ lalu memeriksanya
node scripts/tour-screenshots.mjs     # mengambil ulang gambar tur (docs/tur) lewat server dan browser sementara
```

</details>

<details>
<summary><b>Opsional: 9router</b></summary>

BWA juga bisa memakai [9router](https://github.com/decolua/9router), proxy API OpenAI-compatible, sebagai otak. Pilihan ini tersembunyi secara default. Aktifkan dengan `BWA_ENABLE_9ROUTER=1` di `.env` (web) atau `"enable9router": true` di `settings.json` folder data (desktop), lalu jalankan ulang BWA. Setelah itu Pengaturan menampilkan pilihan sumber otak, lengkap dengan model per agent. Lihat `.env.example`.

</details>

<details>
<summary><b>Struktur proyek</b></summary>

```
server/app.ts          aplikasi HTTP (Hono): rute, jembatan agent; server/index.ts menjalankannya untuk versi web
server/agents/         prompt dan normalisasi Agent 1 (ide), 2 (peta fitur), 3 (task, PRD)
server/llm.ts          titik masuk otak: chat() → server/brainQueue.ts (MCP) atau 9router (opsional)
server/brainQueue.ts   antrean job untuk otak MCP (long-poll, timeout, status standby, serah-terima)
server/connect.ts      sambungkan satu klik untuk Claude Code dan Codex
server/website/        jalur Website: akses berkas yang aman, folder, versi, server pratinjau, foto, kredit, ekspor, referensi desain, huruf
server/agents/website.ts  instruksi untuk pekerjaan website asisten (bangun, revisi)
shared/websiteTools.ts satu daftar alat website_* yang boleh dipakai pekerjaan website
shared/design/         inti BWADesain: model dokumen, perintah, komponen, variabel, gerak, audit, HTML, website, SVG
server/design/         BWADesain di server: folder, versi, pekerjaan AI, alat agen, tangkapan layar, ekspor, jadi website
server/agents/design.ts  instruksi untuk pekerjaan desain asisten
shared/designTools.ts  satu daftar alat design_* yang boleh dipakai pekerjaan desain
src/design/            layar BWADesain: kanvas, panel, kolom AI, mode Putar, ekspor
server/references/     dokumen acuan yang diimpor: pembaca (PDF, Word, ODT, RTF, HTML), penyimpanan, bagian acuan untuk agen
server/agents/assess.ts  penilai impor (daftar periksa, titik mulai) dan brief yang disusun dari dokumen
shared/importFiles.ts  jenis berkas dan batas untuk impor, dipakai bersama server dan layar
third_party/           karya pihak lain yang ikut BWA: data desain ui-ux-pro-max, lisensi frontend-design, taste-skill, web-interface-guidelines
bridge/                MCP server (stdio) dan CLI untuk agent coding
plugins/bwa/           plugin Claude Code (/bwa:start); juga dipasang sebagai /bwa oleh tombol Hubungkan, dan codex/ sebagai $bwa
.claude-plugin/        marketplace plugin untuk repository ini
electron/main.ts       aplikasi desktop: server di dalam aplikasi, jendela, tray
electron/platform.ts   yang berbeda di tiap sistem operasi: menu aplikasi, pesan saat menutup jendela
shared/types.ts        model data bersama
shared/setupGuide.ts   logika langkah panduan Hubungkan asisten AI; teksnya di src/lib/setupGuide.ts
src/                   UI React: Halaman Utama, Riwayat, Bantuan, Ide, Peta fitur, Desain, Task, PRD, Website
src/website/picker.js  pemilih elemen yang ditambahkan pratinjau ke setiap halaman website
src/lib/editions.ts    isi tiap edisi: judul, nama sekolah, logo, gambar, daftar pembuat
src/lib/brand.ts       edisi yang sedang dibangun, dan kutipan
editions/              berkas merek tiap edisi (telkom, umum); hanya yang dipilih yang ikut dibangun
scripts/               build desktop, ikon, tes
```

</details>

## Keamanan

- Server hanya mendengarkan di 127.0.0.1 dan menolak Host atau Origin selain localhost, jadi situs web lain tidak bisa memanggilnya.
- Menyambungkan agent hanya mengubah konfigurasinya setelah kamu setuju, dan hanya entri milik BWA.
- Alat website hanya menjangkau folder website proyek itu: jalur yang keluar folder, nama perangkat Windows, dan tautan yang menunjuk ke luar ditolak. Pratinjau berjalan di port-nya sendiri, di `p-<id>.localhost`, yang ditolak API sebagai origin.
- Alat desain hanya mengubah desain proyek itu. Berkas `.bwadesain` dari orang lain diperiksa dulu: gambar hanya boleh dari folder `gambar/` miliknya, dan nama huruf atau id yang bisa menyisipkan CSS ditolak.
- Dokumen acuan yang diimpor tetap di folder data BWA di komputer ini dan ikut terhapus bersama proyeknya. Yang dikirim ke asistenmu hanya teksnya, atau ringkasannya, di pekerjaan yang memakainya.
- Untuk mengakses BWA dari perangkat lain, set `HOST=0.0.0.0` dan `BWA_ALLOWED_HOSTS` dengan sadar.

## Lisensi

[MIT](LICENSE) © Ariqo Banyusila Abrar

Lisensi MIT berlaku untuk kode. Logo Telkom Schools dan gambar sekolah di `editions/telkom/brand/` milik pemiliknya masing-masing dan tidak termasuk dalam lisensi ini. Logo dan gambar edisi umum di `editions/umum/brand/` dibuat untuk BWA dan termasuk dalam lisensi ini.

`third_party/` berisi karya pihak lain dengan lisensinya sendiri: data desain ui-ux-pro-max buatan Next Level Builder (MIT, `third_party/ui-ux-pro-max/LICENSE`), dan lisensi skill frontend-design dari [anthropics/skills](https://github.com/anthropics/skills) (Apache License 2.0, `third_party/frontend-design/LICENSE.txt`), yang aturan desainnya diadaptasi di `server/agents/website.ts`. Untuk BWADesain, aturannya juga diadaptasi dari [taste-skill](https://github.com/Leonxlnx/taste-skill) buatan Leonxlnx (MIT, `third_party/taste-skill/LICENSE`) dan [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) buatan Vercel (MIT, `third_party/web-interface-guidelines/LICENSE`) di `server/agents/design.ts`. Ikonnya dari [Lucide](https://lucide.dev) (ISC), dan PDF digabung dengan [pdf-lib](https://pdf-lib.js.org) (MIT). Pustaka geraknya ditulis BWA sendiri; GSAP dan React Bits hanya menjadi inspirasi, tanpa kode keduanya. Huruf yang diunduh BWA ke sebuah website tetap memakai lisensinya sendiri, yang disimpan di sebelahnya di `fonts/`.
