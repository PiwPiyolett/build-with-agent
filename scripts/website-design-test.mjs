// The design skill of the Website feature: the ui-ux-pro-max data BWA searches for the AI, the fonts it can download
// into a site, and the design rules in the AI's instructions.
//   node --import tsx scripts/website-design-test.mjs
// Nothing here needs the internet: the font service is a stand-in.

import fs from "node:fs";
import { buildJob, reviseJob, WEBSITE_TOOLS } from "../server/agents/website.ts";
import { chatViaBrain, failJob, waitForJob } from "../server/brainQueue.ts";
import { designGuide, loadDesignData, parseCsv, recommend } from "../server/website/design.ts";
import { allowedLicense, chooseFiles, fontFaceCss, fontId, parseFontsource, prepareFont } from "../server/website/fonts.ts";

let failures = 0;
const check = (ok, label) => {
  console.log(`${ok ? "✓" : "✗"} ${label}`);
  if (!ok) failures++;
};

// ---------- reading the data files ----------

const rows = parseCsv('a,b,c\n1,"x, y","kata ""halo"""\n2,"baris satu\nbaris dua",z\n');
check(
  JSON.stringify(rows) === JSON.stringify([
    { a: "1", b: "x, y", c: 'kata "halo"' },
    { a: "2", b: "baris satu\nbaris dua", c: "z" },
  ]),
  "CSV: koma, tanda kutip ganda, dan baris baru di dalam kutipan terbaca benar",
);
check(JSON.stringify(parseCsv("a,b\r\n1,2\r\n")) === JSON.stringify([{ a: "1", b: "2" }]), "CSV dengan akhir baris Windows terbaca, tanpa baris kosong di akhir");

const data = loadDesignData();
check(data.products.some((p) => p["Product Type"] === "Bakery/Cafe"), "data jenis produk termuat (ada Bakery/Cafe)");
check(data.styles.some((s) => s["Style Category"] === "Minimalism & Swiss Style"), "data gaya visual termuat");
check(data.typography.length >= 70 && data.colors.length >= 150 && data.ux.length >= 100, "data huruf, warna, dan aturan UX termuat lengkap");

// ---------- one recommendation for a kind of website ----------

