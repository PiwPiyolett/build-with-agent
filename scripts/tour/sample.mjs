// The made-up projects of the screenshot tour (scripts/tour-screenshots.mjs): what the stand-in assistant answers, so
// every picture shows the same believable content without an AI account. Everything here is fictional.

export const IDEA_PROMPT = "Aplikasi peminjaman buku perpustakaan sekolah yang mengingatkan siswa sebelum batas kembali";

export const EXPLORATION = {
  title: "Pinjam Buku",
  tagline: "Pinjam, perpanjang, dan kembalikan buku perpustakaan tanpa antre dan tanpa lupa.",
  summary:
    "Aplikasi web untuk perpustakaan sekolah: siswa mencari buku dan memesannya dari HP, pustakawan mencatat peminjaman dengan memindai barcode, dan pengingat otomatis dikirim sebelum batas kembali.",
  problem: "Catatan peminjaman masih di buku tulis, sehingga stok sulit dilacak dan banyak buku terlambat kembali.",
  directions: [
    { id: "d1", title: "Perpustakaan tanpa antre", pitch: "Siswa memesan buku dari HP lalu tinggal mengambilnya di meja pustakawan.", why: "Jam istirahat pendek, antrean di meja jadi masalah utama." },
    { id: "d2", title: "Pengingat yang tidak terlewat", pitch: "Fokus pada pengingat sebelum dan sesudah batas kembali lewat WhatsApp.", why: "Keterlambatan adalah keluhan terbesar pustakawan." },
    { id: "d3", title: "Pojok baca kelas", pitch: "Setiap kelas punya rak kecil yang dicatat lewat aplikasi yang sama.", why: "Memperluas jangkauan buku tanpa menambah ruang." },
    { id: "d4", title: "Rapor literasi", pitch: "Wali kelas melihat berapa buku yang dibaca tiap siswa per semester.", why: "Mendukung program literasi sekolah." },
  ],
  dimensions: [
    {
      id: "target_users", label: "Pengguna", question: "Siapa yang memakai aplikasinya?", multi: true,
      options: [
        { id: "o1", label: "Siswa", detail: "Mencari, memesan, dan memperpanjang buku." },
        { id: "o2", label: "Pustakawan", detail: "Mencatat pinjam dan kembali, mengelola stok." },
        { id: "o3", label: "Wali kelas", detail: "Melihat ringkasan bacaan kelasnya." },
        { id: "o4", label: "Guru mata pelajaran", detail: "Menyarankan buku untuk tugas." },
      ],
    },
    {
      id: "platform", label: "Platform", question: "Di mana aplikasinya dipakai?", multi: true,
      options: [
        { id: "o1", label: "Web di HP", detail: "Dibuka dari browser, tanpa pasang aplikasi." },
        { id: "o2", label: "Web di komputer pustakawan", detail: "Layar lebar untuk meja sirkulasi." },
        { id: "o3", label: "Aplikasi Android", detail: "Untuk notifikasi yang lebih andal." },
        { id: "o4", label: "Bot WhatsApp", detail: "Cek pinjaman lewat chat." },
      ],
    },
    {
      id: "core_features", label: "Fitur inti", question: "Apa saja yang harus bisa dilakukan?", multi: true,
      options: [
        { id: "o1", label: "Katalog dengan pencarian", detail: "Cari judul, penulis, atau mata pelajaran." },
        { id: "o2", label: "Pesan buku dari HP", detail: "Buku disisihkan sampai diambil." },
        { id: "o3", label: "Pinjam dengan pindai barcode", detail: "Pustakawan memindai kartu dan buku." },
        { id: "o4", label: "Perpanjang sendiri", detail: "Sekali perpanjangan tanpa ke perpustakaan." },
        { id: "o5", label: "Pengingat batas kembali", detail: "H-1 dan pada hari batas." },
        { id: "o6", label: "Laporan bulanan", detail: "Buku terpopuler dan keterlambatan." },
        { id: "o7", label: "Riwayat bacaan siswa", detail: "Daftar buku yang pernah dipinjam." },
      ],
    },
    {
      id: "differentiator", label: "Pembeda", question: "Apa yang membuatnya istimewa?", multi: true,
      options: [
        { id: "o1", label: "Tanpa antre di meja", detail: "Pesanan sudah siap saat siswa datang." },
        { id: "o2", label: "Pengingat lewat WhatsApp", detail: "Saluran yang sudah dipakai semua siswa." },
        { id: "o3", label: "Jalan di HP murah", detail: "Ringan dan hemat kuota." },
        { id: "o4", label: "Rekomendasi per jurusan", detail: "Buku yang relevan untuk tiap kelas." },
      ],
    },
    {
      id: "monetization", label: "Pendanaan", question: "Bagaimana aplikasinya dibiayai?", multi: false,
      options: [
        { id: "o1", label: "Dana BOS sekolah", detail: "Biaya server kecil, dibayar sekolah." },
        { id: "o2", label: "Gratis, server sekolah", detail: "Dijalankan di komputer lab." },
        { id: "o3", label: "Langganan antar sekolah", detail: "Dijual ke sekolah lain nanti." },
      ],
    },
    {
      id: "tech_stack", label: "Teknologi", question: "Dibangun dengan apa?", multi: false,
      options: [
        { id: "o1", label: "Next.js + Supabase", detail: "Database dan login siap pakai." },
        { id: "o2", label: "Laravel + MySQL", detail: "Akrab bagi guru RPL dan mudah di-hosting." },
        { id: "o3", label: "SvelteKit + SQLite", detail: "Ringan, cukup satu server kecil." },
      ],
    },
    {
      id: "mvp_scope", label: "Rilis pertama", question: "Seberapa besar versi pertamanya?", multi: false,
      options: [
        { id: "o1", label: "Katalog, pinjam, pengingat", detail: "Cukup untuk satu semester uji coba." },
        { id: "o2", label: "Hanya katalog dan stok", detail: "Pinjam masih manual dulu." },
        { id: "o3", label: "Semua fitur sekaligus", detail: "Lebih lama sebelum bisa dipakai." },
      ],
    },
    {
      id: "integrations", label: "Integrasi", question: "Perlu tersambung ke apa?", multi: true,
      options: [
        { id: "o1", label: "WhatsApp", detail: "Untuk pengingat dan konfirmasi." },
        { id: "o2", label: "Data siswa dari Dapodik", detail: "Impor nama dan kelas sekali setahun." },
        { id: "o3", label: "Pemindai barcode USB", detail: "Dipasang di meja pustakawan." },
      ],
    },
  ],
};

