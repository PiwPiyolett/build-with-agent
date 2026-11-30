// Fonts for the website builder. The AI may pick a font (the design references suggest pairings); BWA downloads its
// .woff2 files from Fontsource (a mirror of Google Fonts with each font's license) into the site's fonts/ folder and
// writes an @font-face file beside them, so the finished site still opens with no internet at all.
// Only free font licenses are taken, and each font's own license text is saved with it, as the OFL asks.
import { HttpError } from "../util.ts";
import { MAX_ASSET_BYTES } from "./files.ts";

export const FONTSOURCE_URL = process.env.BWA_FONTSOURCE_URL || "https://api.fontsource.org";
/** The google/fonts repository holds each family's license text, with its copyright line. */
export const FONT_LICENSE_URL = process.env.BWA_FONT_LICENSE_URL || "https://raw.githubusercontent.com/google/fonts/main";

/** No name or account of the user: just which program is asking. */
const USER_AGENT = "BWA-website-builder/0.5";
const FALLBACK = "Pakai tumpukan huruf sistem sebagai gantinya untuk pekerjaan ini.";
const MAX_WEIGHTS = 4;
/** Indonesian and other Latin-script text needs only these. */
const SUBSETS = ["latin", "latin-ext"];

type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

interface FontOptions {
  fetch?: Fetch;
  baseUrl?: string;
  licenseUrl?: string;
}

export interface FontInfo {
  id: string;
  family: string;
  category: string;
  license: string;
  weights: number[];
  styles: string[];
  subsets: string[];
  unicodeRange: Record<string, string>;
  /** weight -> style -> subset -> woff2 address */
  files: Record<string, Record<string, Record<string, string>>>;
}

export interface FontFile {
  subset: string;
  weight: number;
  style: "normal" | "italic";
  url: string;
  name: string;
}

/** "Playfair Display" -> "playfair-display", the id Fontsource uses. */
export function fontId(family: string): string {
  return family
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const LICENSES: Record<string, string> = { "OFL-1.1": "ofl", "Apache-2.0": "apache", "UFL-1.0": "ufl" };

/** Licenses that allow putting the font in a website, for any use, without paying. */
export function allowedLicense(license: string): boolean {
  return license in LICENSES;
}

export function parseFontsource(json: unknown): FontInfo | null {
  if (!json || typeof json !== "object") return null;
  const r = json as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.family !== "string" || !r.variants || typeof r.variants !== "object") return null;
  const files: FontInfo["files"] = {};
  for (const [weight, styles] of Object.entries(r.variants as Record<string, unknown>)) {
    if (!styles || typeof styles !== "object") continue;
    for (const [style, subsets] of Object.entries(styles as Record<string, unknown>)) {
      if (!subsets || typeof subsets !== "object") continue;
      for (const [subset, entry] of Object.entries(subsets as Record<string, unknown>)) {
        const url = (entry as { url?: { woff2?: unknown } })?.url?.woff2;
        if (typeof url === "string") ((files[weight] ??= {})[style] ??= {})[subset] = url;
      }
    }
  }
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    id: r.id,
    family: r.family,
    category: typeof r.category === "string" ? r.category : "",
    license: typeof r.license === "string" ? r.license : "",
    weights: list(r.weights).filter((w): w is number => typeof w === "number"),
    styles: list(r.styles).filter((s): s is string => typeof s === "string"),
    subsets: list(r.subsets).filter((s): s is string => typeof s === "string"),
    unicodeRange: r.unicodeRange && typeof r.unicodeRange === "object" ? (r.unicodeRange as Record<string, string>) : {},
    files,
  };
}

/**
 * The files to download: each wanted weight (or the nearest one the font has), at most four, in Latin and Latin
 * Extended only, upright, plus italic when asked for.
 */
export function chooseFiles(info: FontInfo, weights: number[], italic: boolean): FontFile[] {
  const available = info.weights.length ? info.weights : Object.keys(info.files).map(Number);
  const nearest = (w: number) => available.reduce((best, a) => (Math.abs(a - w) < Math.abs(best - w) ? a : best), available[0]);
  const chosen = [...new Set((weights.length ? weights : [400, 700]).map(nearest))].slice(0, MAX_WEIGHTS);
  const subsets = SUBSETS.filter((s) => info.subsets.includes(s));
  const styles: FontFile["style"][] = italic ? ["normal", "italic"] : ["normal"];
  const out: FontFile[] = [];
  for (const weight of chosen) {
    for (const style of styles) {
      for (const subset of subsets.length ? subsets : info.subsets.slice(0, 1)) {
        const url = info.files[String(weight)]?.[style]?.[subset];
        if (url) out.push({ subset, weight, style, url, name: `${info.id}-${subset}-${weight}-${style}.woff2` });
      }
    }
  }
  return out;
}

