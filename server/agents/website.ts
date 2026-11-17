// Website builder: the instructions for the user's own assistant (Claude or Codex in brain mode), which writes the
// site itself through BWA's website_* tools. Unlike the other agents it answers with files, not JSON; what comes back
// through submit_brain_result is only a short summary for the user.

import type { Brief, Project, WebsiteElement, WebsiteFile, WebsiteRevision } from "../../shared/types.ts";
import { briefToText } from "./idea.ts";
import { topologyOutline } from "./topology.ts";

export interface WebsiteJob {
  system: string;
  user: string;
}

/** The rules every website job shares: the tools, what a BWA website is, and how to finish. */
function rules(projectId: string, task: string): string {
  return `BWA agent: website
You are BWA's website builder. ${task}
Tools, and nothing else:
- website_list_files, website_read_file, website_write_file, website_delete_file, website_search_photos and website_use_photo, always with project_id "${projectId}".
- They reach only this project's website folder. Do not use your own file tools, run commands, or call any other tool for this job.
Pictures:
- Use the user's own pictures first (the ones listed as added by the user, kind image), wherever they fit.
- For other real photos, search Openverse with website_search_photos (short English keywords work best), save the one you pick with website_use_photo, and link to the saved file in gambar/. Never link to pictures on the internet.
- Search sparingly: Openverse allows only a few searches a minute and a day for a whole school. If a search says the limit is reached or Openverse cannot be reached, stop searching and use the user's pictures, CSS gradients or shapes instead.
- BWA writes the photo credits itself, in each page's <footer> between <!-- bwa:kredit-foto --> and <!-- /bwa:kredit-foto -->. Give every page a <footer>, leave that block as it is, and do not write photo credits yourself.
The website:
- Plain HTML, CSS and JavaScript that open straight in a browser: no build step, nothing to install, no package manager.
- The start page is index.html. Link files with relative paths (css/style.css, not /css/style.css), so the site works from any folder and from a zip.
- Never load anything from the internet: no CDN, no Google Fonts or other web fonts, no remote images, scripts or icons. Use system font stacks, write icons as inline SVG, and use CSS shapes or gradients where a picture is missing. The site must look the same offline.
- Responsive: comfortable on a 390 px phone, a tablet and a wide desktop. Mobile-first CSS, flexible layouts, readable type, tap targets of at least 44 px.
- All visible text in Indonesian, unless the brief or the user's wishes ask for another language. Specific copy that fits the project, never lorem ipsum.
- Accessible: semantic HTML, a lang attribute, alt text, enough colour contrast.
- Keep every file under 1 MB; split large CSS or JavaScript into several files.
When you are done:
- Call submit_brain_result with this job's job_id and, as output, a summary for the user in Indonesian: 1-3 short sentences on what you made or changed. Plain text, no markdown.
- If you cannot do the job, call fail_brain_job with the reason instead.`;
}

const sizeText = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

function filesText(files: WebsiteFile[]): string {
  if (!files.length) return "(none: the folder is empty)";
  return files.map((f) => `- ${f.path} · ${f.kind} · ${sizeText(f.size)}`).join("\n");
}

/** The pictures already in the folder, on their own list so the AI uses them before searching for photos. */
function picturesText(files: WebsiteFile[]): string {
  const pictures = files.filter((f) => f.kind === "image");
  return pictures.length
    ? `Pictures the user added (use these first):\n${pictures.map((f) => `- ${f.path}`).join("\n")}`
    : "Pictures the user added: none.";
}

/** What the project is about: the brief when there is one, otherwise the idea or the user's first sentence. */
function projectText(project: Project): string[] {
  const parts = [`Project: ${project.brief?.name || project.idea?.title || project.name} (project_id ${project.id})`, `Original idea: "${project.prompt}"`];
  if (project.brief) parts.push(`Project brief:\n${briefToText(project.brief as Brief)}`);
  else if (project.idea) parts.push(`Idea: ${project.idea.title}. ${project.idea.summary}`);
  return parts;
}

export interface BuildOptions {
  /** the user's optional wishes, e.g. "warna biru, gaya ceria, ada bagian galeri" */
  wishes: string;
  files: WebsiteFile[];
  /** true when a website is already there and the user asked to write it again from scratch */
  rebuild: boolean;
}

/**
 * Bangun website: the whole site in one job, from the brief and, on the full path, the feature topology.
 * On the quick path (Ide straight to Website) there is no topology and the brief alone decides the sections.
 */
export function buildJob(project: Project, { wishes, files, rebuild }: BuildOptions): WebsiteJob {
  const user = [
    ...projectText(project),
    ...(project.topology
      ? [`Feature topology (turn it into the site's sections or pages; "must" features first):\n${topologyOutline(project.topology)}`]
      : []),
    `User's wishes for the website:\n${wishes.trim() || "None. Choose a style that fits the project."}`,
    `Files in the website folder now:\n${filesText(files)}`,
    picturesText(files),
    rebuild
      ? "This is a rebuild: write the whole website again from scratch with website_write_file, and delete the files you no longer use with website_delete_file. Keep images and fonts the user added (kind image or font) and use them where they fit."
      : "Build the complete website now.",
  ].join("\n\n");
  return { system: rules(project.id, "You build the user's whole website in one job, writing every file yourself."), user };
}

/** Where the element sits, so the AI can find it in the files without guessing. */
function elementText(el: WebsiteElement): string {
  const origin =
    el.index === null
      ? `It was made by the page's JavaScript while ${el.file} ran, so it is not written in ${el.file}: find the script that creates it.`
      : `It is written in ${el.file} (element number ${el.index} in document order).`;
  return [
    `   The user picked this element in the preview: <${el.tag}> at ${el.selector}`,
    `   ${origin}`,
    `   Its HTML: ${el.html}`,
    ...(el.text ? [`   Its text: ${el.text}`] : []),
  ].join("\n");
}

/**
 * Revisi: one request ("Kirim sekarang") or the whole list ("Kirim semua") in one job. Each request may carry the
 * element the user clicked in the preview.
 */
export function reviseJob(project: Project, revisions: WebsiteRevision[], files: WebsiteFile[]): WebsiteJob {
  const requests = revisions
    .map((r, i) => [`${i + 1}. ${r.request.trim()}`, r.element ? elementText(r.element) : "   No element picked: it is about the whole site."].join("\n"))
    .join("\n\n");
  const user = [
    ...projectText(project),
    `Files in the website folder now:\n${filesText(files)}`,
    picturesText(files),
    `${revisions.length === 1 ? "The user's request" : `The user's ${revisions.length} requests, all in this one job`}:\n\n${requests}`,
    "Read the files you need first, then make the changes.",
  ].join("\n\n");
  return {
    system: rules(
      project.id,
      "You revise the user's existing website. Change only what the requests ask for and keep everything else as it is, including the style. Read a file before you rewrite it.",
    ),
    user,
  };
}