export const SELECTIONS = {
  directionId: "d1",
  choices: {
    target_users: ["o1", "o2", "o3"],
    platform: ["o1", "o2"],
    core_features: ["o1", "o2", "o3", "o4", "o5", "o6"],
    differentiator: ["o1", "o2"],
    monetization: ["o1"],
    tech_stack: ["o2"],
    mvp_scope: ["o1"],
    integrations: ["o1", "o3"],
  },
  notes: "Pustakawan kami hanya satu orang, jadi tampilan mejanya harus sangat sederhana.",
};

export const BRIEF = {
  name: "Pinjam Buku",
  oneLiner: "Siswa memesan dan memperpanjang buku perpustakaan dari HP, pustakawan mencatat dengan sekali pindai.",
  problem: "Catatan peminjaman masih di buku tulis: stok sulit dilacak, antrean panjang saat istirahat, dan banyak buku terlambat kembali.",
  solution:
    "Aplikasi web dengan katalog yang bisa dicari dari HP, pemesanan buku, pencatatan pinjam dan kembali lewat pindai barcode, serta pengingat WhatsApp sebelum batas kembali.",
  targetUsers: ["Siswa", "Pustakawan", "Wali kelas"],
  platforms: ["Web di HP", "Web di komputer pustakawan"],
  coreValue: "Buku kembali tepat waktu tanpa pustakawan harus mengejar siswa satu per satu.",
  keyCapabilities: ["Katalog dengan pencarian", "Pesan buku dari HP", "Pinjam dengan pindai barcode", "Perpanjang sendiri", "Pengingat batas kembali", "Laporan bulanan"],
  monetization: "Dibiayai dana BOS sekolah untuk hosting kecil.",
  techStack: ["Laravel 12", "MySQL 8", "Tailwind CSS", "WhatsApp Cloud API"],
  mvpScope: "Rilis pertama berisi katalog, pemesanan, pinjam dan kembali dengan barcode, serta pengingat. Rapor literasi dan pojok baca kelas belum termasuk.",
  constraints: ["Hanya satu pustakawan", "Harus lancar di HP dengan kuota terbatas"],
};