const cafe = recommend(data, "coffee cafe");
check(cafe.product?.["Product Type"] === "Bakery/Cafe", "kata kunci coffee cafe cocok dengan jenis Bakery/Cafe");
check(/^#[0-9A-F]{6}$/i.test(cafe.palette?.Primary ?? ""), "rekomendasi membawa palet warna dengan kode hex");
check(cafe.styles.some((s) => s["Style Category"] === "Vibrant & Block-based"), "gaya yang disarankan jenis produk itu ikut dibawa");
check(!!cafe.landing, "pola halaman landing ikut dibawa");
check(cafe.fonts.length === 2, "dua pasangan huruf disarankan");
check(cafe.ux.length >= 3, "aturan UX penting ikut dibawa");
check(!cafe.ux.some((u) => /Authentication|Password|AI Interaction/.test(`${u.Issue} ${u.Category}`)), "aturan umum tidak membawa soal login atau AI, karena website BWA statis");

const school = recommend(data, "tutoring school education");
check(/Educational|E-learning/.test(school.product?.["Product Type"] ?? ""), "kata kunci pendidikan cocok dengan jenis produk pendidikan");

const nothing = recommend(data, "zzqx");
check(nothing.product === null && nothing.ux.length >= 3, "kata kunci yang tidak dikenal: tanpa jenis produk, aturan UX umum tetap ada");

// ---------- what the AI reads ----------

const guide = designGuide(data, "rekomendasi", "coffee cafe");
check(/#[0-9A-F]{6}/i.test(guide) && guide.includes("Bakery/Cafe"), "panduan untuk AI memuat jenis produk dan kode warnanya");
check(!/fonts\.googleapis\.com|@import/.test(guide), "panduan tidak menyuruh memuat Google Fonts dari internet");
check(/website_use_font/.test(guide), "panduan mengarahkan huruf lewat website_use_font");
check(guide.length < 6000, "panduan cukup ringkas untuk satu pekerjaan (di bawah 6.000 huruf)");

const fonts = designGuide(data, "huruf", "elegant luxury");
check(/Classic Elegant/.test(fonts) && /Playfair Display/.test(fonts), "mencari huruf menurut suasana menemukan pasangan yang cocok");
const unknownTopic = designGuide(data, "entah", "coffee");
check(/rekomendasi|gaya|warna|huruf|halaman|ux/.test(unknownTopic), "topik yang tidak dikenal dijawab dengan daftar topik yang ada");

// ---------- fonts: downloaded into the site, so it still works offline ----------

check(fontId("Playfair Display") === "playfair-display" && fontId("  DM Sans ") === "dm-sans", "nama huruf menjadi id Fontsource");
check(allowedLicense("OFL-1.1") && allowedLicense("Apache-2.0") && allowedLicense("UFL-1.0") && !allowedLicense("Proprietary"), "hanya lisensi huruf bebas yang diterima");

// Shaped like api.fontsource.org/v1/fonts/nunito-sans (fetched on 2026-11-17), cut down.
const cdn = "https://cdn.jsdelivr.net/fontsource/fonts/nunito-sans@5.2.7";
const file = (subset, weight, style) => ({ url: { woff2: `${cdn}/${subset}-${weight}-${style}.woff2` } });
const variant = (weight) => ({
  normal: { latin: file("latin", weight, "normal"), "latin-ext": file("latin-ext", weight, "normal"), vietnamese: file("vietnamese", weight, "normal") },
  italic: { latin: file("latin", weight, "italic"), "latin-ext": file("latin-ext", weight, "italic") },
});
const nunitoMeta = {
  id: "nunito-sans",
  family: "Nunito Sans",
  category: "sans-serif",
  license: "OFL-1.1",
  weights: [200, 300, 400, 500, 600, 700, 800, 900],
  styles: ["italic", "normal"],
  subsets: ["latin", "latin-ext", "vietnamese"],
  unicodeRange: { latin: "U+0000-00FF,U+0131", "latin-ext": "U+0100-02BA,U+02BD-02C5", vietnamese: "U+0102-0103" },
  variants: Object.fromEntries([200, 300, 400, 500, 600, 700, 800, 900].map((w) => [String(w), variant(w)])),
};
const info = parseFontsource(nunitoMeta);
check(info?.family === "Nunito Sans" && info.license === "OFL-1.1", "data Fontsource diurai");
check(parseFontsource({ hello: 1 }) === null, "data Fontsource yang rusak ditolak");

let picked = chooseFiles(info, [400, 700], false);
check(
  picked.map((f) => `${f.subset}-${f.weight}-${f.style}`).sort().join(" ") === "latin-400-normal latin-700-normal latin-ext-400-normal latin-ext-700-normal",
  "bobot yang diminta diunduh untuk huruf latin dan latin-ext saja",
);
picked = chooseFiles(info, [650], false);
check(picked.every((f) => f.weight === 600 || f.weight === 700) && new Set(picked.map((f) => f.weight)).size === 1, "bobot yang tidak ada diganti yang terdekat");
picked = chooseFiles(info, [200, 300, 400, 500, 600, 700], false);
check(new Set(picked.map((f) => f.weight)).size === 4, "paling banyak empat bobot, supaya website tetap ringan");
check(chooseFiles(info, [400], true).some((f) => f.style === "italic"), "huruf miring hanya diunduh kalau diminta");

const css = fontFaceCss(info, chooseFiles(info, [400], false));
check(
  css.includes('font-family: "Nunito Sans"') &&
    css.includes('url("nunito-sans-latin-400-normal.woff2") format("woff2")') &&
    css.includes("unicode-range: U+0000-00FF,U+0131") &&
    css.includes("font-display: swap"),
  "@font-face menunjuk berkas di sebelahnya, dengan unicode-range dan font-display",
);
check(!/https?:/.test(css), "@font-face tidak memuat apa pun dari internet");

// A stand-in for Fontsource, jsDelivr and the google/fonts repository.
const woff2 = Buffer.from("wOF2-palsu");
const fakeFetch = (routes) => async (url) => {
  const hit = routes[String(url)];
  if (hit === "putus") throw new TypeError("fetch failed");
  if (!hit) return new Response("tidak ada", { status: 404 });
  return typeof hit === "string" ? new Response(hit) : hit instanceof Buffer ? new Response(hit) : Response.json(hit);
};
const routes = {
  "https://api.fontsource.org/v1/fonts/nunito-sans": nunitoMeta,
  [`${cdn}/latin-400-normal.woff2`]: woff2,
  [`${cdn}/latin-ext-400-normal.woff2`]: woff2,
  "https://raw.githubusercontent.com/google/fonts/main/ofl/nunitosans/OFL.txt": "Copyright 2016 The Nunito Sans Project Authors\n\nThis Font Software is licensed under the SIL Open Font License, Version 1.1.",
};
const ready = await prepareFont("Nunito Sans", [400], false, { fetch: fakeFetch(routes) });
check(ready.files.length === 2 && ready.files.every((f) => f.name.startsWith("nunito-sans-") && f.bytes.equals(woff2)), "berkas woff2 diunduh dan diberi nama rapi");
check(ready.cssName === "nunito-sans.css" && ready.css.includes("@font-face"), "berkas CSS hurufnya disiapkan");
check(ready.licenseName === "nunito-sans-LISENSI.txt" && ready.license.includes("Copyright 2016 The Nunito Sans Project Authors"), "teks lisensi resmi huruf ikut disimpan");

const noLicenseText = await prepareFont("Nunito Sans", [400], false, { fetch: fakeFetch({ ...routes, "https://raw.githubusercontent.com/google/fonts/main/ofl/nunitosans/OFL.txt": undefined }) });
check(/SIL Open Font License/.test(noLicenseText.license) && /openfontlicense\.org/.test(noLicenseText.license), "teks lisensi tidak bisa diunduh: catatan lisensi dengan tautan resminya");

const statusOf = async (fn) => {
  try {
    await fn();
    return "ok";
  } catch (err) {
    return `${err.status} ${err.message}`;
  }
};
check((await statusOf(() => prepareFont("Huruf Khayalan", [400], false, { fetch: fakeFetch(routes) }))).startsWith("404"), "huruf yang tidak ada: 404");
const offline = await statusOf(() => prepareFont("Nunito Sans", [400], false, { fetch: fakeFetch({ "https://api.fontsource.org/v1/fonts/nunito-sans": "putus" }) }));
check(offline.startsWith("502") && /huruf sistem/.test(offline), "tanpa internet: AI diminta memakai huruf sistem");
const paid = await statusOf(() => prepareFont("Nunito Sans", [400], false, { fetch: fakeFetch({ ...routes, "https://api.fontsource.org/v1/fonts/nunito-sans": { ...nunitoMeta, license: "Proprietary" } }) }));
check(paid.startsWith("422"), "huruf dengan lisensi tidak bebas ditolak");

// ---------- the design rules in the AI's instructions ----------

const project = { id: "p_ab12", name: "Kopi Teras", prompt: "website warung kopi", brief: null, idea: null, topology: null };
const build = buildJob(project, { wishes: "", files: [], rebuild: false });
check(/website_design_guide/.test(build.system) && /"rekomendasi"/.test(build.system), "bangun: AI diminta mengambil referensi desain lebih dulu");
check(/4-6/.test(build.system) && /type scale|skala huruf/i.test(build.system), "bangun: AI menyusun rencana warna dan huruf sebelum menulis kode");
check(/eyebrow/i.test(build.system) && /terracotta/i.test(build.system), "bangun: ciri desain buatan AI yang harus dihindari disebutkan");
check(/website_use_font/.test(build.system) && /system font/i.test(build.system), "bangun: huruf lewat website_use_font, huruf sistem sebagai cadangan");
check(/no CDN/i.test(build.system) && !/no Google Fonts or other web fonts/.test(build.system), "bangun: tetap tanpa internet, tetapi huruf yang diunduh BWA boleh");
check(/prefers-reduced-motion/.test(build.system), "bangun: gerakan menghormati prefers-reduced-motion");
const revise = reviseJob(project, [{ id: "r1", request: "ganti warna tombol", element: null, createdAt: "" }], []);
check(/existing design system/i.test(revise.system), "revisi: sistem desain yang sudah ada dipertahankan");

// ---------- every place that names the website tools names all of them ----------

check(
  WEBSITE_TOOLS.join(" ") ===
    "website_list_files website_read_file website_write_file website_delete_file website_search_photos website_use_photo website_design_guide website_use_font",
  "daftar alat website ada di satu tempat, delapan alat",
);
const bridge = fs.readFileSync("bridge/mcp-server.mjs", "utf8");
const instructions = bridge.slice(bridge.indexOf("const INSTRUCTIONS"), bridge.indexOf("const server = new McpServer"));
const brainPrompt = bridge.slice(bridge.indexOf('"jadi_otak"'), bridge.indexOf('"kerjakan_task"'));
const skill = fs.readFileSync("plugins/bwa/skills/start/SKILL.md", "utf8").split("\n").find((l) => l.startsWith("allowed-tools:")) ?? "";
// The job text an assistant really receives for a website job, taken from the queue as a worker would.
const pendingJob = chatViaBrain({ agent: "tasks", system: "s", user: "u", website: { projectId: "p_ab12" } }, 30).catch(() => {});
const delivery = await waitForJob("penguji", 1);
const claim = delivery?.markdown ?? "";
failJob("penguji", delivery?.id ?? "", "selesai diuji");
await pendingJob;
const places = {
  "instruksi jembatan MCP": (t) => instructions.includes(t),
  "prompt jadi_otak": (t) => brainPrompt.includes(t),
  "pendaftaran alat di jembatan": (t) => bridge.includes(`"${t}",`),
  "teks pekerjaan website dari brainQueue": (t) => claim.includes(t),
  "allowed-tools di /bwa": (t) => skill.includes(`mcp__bwa__${t}`),
  "instruksi pekerjaan website": (t) => build.system.includes(t),
};
for (const [place, has] of Object.entries(places)) {
  const missing = WEBSITE_TOOLS.filter((t) => !has(t));
  check(missing.length === 0, `${place} menyebut semua alat website${missing.length ? ` (kurang: ${missing.join(", ")})` : ""}`);
}

console.log(failures ? `\n${failures} gagal` : "\nsemua lolos");
process.exit(failures ? 1 : 0);
