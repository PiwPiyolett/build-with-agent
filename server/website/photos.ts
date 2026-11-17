// Photos from Openverse (openverse.org): openly licensed pictures BWA may use without an API key.
// Without a key Openverse allows 20 requests a minute and 200 a day per internet address (its x-ratelimit headers,
// checked 2026-11-15), and a whole school shares one address. So searches are few, results are remembered, and when
// the limit or the internet is gone the AI is told to stop and use CSS instead of pictures.
// The photo itself comes from where it is hosted (Flickr, Wikimedia, …), which does not count against that limit.
import { HttpError } from "../util.ts";
import { imageTypeOf, MAX_ASSET_BYTES } from "./files.ts";

export const OPENVERSE_URL = process.env.BWA_OPENVERSE_URL || "https://api.openverse.org";

/** No name or account of the user: just which program is asking. */
const USER_AGENT = "BWA-website-builder/0.5";

export interface Photo {
  id: string;
  title: string;
  creator: string;
  creatorUrl: string;
  /** e.g. "CC BY-SA 2.0" */
  license: string;
  licenseUrl: string;
  /** the photo's page at its source, for the credit link */
  sourceUrl: string;
  provider: string;
  width: number;
  height: number;
  url: string;
  thumbnail: string;
  tags: string[];
}

type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>;

interface PhotoOptions {
  fetch?: Fetch;
  baseUrl?: string;
}

const LICENSE_NAMES: Record<string, string> = {
  by: "CC BY",
  "by-sa": "CC BY-SA",
  "by-nd": "CC BY-ND",
  cc0: "CC0",
  pdm: "Public Domain Mark",
};

const FALLBACK = "Jangan mencari foto lagi untuk pekerjaan ini: pakai gambar milik pengguna, gradien, atau bentuk CSS sebagai pengganti.";

const text = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The results worth offering: each needs an id and a picture address. */
export function parseSearch(json: unknown): Photo[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const photos: Photo[] = [];
  for (const raw of results) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const id = text(r.id, 80);
    const url = text(r.url, 1000);
    if (!id || !url) continue;
    const license = text(r.license, 20).toLowerCase();
    photos.push({
      id,
      title: text(r.title, 200) || "Tanpa judul",
      creator: text(r.creator, 120) || "tidak diketahui",
      creatorUrl: text(r.creator_url, 500),
      license: `${LICENSE_NAMES[license] ?? license.toUpperCase()} ${text(r.license_version, 10)}`.trim(),
      licenseUrl: text(r.license_url, 500),
      sourceUrl: text(r.foreign_landing_url, 500),
      provider: text(r.provider, 60),
      width: number(r.width),
      height: number(r.height),
      url,
      thumbnail: text(r.thumbnail, 1000),
      tags: Array.isArray(r.tags) ? r.tags.map((t) => text((t as { name?: unknown })?.name, 40)).filter(Boolean).slice(0, 8) : [],
    });
  }
  return photos;
}

/**
 * The licenses the user chose: free for commercial use, credit given where needed. license_type=commercial would also
 * bring CC BY-ND ("no derivatives"), which the user did not pick, so the licenses are named one by one.
 */
const LICENSES = "by,by-sa,cc0,pdm";

/** Photos under the chosen licenses, sensitive ones left out (Openverse's default). */
export async function searchPhotos(query: string, opts: PhotoOptions & { count?: number } = {}): Promise<Photo[]> {
  const doFetch = opts.fetch ?? fetch;
  const url = new URL("/v1/images/", opts.baseUrl ?? OPENVERSE_URL);
  url.searchParams.set("q", query.trim().slice(0, 200));
  url.searchParams.set("license", LICENSES);
  url.searchParams.set("page_size", String(Math.min(20, Math.max(1, opts.count ?? 8))));
  let res: Response;
  try {
    res = await doFetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new HttpError(502, `Openverse tidak bisa dihubungi, mungkin tidak ada internet. ${FALLBACK}`);
  }
  if (res.status === 429) {
    throw new HttpError(429, `Batas pencarian foto Openverse sedang habis (20 per menit, 200 per hari untuk satu jaringan). ${FALLBACK}`);
  }
  if (!res.ok) throw new HttpError(502, `Openverse menjawab ${res.status}. ${FALLBACK}`);
  return parseSearch(await res.json().catch(() => null));
}

/**
 * The photo's bytes and real type. The original comes first; when it is over 5 MB, not a picture, or unreachable,
 * Openverse's smaller thumbnail is used instead.
 */
export async function downloadPhoto(photo: Pick<Photo, "url" | "thumbnail">, opts: PhotoOptions = {}): Promise<{ bytes: Buffer; ext: string }> {
  const doFetch = opts.fetch ?? fetch;
  for (const source of [photo.url, photo.thumbnail].filter(Boolean)) {
    try {
      const res = await doFetch(source, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) continue;
      if (Number(res.headers.get("content-length")) > MAX_ASSET_BYTES) continue;
      const bytes = Buffer.from(await res.arrayBuffer());
      const ext = bytes.length <= MAX_ASSET_BYTES ? imageTypeOf(bytes) : null;
      if (ext) return { bytes, ext };
    } catch {
      /* try the next source */
    }
  }
  throw new HttpError(502, "Foto itu tidak bisa diunduh. Pilih foto lain dari hasil pencarian, atau pakai pengganti CSS.");
}
