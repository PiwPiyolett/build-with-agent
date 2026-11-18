// Design references for the website builder: the data of the ui-ux-pro-max skill (MIT, Next Level Builder; see
// third_party/ui-ux-pro-max), searched here by BWA so the AI never has to run that skill's Python scripts, which brain
// mode does not allow. The AI asks through the website_design_guide tool with short English keywords, as the data is
// English.
import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR } from "../store.ts";

type Row = Record<string, string>;

export interface DesignData {
  products: Row[];
  styles: Row[];
  colors: Row[];
  typography: Row[];
  landing: Row[];
  ux: Row[];
}

/** RFC 4180 CSV: commas, doubled quotes and line breaks inside quoted fields. The first line names the columns. */
export function parseCsv(text: string): Row[] {
  const records: string[][] = [];
  let field = "";
  let record: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || record.length) {
    record.push(field);
    records.push(record);
  }
  const [head, ...body] = records.filter((r) => r.some((cell) => cell.trim() !== ""));
  if (!head) return [];
  return body.map((cells) => Object.fromEntries(head.map((name, i) => [name.trim(), (cells[i] ?? "").trim()])));
}

/**
 * The data lives in third_party/ui-ux-pro-max/data. The desktop build copies it next to its server bundle
 * (dist-electron/third_party/…), so both places are tried, as with the preview's picker script.
 */
function dataDir(): string {
  const candidates = [
    path.join(import.meta.dirname, "third_party", "ui-ux-pro-max", "data"),
    path.join(ROOT_DIR, "third_party", "ui-ux-pro-max", "data"),
  ];
  return candidates.find((dir) => fs.existsSync(path.join(dir, "products.csv"))) ?? candidates[1];
}

let cached: DesignData | null = null;

export function loadDesignData(): DesignData {
  if (cached) return cached;
  const read = (name: string) => parseCsv(fs.readFileSync(path.join(dataDir(), `${name}.csv`), "utf8"));
  cached = {
    products: read("products"),
    styles: read("styles"),
    colors: read("colors"),
    typography: read("typography"),
    landing: read("landing"),
    ux: read("ux-guidelines"),
  };
  return cached;
}

// ---------- searching ----------

const STOP = new Set(["and", "the", "for", "with", "of", "to", "in", "on", "an", "or", "a", "app", "website", "site", "page"]);

/** Lower-case words, a plural "s" dropped, so "cafes" finds "cafe". */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w));
}