/** One @font-face per file, pointing at the file beside the CSS, so it works from any folder and from a zip. */
export function fontFaceCss(info: FontInfo, files: FontFile[]): string {
  const head = `/* ${info.family}, lisensi ${info.license}, dari Fontsource (Google Fonts). Dipasang oleh BWA; lisensinya ada di ${info.id}-LISENSI.txt. */`;
  const faces = files.map((f) =>
    [
      "@font-face {",
      `  font-family: "${info.family}";`,
      `  font-style: ${f.style};`,
      `  font-weight: ${f.weight};`,
      "  font-display: swap;",
      `  src: url("${f.name}") format("woff2");`,
      ...(info.unicodeRange[f.subset] ? [`  unicode-range: ${info.unicodeRange[f.subset]};`] : []),
      "}",
    ].join("\n"),
  );
  return `${[head, ...faces].join("\n\n")}\n`;
}

/** The family's own license text from google/fonts, or, when it cannot be fetched, a note naming it with a link. */
async function licenseText(info: FontInfo, doFetch: Fetch, base: string): Promise<string> {
  const folder = LICENSES[info.license];
  const fileName = info.license === "OFL-1.1" ? "OFL.txt" : info.license === "UFL-1.0" ? "UFL.txt" : "LICENSE.txt";
  try {
    const res = await doFetch(`${base}/${folder}/${info.id.replace(/-/g, "")}/${fileName}`, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) {
      const text = (await res.text()).trim();
      if (text) return `${text}\n`;
    }
  } catch {
    /* the note below instead */
  }
  const official: Record<string, string> = {
    "OFL-1.1": "SIL Open Font License 1.1: https://openfontlicense.org/open-font-license-official-text/",
    "Apache-2.0": "Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0",
    "UFL-1.0": "Ubuntu Font Licence 1.0: https://ubuntu.com/legal/font-licence",
  };
  return [
    `Huruf ${info.family} dipakai di website ini dengan lisensi ${official[info.license] ?? info.license}`,
    `Sumber huruf: https://fonts.google.com/specimen/${encodeURIComponent(info.family).replace(/%20/g, "+")}`,
    "",
  ].join("\n");
}

const isWoff2 = (bytes: Buffer) => bytes.subarray(0, 4).toString("latin1") === "wOF2";

export interface PreparedFont {
  info: FontInfo;
  files: { name: string; bytes: Buffer }[];
  cssName: string;
  css: string;
  licenseName: string;
  license: string;
}

/** Everything to write into fonts/: the .woff2 files, their @font-face file and the license. Nothing is written here. */
export async function prepareFont(family: string, weights: number[], italic: boolean, opts: FontOptions = {}): Promise<PreparedFont> {
  const doFetch = opts.fetch ?? fetch;
  const id = fontId(family);
  if (!id) throw new HttpError(400, "Tulis nama hurufnya, misalnya Playfair Display.");
  let res: Response;
  try {
    res = await doFetch(`${opts.baseUrl ?? FONTSOURCE_URL}/v1/fonts/${id}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new HttpError(502, `Layanan huruf tidak bisa dihubungi, mungkin tidak ada internet. ${FALLBACK}`);
  }
  if (res.status === 404) {
    throw new HttpError(404, `Huruf "${family}" tidak ada di Google Fonts. Pilih huruf lain dari referensi desain, atau ${FALLBACK.toLowerCase()}`);
  }
  if (!res.ok) throw new HttpError(502, `Layanan huruf menjawab ${res.status}. ${FALLBACK}`);
  const info = parseFontsource(await res.json().catch(() => null));
  if (!info) throw new HttpError(502, `Data huruf "${family}" tidak bisa dibaca. ${FALLBACK}`);
  if (!allowedLicense(info.license)) {
    throw new HttpError(422, `Huruf "${info.family}" berlisensi ${info.license || "tidak jelas"}, bukan lisensi bebas. Pilih huruf lain.`);
  }
  const chosen = chooseFiles(info, weights, italic);
  if (!chosen.length) throw new HttpError(404, `Huruf "${info.family}" tidak punya berkas untuk huruf Latin. Pilih huruf lain.`);

  const files: PreparedFont["files"] = [];
  for (const file of chosen) {
    let bytes: Buffer;
    try {
      const got = await doFetch(file.url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (!got.ok) throw new Error(String(got.status));
      bytes = Buffer.from(await got.arrayBuffer());
    } catch {
      throw new HttpError(502, `Berkas huruf "${info.family}" tidak bisa diunduh. ${FALLBACK}`);
    }
    if (!isWoff2(bytes) || bytes.length > MAX_ASSET_BYTES) {
      throw new HttpError(502, `Berkas huruf "${info.family}" yang datang bukan huruf yang benar. ${FALLBACK}`);
    }
    files.push({ name: file.name, bytes });
  }
  return {
    info,
    files,
    cssName: `${info.id}.css`,
    css: fontFaceCss(info, chosen),
    licenseName: `${info.id}-LISENSI.txt`,
    license: await licenseText(info, doFetch, opts.licenseUrl ?? FONT_LICENSE_URL),
  };
}
