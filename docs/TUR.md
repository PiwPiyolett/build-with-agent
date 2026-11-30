# Tur Build With Agent

[English](TOUR.md) · **Bahasa Indonesia** · [Kembali ke README](../README.id.md)

Isi BWA dari awal sampai akhir, dengan satu proyek contoh: **Pinjam Buku**, aplikasi peminjaman buku perpustakaan sekolah. Semua gambar memakai edisi umum. Proyek, nama, dan isinya fiktif.

Gambar-gambar ini dibuat otomatis oleh `node scripts/tour-screenshots.mjs`, jadi bisa diambil ulang setiap kali tampilan BWA berubah.

## Daftar isi

1. [Mulai](#1-mulai)
2. [Ide](#2-ide)
3. [Peta fitur](#3-peta-fitur)
4. [Memilih jalur](#4-memilih-jalur)
5. [Task untuk agent coding](#5-task-untuk-agent-coding)
6. [PRD](#6-prd)
7. [Website](#7-website)
8. [BWADesain](#8-bwadesain)
9. [Impor PRD atau brief](#9-impor-prd-atau-brief)
10. [Riwayat dan Pengaturan](#10-riwayat-dan-pengaturan)

## 1. Mulai

![Halaman Utama BWA edisi umum: judul, kotak ide, dan lampu hijau Asisten AI siap](home-umum.jpg)

Halaman Utama. Tulis idemu dalam satu kalimat, lampirkan PRD atau brief yang sudah ada, atau mulai dari desain. Lampu di kanan atas menunjukkan asisten AI sudah siap.

![Panduan Hubungkan asisten AI dengan empat langkah: pasang aplikasi, masuk, hubungkan, mulai percakapan](tur/02-panduan.jpg)

Pertama kali dibuka, BWA menampilkan panduan menghubungkan Claude atau Codex milikmu. Langkah yang bisa dicek BWA tercentang sendiri.

## 2. Ide

![Tahap Ide: kartu ide di kiri, empat arah pengembangan dan pilihan pengguna di kanan](tur/03-ide.jpg)

Agent 1 mengembangkan kalimatmu menjadi arah dan pilihan yang tinggal diklik: pengguna, platform, fitur, teknologi, dan cakupan rilis pertama. Yang tidak kamu pilih akan dipilihkan Agent 1.

## 3. Peta fitur

![Peta fitur: produk, lima modul, fitur, dan integrasi tersusun seperti diagram, dengan ringkasan brief di kanan](tur/04-peta-fitur.jpg)

Agent 1 merangkum pilihanmu menjadi brief, lalu Agent 2 memetakan fitur: produk, modul, fitur, integrasi, dan dependensinya. Ubah seperti diagram: tambah, pindahkan, atau hubungkan node.

![Dialog Edit brief berisi nama produk, masalah, solusi, pengguna, platform, dan tech stack](tur/05-brief.jpg)

Brief bisa diedit kapan saja. Agent 3 dan agent coding membacanya, termasuk tech stack yang dipakai saat task dikerjakan.

## 4. Memilih jalur

![Dialog Mau diapakan idenya? dengan tiga jalur: agent coding, PRD, dan website](tur/06-jalur.jpg)

Satu peta fitur, tiga jalur: dibagi menjadi task untuk agent coding, ditulis menjadi PRD, atau dijadikan website. Jalur lain tetap bisa diambil nanti, dan untuk task atau website kamu bisa mendesain layarnya dulu.

## 5. Task untuk agent coding

![Papan task: progres 4 dari 15, kolom Antre dan Dikerjakan, dan aktivitas agent di kanan](tur/07-task.jpg)

Agent 3 membagi pekerjaan menjadi task berurutan. Claude Code, Codex, atau agent lain yang tersambung mengambil task, mengerjakannya di repositorimu, lalu mencentangnya. Progres dan aktivitasnya tampil langsung.

![Laci task T07 berisi fase, jenis, prioritas, perkiraan waktu, deskripsi, kriteria selesai, dan petunjuk untuk agent](tur/08-laci-task.jpg)

Klik task untuk melihat atau mengubah isinya: kriteria selesai, petunjuk untuk agent, dan task yang harus selesai lebih dulu.

## 6. PRD

![PRD Pinjam Buku dengan daftar isi di kiri dan pratinjau dokumen di kanan](tur/09-prd.jpg)

Jalur PRD menghasilkan Product Requirements Document lengkap dalam satu berkas Markdown: tujuan, persona, user story, kebutuhan, rencana rilis, dan risiko. Siap diunduh atau disalin ke GitHub dan Notion.

## 7. Website

![Layar Website: panel kiri, pratinjau website perpustakaan di kanan](tur/10-website.jpg)

Asisten AI membangun website statis (HTML, CSS, JavaScript) yang bisa dibuka tanpa internet. Pratinjaunya tampil di BWA dalam ukuran HP, tablet, atau desktop.

![Mode Revisi: judul website terpilih dan permintaan perubahan diketik di panel kiri](tur/11-revisi.jpg)

Pilih **Revisi**, klik bagian yang mau diubah, lalu tulis permintaanmu. Klik dua kali pada teks untuk mengeditnya langsung. Setiap perubahan tersimpan sebagai versi yang bisa dibatalkan.

## 8. BWADesain

![Kanvas BWADesain: lapisan di kiri, tiga layar aplikasi di tengah, properti di kanan, kolom permintaan AI di bawah](tur/12-desain.jpg)

Kanvas desain seperti Figma di dalam BWA: layar, komponen, variabel warna, dan auto layout. Gambar sendiri, atau minta AI lewat kolom di bawah kanvas.

![Mode Putar: layar Katalog tampil dalam bingkai HP](tur/13-putar.jpg)

Tombol **Putar** menjalankan prototipenya. Klik bagian yang punya sambungan untuk pindah layar.

![Panel Audit desain di atas kanvas: tidak ada temuan](tur/14-audit.jpg)

**Audit desain** memeriksa kontras teks, ukuran target sentuh, huruf terlalu kecil, dan baris terlalu panjang. Layarnya lalu bisa dibagi menjadi task, dijadikan website, atau diekspor ke PNG, SVG, dan PDF.

## 9. Impor PRD atau brief

![Dialog Dokumenmu sudah dinilai: empat dari enam hal sudah dijelaskan, dengan usulan mulai dari Peta fitur](tur/15-impor.jpg)

Sudah punya dokumen? Seret ke kotak ide. Agent 1 menilai apa yang sudah dijelaskan dan menyarankan titik mulai, jadi kamu bisa melewati langkah yang sudah dijawab dokumenmu.

## 10. Riwayat dan Pengaturan

![Riwayat berisi tiga proyek dengan progresnya masing-masing](tur/16-riwayat.jpg)

Riwayat menyimpan semua proyek beserta tahap dan progresnya.

![Pengaturan, bagian Asisten AI: Claude siap dan terhubung, Codex belum](tur/17-pengaturan.jpg)

Di Pengaturan kamu melihat asisten mana yang terhubung, mengatur cara kerjanya, dan memilih lokasi folder website.