/** Rows ranked by how many query words appear in their columns, each column weighted. Rows matching nothing are left out. */
function search(rows: Row[], query: string, fields: Record<string, number>, limit: number): Row[] {
  const wanted = [...new Set(words(query))];
  if (!wanted.length) return [];
  return rows
    .map((row) => {
      let score = 0;
      for (const [field, weight] of Object.entries(fields)) {
        const have = new Set(words(row[field] ?? ""));
        for (const w of wanted) if (have.has(w)) score += weight;
      }
      return { row, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.row);
}

const PRODUCT_FIELDS = { "Product Type": 4, Keywords: 3, "Key Considerations": 1 };
const STYLE_FIELDS = { "Style Category": 4, Keywords: 2, "Best For": 2, "AI Prompt Keywords": 1 };
const COLOR_FIELDS = { "Product Type": 4, Notes: 1 };
const FONT_FIELDS = { "Mood/Style Keywords": 3, "Font Pairing Name": 2, "Best For": 2, Category: 1 };
const LANDING_FIELDS = { "Pattern Name": 4, Keywords: 2, "Conversion Optimization": 1 };
const UX_FIELDS = { Issue: 3, Category: 2, Description: 1, Do: 1 };

/** Names inside a cell such as "Vibrant & Block-based + Soft UI Evolution" or "Claymorphism , Motion-Driven". */
const names = (cell: string | undefined) => (cell ?? "").split(/\s[+,]\s|,\s*/).map((s) => s.trim()).filter(Boolean);

const SEVERITY: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };

/**
 * Kinds of rule every BWA site can use. BWA sites are static (no login, no accounts, no AI chat), so the general
 * rules leave out the rest; a rule from any kind still comes up when the query asks for it.
 */
const GENERAL = new Set(["Navigation", "Animation", "Layout", "Interaction", "Accessibility", "Performance", "Responsive", "Typography", "Content", "Feedback"]);

/** The rules for the web, the most severe first; the ones about the query come before the rest. */
function uxRules(data: DesignData, query: string, limit: number): Row[] {
  const web = data.ux.filter((r) => r.Platform === "Web" || r.Platform === "All");
  const bySeverity = (a: Row, b: Row) => (SEVERITY[a.Severity] ?? 9) - (SEVERITY[b.Severity] ?? 9);
  const about = search(web, query, UX_FIELDS, limit);
  const rest = web.filter((r) => !about.includes(r) && GENERAL.has(r.Category) && (SEVERITY[r.Severity] ?? 9) <= 1).sort(bySeverity);
  return [...about, ...rest].slice(0, limit);
}

export interface Recommendation {
  product: Row | null;
  palette: Row | null;
  styles: Row[];
  landing: Row | null;
  fonts: Row[];
  ux: Row[];
}

/** One starting point for a kind of website: its product type, styles, palette, page pattern, fonts and UX rules. */
export function recommend(data: DesignData, query: string): Recommendation {
  const product = search(data.products, query, PRODUCT_FIELDS, 1)[0] ?? null;
  const type = product?.["Product Type"] ?? "";
  const palette = (type && data.colors.find((c) => c["Product Type"] === type)) || search(data.colors, query, COLOR_FIELDS, 1)[0] || null;
  const styleNames = [...names(product?.["Primary Style Recommendation"]), ...names(product?.["Secondary Styles"])];
  const styles = styleNames
    .map((n) => data.styles.find((s) => s["Style Category"] === n))
    .filter((s): s is Row => !!s)
    .slice(0, 3);
  const landingNames = names(product?.["Landing Page Pattern"]);
  const landing =
    landingNames.map((n) => data.landing.find((l) => l["Pattern Name"] === n)).find(Boolean) ??
    search(data.landing, query, LANDING_FIELDS, 1)[0] ??
    null;
  const fontQuery = [query, type, ...styleNames].join(" ");
  const fonts = search(data.typography, fontQuery, FONT_FIELDS, 2);
  return {
    product,
    palette,
    styles,
    landing,
    fonts: fonts.length === 2 ? fonts : [...fonts, ...data.typography].slice(0, 2),
    ux: uxRules(data, query, 6),
  };
}

// ---------- what the AI reads ----------

const cut = (s: string | undefined, max = 220) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

const FONT_HINT =
  "Pasang huruf yang dipilih dengan website_use_font (berkasnya disimpan di fonts/, jadi website tetap jalan tanpa internet). " +
  "Kalau gagal, pakai tumpukan huruf sistem. Jangan memuat Google Fonts atau CDN.";

const styleBlock = (s: Row) =>
  [
    `- **${s["Style Category"]}**: ${cut(s.Keywords, 160)}`,
    `  Cocok untuk: ${cut(s["Best For"], 160)}. Hindari untuk: ${cut(s["Do Not Use For"], 120)}.`,
    `  Efek: ${cut(s["Effects & Animation"], 160)}. CSS: ${cut(s["CSS/Technical Keywords"], 160)}.`,
  ].join("\n");

const paletteBlock = (c: Row) =>
  `- **${c["Product Type"]}**: primary ${c.Primary} (teks di atasnya ${c["On Primary"]}), secondary ${c.Secondary}, accent ${c.Accent}, ` +
  `latar ${c.Background}, teks ${c.Foreground}, muted ${c.Muted}, garis ${c.Border}. ${cut(c.Notes, 140)}`;

const fontBlock = (f: Row) =>
  `- **${f["Font Pairing Name"]}**: judul ${f["Heading Font"]}, isi ${f["Body Font"]} (${f.Category}). Suasana: ${cut(f["Mood/Style Keywords"], 120)}. Cocok untuk: ${cut(f["Best For"], 120)}.`;

const landingBlock = (l: Row) =>
  `- **${l["Pattern Name"]}**: urutan ${cut(l["Section Order"], 200)}. Tombol utama: ${cut(l["Primary CTA Placement"], 100)}. Warna: ${cut(l["Color Strategy"], 140)}.`;

const uxBlock = (u: Row) => `- ${u.Issue} (${u.Severity}): lakukan ${cut(u.Do, 140)}; jangan ${cut(u["Don't"], 120)}.`;

const TOPICS = "rekomendasi, gaya, warna, huruf, halaman, ux";

/**
 * Markdown for the AI. "rekomendasi" gives one starting point for the whole site; the other topics list the closest
 * matches for one kind of choice. These are references to choose from, not rules: the brief and the user's wishes win.
 */
export function designGuide(data: DesignData, topic: string, query: string): string {
  const q = query.trim();
  const none = (what: string) => `Tidak ada ${what} yang cocok dengan "${q}". Coba kata kunci bahasa Inggris lain yang pendek.`;
  switch (topic) {
    case "rekomendasi": {
      const r = recommend(data, q);
      const lines = [`Referensi desain untuk "${q}" (dari data ui-ux-pro-max, sebagai titik awal, bukan aturan):`, ""];
      if (r.product) {
        lines.push(
          `Jenis produk: **${r.product["Product Type"]}**. Fokus warna: ${cut(r.product["Color Palette Focus"], 120)}. Pertimbangan: ${cut(r.product["Key Considerations"], 200)}`,
          "",
        );
      } else lines.push("Jenis produk yang cocok tidak ditemukan; di bawah ini hanya aturan umum dan pilihan terdekat.", "");
      if (r.styles.length) lines.push("Gaya:", ...r.styles.map(styleBlock), "");
      if (r.palette) lines.push("Palet:", paletteBlock(r.palette), "");
      if (r.landing) lines.push("Pola halaman:", landingBlock(r.landing), "");
      if (r.fonts.length) lines.push("Huruf:", ...r.fonts.map(fontBlock), FONT_HINT, "");
      lines.push("Aturan UX:", ...r.ux.map(uxBlock));
      return lines.join("\n");
    }
    case "gaya": {
      const found = search(data.styles, q, STYLE_FIELDS, 3);
      return found.length ? [`Gaya visual untuk "${q}":`, ...found.map(styleBlock)].join("\n") : none("gaya");
    }
    case "warna": {
      const found = search(data.colors, q, COLOR_FIELDS, 3);
      return found.length ? [`Palet warna untuk "${q}":`, ...found.map(paletteBlock)].join("\n") : none("palet");
    }
    case "huruf": {
      const found = search(data.typography, q, FONT_FIELDS, 4);
      return found.length ? [`Pasangan huruf untuk "${q}":`, ...found.map(fontBlock), FONT_HINT].join("\n") : none("pasangan huruf");
    }
    case "halaman": {
      const found = search(data.landing, q, LANDING_FIELDS, 3);
      return found.length ? [`Pola halaman untuk "${q}":`, ...found.map(landingBlock)].join("\n") : none("pola halaman");
    }
    case "ux":
      return [`Aturan UX untuk "${q}":`, ...uxRules(data, q, 8).map(uxBlock)].join("\n");
    default:
      return `Topik "${topic}" tidak dikenal. Pilih salah satu: ${TOPICS}.`;
  }
}