const node = (id, kind, label, parentId, description, priority, complexity) => ({ id, kind, label, parentId, description, priority, complexity });
export const TOPOLOGY = {
  nodes: [
    node("root", "product", "Pinjam Buku", null, "Perpustakaan sekolah di HP siswa dan meja pustakawan.", "must", 3),
    node("katalog", "module", "Katalog", "root", "Daftar buku yang bisa dicari siswa.", "must", 2),
    node("cari", "feature", "Pencarian buku", "katalog", "Cari menurut judul, penulis, atau mata pelajaran.", "must", 2),
    node("detail", "feature", "Halaman buku", "katalog", "Sinopsis, stok, dan lokasi rak.", "must", 1),
    node("rekomendasi", "feature", "Rekomendasi jurusan", "katalog", "Buku pilihan untuk tiap jurusan.", "could", 3),
    node("pinjam", "module", "Peminjaman", "root", "Alur pesan, pinjam, perpanjang, dan kembali.", "must", 3),
    node("pesan", "feature", "Pesan dari HP", "pinjam", "Buku disisihkan sampai diambil siswa.", "must", 3),
    node("sirkulasi", "feature", "Meja sirkulasi", "pinjam", "Pustakawan mencatat pinjam dan kembali.", "must", 3),
    node("perpanjang", "feature", "Perpanjang sendiri", "pinjam", "Satu kali perpanjangan tanpa datang.", "should", 2),
    node("denda", "feature", "Catatan keterlambatan", "pinjam", "Hari terlambat dicatat otomatis.", "should", 2),
    node("barcode", "integration", "Pemindai barcode", "pinjam", "Pemindai USB di meja pustakawan.", "must", 2),
    node("anggota", "module", "Anggota", "root", "Akun siswa, pustakawan, dan wali kelas.", "must", 2),
    node("masuk", "feature", "Masuk dengan NIS", "anggota", "Siswa masuk dengan NIS dan kata sandi.", "must", 2),
    node("impor", "feature", "Impor data siswa", "anggota", "Nama dan kelas dari berkas Excel.", "should", 2),
    node("pengingat", "module", "Pengingat", "root", "Pesan otomatis sebelum batas kembali.", "must", 3),
    node("h1", "feature", "Pengingat H-1", "pengingat", "Dikirim sehari sebelum batas.", "must", 2),
    node("telat", "feature", "Pemberitahuan terlambat", "pengingat", "Dikirim saat buku lewat batas.", "should", 2),
    node("wa", "integration", "WhatsApp Cloud API", "pengingat", "Mengirim pengingat ke nomor siswa.", "must", 3),
    node("laporan", "module", "Laporan", "root", "Ringkasan untuk pustakawan dan wali kelas.", "should", 2),
    node("bulanan", "feature", "Laporan bulanan", "laporan", "Buku terpopuler dan keterlambatan.", "should", 2),
    node("kelas", "feature", "Ringkasan per kelas", "laporan", "Wali kelas melihat bacaan kelasnya.", "could", 2),
  ],
  links: [
    { source: "masuk", target: "pesan", label: "butuh akun" },
    { source: "detail", target: "pesan", label: "dipesan dari" },
    { source: "sirkulasi", target: "h1", label: "tanggal batas" },
    { source: "sirkulasi", target: "bulanan", label: "data pinjam" },
    { source: "impor", target: "kelas", label: "data kelas" },
  ],
};

