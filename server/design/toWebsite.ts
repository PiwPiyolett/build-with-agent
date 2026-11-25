// Jadikan website: the BWADesain design becomes the project's website. BWA writes the pages itself, the same every
// time (shared/design/site.ts), then the user's assistant adds only behaviour (responsive layout, menus, links,
// meaning). Both happen inside one website version, so one Batalkan on the Website screen undoes them together.
import fs from "node:fs";
import path from "node:path";
import { designSite } from "../../shared/design/site.ts";
import type { Project } from "../../shared/types.ts";
import { fromDesignJob } from "../agents/website.ts";
import { getProject } from "../store.ts";
import { HttpError } from "../util.ts";
import { listFiles, sitePath, writeFile } from "../website/files.ts";
import { runWebsiteFromDesign, type JobRun } from "../website/site.ts";
import { iconSvg } from "./icons.ts";
import { designView, flushDesign } from "./store.ts";

export async function runDesignToWebsite(id: string, run: JobRun, source: string): Promise<Project> {
  flushDesign(id);
  const { doc, design } = designView(id);
  const site = designSite(doc, { iconSvg });
  if (!site.pages.length) {
    throw new HttpError(409, "Desain ini belum punya layar untuk dijadikan halaman.", "Buat paling sedikit satu layar di BWADesain, lalu coba lagi.");
  }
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
