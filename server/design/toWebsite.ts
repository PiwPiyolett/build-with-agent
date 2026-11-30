// Jadikan website: the BWADesain design becomes the project's website. BWA writes the pages itself, the same every
// time (shared/design/site.ts), then the user's assistant adds only behaviour (responsive layout, menus, links,
// meaning). Both happen inside one website version, so one Batalkan on the Website screen undoes them together.
import fs from "node:fs";
import path from "node:path";
import { designSite, type DesignSite } from "../../shared/design/site.ts";
import type { Project } from "../../shared/types.ts";
import { fromDesignJob } from "../agents/website.ts";
import { getProject } from "../store.ts";
import { HttpError } from "../util.ts";
import { listFiles, MAX_ASSET_BYTES, MAX_TEXT_BYTES, sitePath, writeFile } from "../website/files.ts";
import { runWebsiteFromDesign, type JobRun } from "../website/site.ts";
import { iconSvg } from "./icons.ts";
import { designView, flushDesign } from "./store.ts";

/** Rounded up, so a file just over the limit never reads "5 MB, lebih dari batas 5 MB". */
const megabytesUp = (bytes: number) => `${(Math.ceil((bytes / 1024 / 1024) * 10) / 10).toLocaleString("id-ID")} MB`;

/**
 * What a website can hold is less than what a design can: a picture over the website's limit would be copied and then
 * silently left out. So everything is measured first, and nothing is written when something is too big.
 */
function requireFits(site: DesignSite, designFolder: string) {
  const big = site.pictures.flatMap((src) => {
    const file = path.join(designFolder, src);
    const bytes = fs.existsSync(file) ? fs.statSync(file).size : 0;
    return bytes > MAX_ASSET_BYTES ? [`${path.basename(src)} (${megabytesUp(bytes)})`] : [];
  });
  if (big.length) {
    throw new HttpError(413, `Gambar untuk website paling besar ${megabytesUp(MAX_ASSET_BYTES)}. Yang lebih besar: ${big.join(", ")}.`, "Perkecil gambarnya, ganti di BWADesain, lalu coba lagi.");
  }
  const long = site.files.find((f) => Buffer.byteLength(f.content) > MAX_TEXT_BYTES);
  if (long) {
    throw new HttpError(413, `Hasil ${long.path} berukuran ${megabytesUp(Buffer.byteLength(long.content))}, lebih dari batas ${megabytesUp(MAX_TEXT_BYTES)} per berkas website.`, "Kurangi jumlah layar di desain ini, lalu coba lagi.");
  }
}

export async function runDesignToWebsite(id: string, run: JobRun, source: string): Promise<Project> {
  flushDesign(id);
  const { doc, design } = designView(id);
  const site = designSite(doc, { iconSvg });
  if (!site.pages.length) {
    throw new HttpError(409, "Desain ini belum punya layar untuk dijadikan halaman.", "Buat paling sedikit satu layar di BWADesain, lalu coba lagi.");
  }
  requireFits(site, design.folder);
  const width = Math.max(...site.pages.map((p) => Math.round(doc.nodes[p.screenId].width)));

  return runWebsiteFromDesign(
    id,
    (folder) => {
      run.onStatus(`Menulis ${site.pages.length} halaman dari desain…`);
      for (const file of site.files) writeFile(folder, file.path, file.content);
      // Pictures come from the design's own gambar\ folder (inside the website folder on the Website path).
      for (const src of site.pictures) {
        const from = path.join(design.folder, src);
        if (!fs.existsSync(from)) continue;
        const to = sitePath(folder, src);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
      }
      return fromDesignJob(getProject(id), { pages: site.pages, fonts: site.fonts, width, files: listFiles(folder) });
    },
    run,
    source,
  );
}