const t = (id, phaseId, title, type, priority, estimate, featureIds, dependsOn, description, acceptance, agentHint, screen) => ({
  id, phaseId, title, type, priority, estimate, featureIds, dependsOn, description, acceptance, agentHint, screen,
});
/** Agent 3's plan. `screen` names a BWADesain screen; the stand-in turns it into that screen's id. */
export const PLAN = {
  phases: [
    { id: "P1", name: "Fondasi", goal: "Proyek Laravel, database, dan login siap." },
    { id: "P2", name: "MVP inti", goal: "Siswa bisa memesan dan pustakawan bisa mencatat pinjaman." },
    { id: "P3", name: "Pelengkap", goal: "Pengingat dan laporan berjalan." },
    { id: "P4", name: "Rilis & polesan", goal: "Siap dipakai satu semester uji coba." },
  ],
  tasks: [
    t("T01", "P1", "Siapkan proyek Laravel dan Tailwind", "setup", "high", "M", ["root"], [], "Buat proyek Laravel 12 dengan Tailwind CSS dan struktur folder yang rapi.", ["php artisan serve menampilkan halaman awal", "Tailwind terpasang dan dipakai"], "Pakai Laravel Breeze hanya untuk tata letak, tanpa fitur login bawaannya."),
    t("T02", "P1", "Rancang tabel buku, anggota, dan pinjaman", "database", "high", "M", ["katalog", "anggota", "pinjam"], ["T01"], "Buat migrasi dan model untuk buku, eksemplar, anggota, dan pinjaman.", ["Migrasi berjalan tanpa galat", "Seeder mengisi 30 buku contoh"], "Pisahkan buku (judul) dan eksemplar (barcode) agar stok bisa dihitung."),
    t("T03", "P1", "Masuk dengan NIS untuk siswa", "backend", "high", "M", ["masuk"], ["T02"], "Siswa masuk dengan NIS dan kata sandi; pustakawan punya akun sendiri.", ["Siswa dan pustakawan masuk ke halaman yang berbeda", "Kata sandi salah ditolak dengan pesan jelas"], "Gunakan guard terpisah untuk pustakawan."),
    t("T04", "P2", "Halaman katalog dengan pencarian", "frontend", "high", "M", ["cari"], ["T02"], "Daftar buku dengan pencarian judul, penulis, dan mata pelajaran, cocok untuk layar HP.", ["Pencarian menampilkan hasil kurang dari 1 detik", "Tampilan rapi di lebar 390 px"], "Ikuti layar Katalog di desain.", "Katalog"),
    t("T05", "P2", "Halaman detail buku dan stok", "frontend", "high", "S", ["detail"], ["T04"], "Tampilkan sinopsis, lokasi rak, dan jumlah eksemplar yang tersedia.", ["Stok sesuai jumlah eksemplar yang belum dipinjam"], "Ikuti layar Detail di desain.", "Detail"),
    t("T06", "P2", "Pesan buku dari HP", "backend", "high", "M", ["pesan"], ["T03", "T05"], "Siswa memesan buku; satu eksemplar disisihkan 2 hari sampai diambil.", ["Pesanan mengurangi stok tersedia", "Pesanan kedaluwarsa setelah 2 hari"], "Jalankan pembersihan pesanan lewat scheduler Laravel."),
    t("T07", "P2", "Meja sirkulasi dengan pemindai barcode", "frontend", "high", "L", ["sirkulasi", "barcode"], ["T02"], "Layar pustakawan: pindai kartu siswa lalu buku untuk mencatat pinjam atau kembali.", ["Satu pindai kartu dan satu pindai buku mencatat pinjaman", "Bunyi atau warna berbeda saat pindai gagal"], "Pemindai USB mengetik seperti keyboard; tangkap Enter di akhir kode."),
    t("T08", "P2", "Daftar pinjaman saya dan perpanjang", "frontend", "medium", "M", ["perpanjang"], ["T06"], "Siswa melihat pinjamannya dan memperpanjang satu kali.", ["Perpanjangan kedua ditolak dengan alasan jelas"], "Ikuti layar Pinjaman di desain.", "Pinjaman"),
    t("T09", "P3", "Pengingat WhatsApp H-1", "integration", "high", "M", ["h1", "wa"], ["T07"], "Kirim pengingat sehari sebelum batas kembali lewat WhatsApp Cloud API.", ["Pengingat terkirim sekali per pinjaman", "Nomor tidak valid dicatat, tidak menghentikan antrean"], "Simpan token di .env; jangan pernah di repositori."),
    t("T10", "P3", "Catatan dan pemberitahuan terlambat", "backend", "medium", "S", ["telat", "denda"], ["T09"], "Hitung hari terlambat dan kirim pemberitahuan saat batas terlewat.", ["Hari terlambat dihitung tanpa hari Minggu"], "Pakai kalender libur sederhana di config."),
    t("T11", "P3", "Impor data siswa dari Excel", "backend", "medium", "M", ["impor"], ["T03"], "Pustakawan mengunggah berkas Excel berisi NIS, nama, kelas, dan nomor WhatsApp.", ["Baris yang salah dilaporkan tanpa membatalkan semua"], "Gunakan maatwebsite/excel."),
    t("T12", "P3", "Laporan bulanan pustakawan", "frontend", "medium", "M", ["bulanan"], ["T07"], "Grafik buku terpopuler dan daftar keterlambatan per bulan.", ["Laporan bisa diunduh sebagai PDF"], "Hitung di database, bukan di PHP."),
    t("T13", "P4", "Uji alur pinjam dari awal sampai kembali", "testing", "high", "M", ["pinjam"], ["T08", "T10"], "Tes fitur Laravel untuk pesan, pinjam, perpanjang, dan kembali.", ["php artisan test hijau", "Alur terlambat ikut diuji"], "Pakai factory, bukan data seeder."),
    t("T14", "P4", "Pasang di hosting sekolah", "devops", "medium", "M", ["root"], ["T13"], "Unggah ke hosting, atur cron scheduler, dan cadangan database harian.", ["Aplikasi terbuka lewat domain sekolah", "Cadangan harian tersimpan 14 hari"], "Tulis langkahnya di README untuk pustakawan."),
    t("T15", "P4", "Panduan singkat untuk pustakawan", "docs", "low", "S", ["sirkulasi"], ["T14"], "Satu halaman panduan meja sirkulasi dengan gambar.", ["Pustakawan bisa mencatat pinjaman tanpa bantuan"], "Tulis di Markdown, ekspor ke PDF."),
  ],
};

/** How far the coding agents got, for a board that looks in use. */
export const PROGRESS = {
  done: [
    ["T01", "claude-code", "Proyek Laravel 12 dengan Tailwind siap; halaman awal tampil.", ["composer.json", "resources/css/app.css"]],
    ["T02", "claude-code", "Migrasi buku, eksemplar, anggota, dan pinjaman beserta seeder 30 buku.", ["database/migrations", "database/seeders/BookSeeder.php"]],
    ["T03", "claude-code", "Login siswa dengan NIS dan guard pustakawan terpisah.", ["app/Http/Controllers/Auth", "config/auth.php"]],
    ["T04", "codex", "Katalog dengan pencarian, mengikuti layar Katalog.", ["resources/views/katalog.blade.php"]],
  ],
  working: [["T05", "codex"], ["T07", "claude-code"]],
  blocked: [["T09", "claude-code", "Butuh nomor WhatsApp Business dan token Cloud API dari sekolah."]],
};

export const PRD_STRATEGY = {
  language: "id",
  summary:
    "Pinjam Buku memindahkan pencatatan perpustakaan sekolah dari buku tulis ke aplikasi web. Siswa mencari dan memesan buku dari HP, pustakawan mencatat pinjam dan kembali dengan sekali pindai barcode, dan pengingat WhatsApp dikirim sebelum batas kembali. Rilis pertama ditargetkan untuk satu semester uji coba.",
  background:
    "Perpustakaan dilayani satu pustakawan. Saat istirahat antrean di meja panjang, stok hanya bisa dicek dengan membuka rak, dan sekitar sepertiga pinjaman terlambat kembali karena siswa lupa.",
  goals: ["Waktu layanan di meja turun menjadi kurang dari 30 detik per siswa", "Keterlambatan turun separuh dalam satu semester", "Semua stok tercatat dan bisa dicek dari HP"],
  nonGoals: ["Rapor literasi per siswa", "Pojok baca kelas", "Aplikasi Android terpisah", "Denda berupa uang"],
  metrics: [
    { name: "Waktu layanan", target: "< 30 detik per transaksi", how: "Selisih waktu pindai kartu dan pindai buku" },
    { name: "Keterlambatan", target: "Turun 50%", how: "Pinjaman lewat batas dibanding semester lalu" },
    { name: "Pemakaian siswa", target: "60% siswa aktif per bulan", how: "Siswa yang masuk minimal sekali sebulan" },
  ],
  personas: [
    { name: "Rani", role: "Siswa kelas XI", needs: "Tahu buku tersedia sebelum ke perpustakaan", pains: "Antre lama dan sering lupa batas kembali" },
    { name: "Bu Sari", role: "Pustakawan", needs: "Mencatat cepat tanpa menulis tangan", pains: "Melayani banyak siswa sendirian" },
    { name: "Pak Dimas", role: "Wali kelas", needs: "Melihat kebiasaan membaca kelasnya", pains: "Tidak punya data bacaan siswa" },
  ],
  userStories: [
    { id: "US-01", persona: "Rani", story: "Sebagai siswa, saya ingin mencari buku dari HP, supaya tahu stoknya sebelum datang.", priority: "must", acceptance: ["Hasil pencarian menampilkan stok tersedia"] },
    { id: "US-02", persona: "Rani", story: "Sebagai siswa, saya ingin memesan buku, supaya tidak kehabisan.", priority: "must", acceptance: ["Pesanan disimpan 2 hari"] },
    { id: "US-03", persona: "Bu Sari", story: "Sebagai pustakawan, saya ingin mencatat pinjaman dengan memindai, supaya antrean cepat.", priority: "must", acceptance: ["Satu pinjaman tercatat dengan dua kali pindai"] },
    { id: "US-04", persona: "Rani", story: "Sebagai siswa, saya ingin diingatkan sebelum batas kembali, supaya tidak terlambat.", priority: "must", acceptance: ["Pengingat datang H-1 lewat WhatsApp"] },
    { id: "US-05", persona: "Rani", story: "Sebagai siswa, saya ingin memperpanjang dari HP, supaya tidak perlu ke perpustakaan.", priority: "should", acceptance: ["Perpanjangan hanya sekali"] },
    { id: "US-06", persona: "Bu Sari", story: "Sebagai pustakawan, saya ingin laporan bulanan, supaya bisa melapor ke kepala sekolah.", priority: "should", acceptance: ["Laporan bisa diunduh PDF"] },
  ],
  flows: [
    { name: "Pesan lalu ambil", steps: ["Siswa mencari buku", "Siswa menekan Pesan", "Pustakawan menyiapkan buku", "Siswa mengambil dan pustakawan memindai"] },
    { name: "Pengingat dan kembali", steps: ["Sistem mengirim pengingat H-1", "Siswa mengembalikan buku", "Pustakawan memindai buku"] },
  ],
};

export const PRD_DELIVERY = {
  requirements: [
    { featureId: "cari", items: ["Sistem harus menampilkan hasil pencarian judul, penulis, dan mata pelajaran dalam 1 detik."] },
    { featureId: "pesan", items: ["Sistem harus menyisihkan satu eksemplar selama 2 hari untuk setiap pesanan."] },
    { featureId: "sirkulasi", items: ["Sistem harus mencatat pinjaman dari satu pindai kartu dan satu pindai buku."] },
    { featureId: "h1", items: ["Sistem harus mengirim pengingat WhatsApp sehari sebelum batas kembali."] },
    { featureId: "perpanjang", items: ["Sistem harus mengizinkan satu perpanjangan selama 7 hari."] },
  ],
  nonFunctional: [
    { category: "Kinerja", requirement: "Halaman katalog tampil dalam 2 detik di jaringan 3G." },
    { category: "Keamanan", requirement: "Kata sandi disimpan dengan bcrypt; token WhatsApp hanya di server." },
    { category: "Privasi", requirement: "Nomor WhatsApp siswa hanya terlihat oleh pustakawan." },
    { category: "Aksesibilitas", requirement: "Kontras teks minimal 4,5:1 dan target sentuh 44 px." },
    { category: "Ketersediaan", requirement: "Cadangan database harian, disimpan 14 hari." },
    { category: "Kompatibilitas", requirement: "Berjalan di Chrome Android 5 tahun terakhir." },
  ],
  architecture:
    "Aplikasi Laravel 12 dengan tampilan Blade dan Tailwind, database MySQL di hosting sekolah. Scheduler Laravel menjalankan pengingat dan pembersihan pesanan; pesan dikirim lewat WhatsApp Cloud API.",
  dataEntities: [
    { name: "Buku", fields: "judul, penulis, mapel, rak, sinopsis", notes: "Satu buku punya banyak eksemplar" },
    { name: "Eksemplar", fields: "barcode, buku_id, status", notes: "Status: tersedia, dipesan, dipinjam" },
    { name: "Anggota", fields: "nis, nama, kelas, whatsapp", notes: "Diimpor dari Excel" },
    { name: "Pinjaman", fields: "anggota_id, eksemplar_id, batas, kembali_pada", notes: "Dasar pengingat dan laporan" },
  ],
  release: [
    { name: "MVP", goal: "Satu semester uji coba", features: ["cari", "detail", "pesan", "sirkulasi", "masuk", "h1", "wa", "barcode"] },
    { name: "Rilis 2", goal: "Laporan dan kenyamanan", features: ["perpanjang", "denda", "telat", "bulanan", "impor"] },
  ],
  risks: [
    { risk: "Nomor WhatsApp siswa tidak lengkap", impact: "high", mitigation: "Pengingat juga tampil di aplikasi" },
    { risk: "Pemindai barcode tidak terbaca", impact: "medium", mitigation: "Kode bisa diketik manual" },
    { risk: "Pustakawan kesulitan memakai sistem", impact: "medium", mitigation: "Panduan satu halaman dan pelatihan singkat" },
    { risk: "Hosting sekolah sering mati", impact: "low", mitigation: "Cadangan harian dan pemantauan sederhana" },
  ],
  openQuestions: ["Berapa lama masa pinjam standar?", "Apakah guru juga bisa meminjam?", "Siapa pemegang akun WhatsApp Business?"],
  glossary: [{ term: "Eksemplar", definition: "Satu fisik buku dengan barcode sendiri." }],
};

/** The import example: a short PRD someone already wrote, which BWA assesses. */
export const IMPORT_PROMPT = "PRD Kantin Sekolah";
export const IMPORT_DOC = `# PRD Kantin Sekolah

## Masalah
Antrean kantin saat istirahat pertama sangat panjang, sehingga banyak siswa tidak sempat makan.

## Pengguna
- Siswa kelas X sampai XII
- Penjual di lima kios kantin

## Fitur
1. Siswa memesan makanan dari HP sebelum istirahat.
2. Pembayaran dengan saldo kartu pelajar.
3. Penjual melihat pesanan per jam istirahat.
4. Notifikasi saat pesanan siap diambil.

## Teknologi
Aplikasi web, server sekolah, pembayaran saldo yang sudah dipakai koperasi.
`;
export const ASSESSMENT = {
  checklist: [
    { key: "problem", present: true, note: "antrean saat istirahat" },
    { key: "users", present: true, note: "siswa dan penjual kios" },
    { key: "features", present: true, note: "empat fitur inti" },
    { key: "screens", present: false, note: "belum ada daftar layar" },
    { key: "tech", present: true, note: "web dan saldo koperasi" },
    { key: "constraints", present: false, note: "belum ada batas waktu atau biaya" },
  ],
  start: "topology",
  reason: "Masalah, pengguna, dan fiturnya sudah jelas; layarnya belum dijelaskan.",
};

/** The website example: a quick-path project whose site the stand-in writes in one job. */
export const SITE_PROMPT = "Website perpustakaan sekolah untuk jam buka, koleksi baru, dan cara meminjam";
export const SITE_BRIEF = {
  name: "Perpustakaan Harapan",
  oneLiner: "Website perpustakaan sekolah: jam buka, koleksi baru, dan cara meminjam.",
  problem: "Siswa dan orang tua tidak tahu jam buka dan koleksi terbaru perpustakaan.",
  solution: "Satu website ringan yang bisa dibuka dari HP dan diperbarui pustakawan.",
  targetUsers: ["Siswa", "Orang tua", "Guru"],
  platforms: ["Web"],
  coreValue: "Informasi perpustakaan selalu terbaru di satu alamat.",
  keyCapabilities: ["Jam buka", "Koleksi baru", "Cara meminjam", "Kontak pustakawan"],
  monetization: "Tidak ada; website sekolah.",
  techStack: ["HTML", "CSS", "JavaScript"],
  mvpScope: "Satu halaman berisi jam buka, koleksi baru, cara meminjam, dan kontak.",
  constraints: ["Harus bisa dibuka tanpa internet cepat"],
};

const BOOK_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2Z"/><path d="M8 7h7"/></svg>';
export const SITE_FILES = {
  "index.html": `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Perpustakaan Harapan</title>
<link rel="stylesheet" href="css/style.css">
</head>
<body>
<header class="top">
  <a class="logo" href="index.html">${BOOK_SVG}<span>Perpustakaan Harapan</span></a>
  <nav><a href="#koleksi">Koleksi baru</a><a href="#pinjam">Cara meminjam</a><a href="#kontak">Kontak</a></nav>
</header>
<main>
  <section class="hero">
    <div>
      <p class="kicker">Buka hari ini · 07.00–15.30</p>
      <h1>Rak kami penuh buku baru semester ini.</h1>
      <p class="lead">Cari bacaan untuk tugas, lomba, atau sekadar santai. Pinjam sampai tujuh hari, perpanjang sekali.</p>
      <a class="btn" href="#koleksi">Lihat koleksi baru</a>
    </div>
    <div class="shelf" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span><span></span><span></span></div>
  </section>
  <section id="koleksi" class="section">
    <h2>Koleksi baru</h2>
    <div class="books">
      <article><div class="cover c1"></div><h3>Dasar Jaringan Komputer</h3><p>Untuk kelas X · Rak B2</p></article>
      <article><div class="cover c2"></div><h3>Belajar Python dari Nol</h3><p>Untuk kelas XI · Rak C1</p></article>
      <article><div class="cover c3"></div><h3>Menulis Cerpen yang Memikat</h3><p>Bahasa Indonesia · Rak A4</p></article>
    </div>
  </section>
  <section id="pinjam" class="section steps">
    <h2>Cara meminjam</h2>
    <ol><li><b>Cari bukunya</b> di rak atau tanya pustakawan.</li><li><b>Tunjukkan kartu pelajar</b> di meja sirkulasi.</li><li><b>Kembalikan dalam tujuh hari</b>, atau perpanjang sekali.</li></ol>
  </section>
</main>
<footer id="kontak">
  <p>Perpustakaan Harapan · Gedung B lantai 1 · pustaka@contoh.sch.id</p>
  <!-- bwa:kredit-foto --><!-- /bwa:kredit-foto -->
</footer>
</body>
</html>
`,
  "css/style.css": `:root { --ink: #1d2433; --muted: #5b6478; --brand: #0f766e; --paper: #fbfaf7; --line: #e5e2da; }
* { box-sizing: border-box; }
body { margin: 0; font: 17px/1.6 system-ui, "Segoe UI", sans-serif; color: var(--ink); background: var(--paper); }
a { color: inherit; }
.top { display: flex; align-items: center; justify-content: space-between; padding: 18px 6vw; border-bottom: 1px solid var(--line); background: #fff; }
.logo { display: flex; gap: 10px; align-items: center; font-weight: 700; text-decoration: none; color: var(--brand); }
nav { display: flex; gap: 22px; font-size: 15px; } nav a { text-decoration: none; color: var(--muted); }
.hero { display: grid; grid-template-columns: 1.2fr 1fr; gap: 48px; align-items: center; padding: 64px 6vw 56px; }
.kicker { color: var(--brand); font-weight: 600; margin: 0 0 8px; }
h1 { font: 700 clamp(32px, 4.4vw, 52px)/1.08 Georgia, "Times New Roman", serif; margin: 0 0 16px; letter-spacing: -0.01em; }
.lead { color: var(--muted); max-width: 34em; margin: 0 0 26px; }
.btn { display: inline-block; min-height: 44px; padding: 11px 22px; border-radius: 10px; background: var(--brand); color: #fff; text-decoration: none; font-weight: 600; }
.shelf { display: flex; align-items: flex-end; gap: 10px; height: 240px; padding: 0 20px; border-bottom: 10px solid #8a6a46; }
.shelf span { flex: 1; border-radius: 4px 4px 0 0; background: #0f766e; }
.shelf span:nth-child(1) { height: 78%; } .shelf span:nth-child(2) { height: 92%; background: #b45309; } .shelf span:nth-child(3) { height: 70%; background: #4338ca; }
.shelf span:nth-child(4) { height: 86%; background: #be123c; } .shelf span:nth-child(5) { height: 74%; } .shelf span:nth-child(6) { height: 95%; background: #a16207; } .shelf span:nth-child(7) { height: 66%; background: #334155; }
.section { padding: 40px 6vw; } h2 { font: 700 28px/1.2 Georgia, serif; margin: 0 0 20px; }
.books { display: grid; grid-template-columns: repeat(3, 1fr); gap: 22px; }
.books article { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 16px; }
.cover { height: 120px; border-radius: 8px; margin-bottom: 12px; } .c1 { background: #0f766e; } .c2 { background: #b45309; } .c3 { background: #4338ca; }
.books h3 { margin: 0; font-size: 18px; } .books p { margin: 4px 0 0; color: var(--muted); font-size: 15px; }
.steps ol { margin: 0; padding-left: 22px; } .steps li { margin-bottom: 8px; }
footer { padding: 28px 6vw; border-top: 1px solid var(--line); color: var(--muted); font-size: 15px; }
@media (max-width: 760px) { .hero, .books { grid-template-columns: 1fr; } nav { display: none; } }
`,
};

/** The BWADesain screens of Pinjam Buku, written through the same route the AI designer uses. */
const box = (mode, gap, padding, align = "start", justify = "start") => ({ mode, gap, padding, align, justify, wrap: false });
const fill = (color) => [{ color, opacity: 1 }];
const text = (name, content, fontSize, fontWeight, bind = "Warna/Teks", extra = {}) => ({
  type: "text", name, text: { content, fontSize, fontWeight, lineHeight: 1.3 }, bind: { "text.color": bind },
  sizing: { horizontal: "fill", vertical: "hug" }, ...extra,
});
const book = (title, author, color, icon) => ({
  type: "frame", name: title, radius: 16, fills: fill("#ffffff"), strokes: [{ color: "#dfe7e5", width: 1 }],
  layout: box("row", 14, [12, 14, 12, 12], "center"), sizing: { horizontal: "fill", vertical: "hug" },
  children: [
    { type: "frame", name: "Sampul", width: 56, height: 72, radius: 8, fills: fill(color), layout: box("row", 0, [0, 0, 0, 0], "center", "center"), children: [{ type: "icon", name: "Ikon", width: 24, height: 24, icon: { name: icon }, fills: fill("#ffffff") }] },
    { type: "frame", name: "Isi", fills: [], layout: box("column", 2, [0, 0, 0, 0], "stretch"), sizing: { horizontal: "fill", vertical: "hug" }, children: [text("Judul", title, 16, 600), text("Penulis", author, 14, 400, "Warna/Redup")] },
  ],
});
const screen = (name, children) => ({ type: "screen", name, fills: fill("#f3f7f6"), layout: box("column", 16, [56, 24, 24, 24], "stretch"), children });

export const DESIGN_VARIABLES = [
  { name: "variable.create", params: { id: "v_utama", name: "Warna/Utama", kind: "color", value: "#0f766e" } },
  { name: "variable.create", params: { id: "v_teks", name: "Warna/Teks", kind: "color", value: "#17201e" } },
  { name: "variable.create", params: { id: "v_redup", name: "Warna/Redup", kind: "color", value: "#5b6b67" } },
];
export const DESIGN_BUTTON = {
  type: "component", name: "Tombol", height: 48, x: -260, y: 0, sizing: { horizontal: "hug", vertical: "fixed" }, radius: 12, fills: fill("#0f766e"),
  bind: { "fills.0": "Warna/Utama" }, layout: box("row", 8, [0, 20, 0, 20], "center", "center"),
  children: [
    { type: "icon", name: "Ikon", width: 18, height: 18, icon: { name: "book-open" }, fills: fill("#ffffff") },
    { type: "text", name: "Label", text: { content: "Pinjam buku", fontSize: 15, fontWeight: 600, color: "#ffffff" }, sizing: { horizontal: "hug", vertical: "hug" } },
  ],
};
export const DESIGN_SCREENS = [
  screen("Katalog", [
    text("Judul", "Mau baca apa hari ini?", 28, 700),
    { type: "frame", name: "Cari", height: 48, radius: 12, fills: fill("#ffffff"), strokes: [{ color: "#cfdad7", width: 1 }], layout: box("row", 10, [0, 14, 0, 14], "center"), sizing: { horizontal: "fill", vertical: "fixed" },
      children: [{ type: "icon", name: "Ikon", width: 18, height: 18, icon: { name: "search" }, fills: fill("#5b6b67") }, text("Petunjuk", "Cari judul atau penulis", 15, 400, "Warna/Redup")] },
    text("Subjudul", "Baru datang", 18, 600),
    book("Dasar Jaringan", "Kelas X TJKT", "#0f766e", "network"),
    book("Belajar Python", "Kelas XI PPLG", "#b45309", "code"),
    book("Desain Antarmuka", "Kelas XI DKV", "#4338ca", "palette"),
  ]),
  screen("Detail", [
    { type: "frame", name: "Sampul", height: 260, radius: 20, fills: fill("#0f766e"), layout: box("row", 0, [0, 0, 0, 0], "center", "center"), sizing: { horizontal: "fill", vertical: "fixed" },
      children: [{ type: "icon", name: "Ikon", width: 64, height: 64, icon: { name: "network" }, fills: fill("#ffffff") }] },
    text("Judul", "Dasar Jaringan", 26, 700),
    text("Sinopsis", "Mengenal alamat IP, kabel, dan perangkat jaringan lewat praktik di lab sekolah.", 15, 400, "Warna/Redup"),
    text("Stok", "Tersedia 4 dari 6 buku · Rak B2", 15, 600, "Warna/Utama"),
    { type: "instance", name: "Tombol pinjam", component: "Tombol", set: { Label: { text: { content: "Pesan buku ini" } } },
      interactions: [{ trigger: "click", action: "navigate", target: "Katalog", transition: "slide-right", duration: 300 }] },
  ]),
  screen("Pinjaman", [
    text("Judul", "Pinjaman saya", 28, 700),
    text("Ringkas", "2 buku, kembalikan sebelum Jumat.", 15, 400, "Warna/Redup"),
    book("Belajar Python", "Kembali Kamis", "#b45309", "code"),
    book("Desain Antarmuka", "Kembali Jumat", "#4338ca", "palette"),
    { type: "instance", name: "Tombol perpanjang", component: "Tombol", set: { Label: { text: { content: "Perpanjang semua" } }, Ikon: { icon: { name: "clock" } } } },
  ]),
];
