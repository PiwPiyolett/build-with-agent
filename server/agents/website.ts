// Website builder: the instructions for the user's own assistant (Claude or Codex in brain mode), which writes the
// site itself through BWA's website_* tools. Unlike the other agents it answers with files, not JSON; what comes back
// through submit_brain_result is only a short summary for the user.

import type { Brief, Project, WebsiteElement, WebsiteFile, WebsiteRevision } from "../../shared/types.ts";
import { WEBSITE_TOOLS } from "../../shared/websiteTools.ts";
import { briefToText } from "./idea.ts";
import { topologyOutline } from "./topology.ts";

export interface WebsiteJob {
  system: string;
  user: string;
  /** true when INPUT lists reference documents or pictures, which the job may then read with their tools */
  references?: boolean;
}

export { WEBSITE_TOOLS };

const toolList = `${WEBSITE_TOOLS.slice(0, -1).join(", ")} and ${WEBSITE_TOOLS.at(-1)}`;

/*
 * The design rules below are adapted from the "frontend-design" skill in github.com/anthropics/skills (Apache License
 * 2.0, see third_party/frontend-design/LICENSE.txt). Changed for BWA: shortened; the plan is made inside the job
 * instead of being confirmed with a client; fonts come from website_use_font so the site stays offline; screenshots
 * for self-critique are left out until BWA offers them.
 */
const DESIGN_BUILD = `Design:
- First call website_design_guide with topic "rekomendasi" and 2-4 short English keywords for this kind of site (for example "coffee cafe" or "math tutoring school"). It returns styles, a palette, a page pattern, font pairings and UX rules: references to choose from, not orders. The brief and the user's wishes always win. If it fails, carry on without it.
- Ground the design in the subject: its industry, materials, places and vernacular, with the brief's real content throughout. Open the hero with the most characteristic thing of the subject's world, in the form that suits it best.
- Plan before you write code. Decide a compact token system: 4-6 named hex colours; one or two typefaces with their roles and a clear type scale; a layout concept with its alignment; two or three principles that make this site its own. Then check the plan against the brief: anything that reads like the default you would produce for any similar site, replace with a choice made for this one.
- Typography carries the personality. Use one family or two clearly distinct ones, installed with website_use_font (it saves the files in fonts/ and tells you how to link them); if that fails, use system font stacks. Keep lines under about 80 characters.
- Avoid the common tells of a generated page unless the brief asks for them: a warm cream background with a serif display and a terracotta accent; a near-black page with one acid-green or vermilion accent; identical rounded cards with the same soft grey shadow and gradient washes; a small ALL-CAPS eyebrow label above every heading; one word of a headline in another colour or italic; numbered markers (01, 02) for content that is not a sequence; an arrow on every link or button; a fade-and-slide entrance on every section.
- Restraint: spend your boldness in one place and keep the rest quiet. Motion only where it means something, and none under prefers-reduced-motion. Visible keyboard focus. Watch CSS specificity so section spacing rules do not cancel each other.
- In your summary, name the style direction you chose in a few words.`;

const DESIGN_REVISE = `Design:
- Keep the site's existing design system: its colours, fonts, spacing and components. New parts must look as if they were always there.
- Call website_design_guide or website_use_font only when a request asks for a new style or a new font.`;

/** Jadikan website: the look is the user's BWADesain design, already written by BWA; the AI adds what it lacks. */
const DESIGN_KEEP = `Design (the user's own, from BWADesain):
- Keep its layout, colours, type, spacing, pictures and wording exactly. Do not redesign it and do not call website_design_guide.
- Keep the class names, the data-gerak, data-lanjut and data-jeda attributes, css/desain.css and js/gerak.js (BWA's motion player). Put your own CSS after the design's rules or in a new CSS file.
What to add:
- Phones and tablets: the pages are as wide as the design. Add media queries so every page reflows on narrow screens without scrolling sideways: fixed widths become fluid, rows may stack.
- Links: buttons and menu items that clearly lead to another page link to it (the design's own clicks already are links), and a menu button on phones when a header has several links.
- Meaning and access: header, nav, main and footer where they clearly fit, alt text, labels for form fields, visible keyboard focus. None of it may change how the pages look.`;

/** The rules every website job shares: the tools, what a BWA website is, the design rules, and how to finish. */
function rules(projectId: string, task: string, design: string): string {
  return `BWA agent: website
You are BWA's website builder. ${task}
Tools, and nothing else:
- ${toolList}, always with project_id "${projectId}".
- They reach only this project's website folder. Do not use your own file tools, run commands, or call any other tool for this job.
Pictures:
- Use the user's own pictures first (the ones listed as added by the user, kind image), wherever they fit.
- For other real photos, search Openverse with website_search_photos (short English keywords work best), save the one you pick with website_use_photo, and link to the saved file in gambar/. Never link to pictures on the internet.
- Search sparingly: Openverse allows only a few searches a minute and a day for a whole school. If a search says the limit is reached or Openverse cannot be reached, stop searching and use the user's pictures, CSS gradients or shapes instead.
- BWA writes the photo credits itself, in each page's <footer> between <!-- bwa:kredit-foto --> and <!-- /bwa:kredit-foto -->. Give every page a <footer>, leave that block as it is, and do not write photo credits yourself.
The website:
- Plain HTML, CSS and JavaScript that open straight in a browser: no build step, nothing to install, no package manager.
- The start page is index.html. Link files with relative paths (css/style.css, not /css/style.css), so the site works from any folder and from a zip.
- Never load anything from the internet: no CDN, no remote fonts, images, scripts or icons. Fonts come from website_use_font, which saves them in the site, or from system font stacks. Write icons as inline SVG, and use CSS shapes or gradients where a picture is missing. The site must look the same offline.
- Responsive: comfortable on a 390 px phone, a tablet and a wide desktop. Mobile-first CSS, flexible layouts, readable type, tap targets of at least 44 px.
- All visible text in Indonesian, unless the brief or the user's wishes ask for another language. Specific copy that fits the project, never lorem ipsum.
- Accessible: semantic HTML, a lang attribute, alt text, enough colour contrast.
- Keep every file under 1 MB; split large CSS or JavaScript into several files.
${design}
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
  /** the "Reference documents" section (with the pictures), "" when the project has none */
  references?: string;
}

/**
 * Bangun website: the whole site in one job, from the brief and, on the full path, the feature topology.
 * On the quick path (Ide straight to Website) there is no topology and the brief alone decides the sections.
 */
export function buildJob(project: Project, { wishes, files, rebuild, references = "" }: BuildOptions): WebsiteJob {
  const user = [
    ...projectText(project),
    ...(project.topology
      ? [`Feature topology (turn it into the site's sections or pages; "must" features first):\n${topologyOutline(project.topology)}`]
      : []),
    `User's wishes for the website:\n${wishes.trim() || "None. Choose a style that fits the project."}`,
    references,
    `Files in the website folder now:\n${filesText(files)}`,
    picturesText(files),
    rebuild
      ? "This is a rebuild: write the whole website again from scratch with website_write_file, and delete the files you no longer use with website_delete_file. Keep images and fonts the user added (kind image or font) and use them where they fit."
      : "Build the complete website now.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system: rules(project.id, "You build the user's whole website in one job, writing every file yourself.", DESIGN_BUILD),
    user,
    references: references !== "",
  };
}

export interface FromDesignOptions {
  /** the pages BWA wrote, the start page first */
  pages: { file: string; title: string }[];
  fonts: { family: string; weights: number[] }[];
  /** the widest screen, px */
  width: number;
  files: WebsiteFile[];
  references?: string;
}

/** Jadikan website: BWA has written the pages from the design; the AI makes them a working website. */
export function fromDesignJob(project: Project, { pages, fonts, width, files, references = "" }: FromDesignOptions): WebsiteJob {
  const user = [
    ...projectText(project),
    `BWA has just written these pages from the user's BWADesain design, exactly as they look there:\n${pages.map((p) => `- ${p.file}: screen "${p.title}"`).join("\n")}\nShared styles: css/desain.css (the design's variables are in :root). Motion: js/gerak.js plays the data-gerak attributes.`,
    `The design is ${width} px wide.`,
    fonts.length
      ? `Fonts the design uses: ${fonts.map((f) => `${f.family} ${f.weights.join("/")}`).join(", ")}. Install each with website_use_font (same family and weights) and link it, so the pages look the same without the internet.`
      : "",
    references,
    `Files in the website folder now:\n${filesText(files)}`,
    "Read the pages and css/desain.css first, then make the changes.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system: rules(project.id, "BWA has just written this website from the user's BWADesain design. Keep how it looks and add what a working website needs.", DESIGN_KEEP),
    user,
    references: references !== "",
  };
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
export function reviseJob(project: Project, revisions: WebsiteRevision[], files: WebsiteFile[], references = ""): WebsiteJob {
  const requests = revisions
    .map((r, i) => [`${i + 1}. ${r.request.trim()}`, r.element ? elementText(r.element) : "   No element picked: it is about the whole site."].join("\n"))
    .join("\n\n");
  const user = [
    ...projectText(project),
    `Files in the website folder now:\n${filesText(files)}`,
    picturesText(files),
    `${revisions.length === 1 ? "The user's request" : `The user's ${revisions.length} requests, all in this one job`}:\n\n${requests}`,
    references,
    "Read the files you need first, then make the changes.",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system: rules(
      project.id,
      "You revise the user's existing website. Change only what the requests ask for and keep everything else as it is, including the style. Read a file before you rewrite it.",
      DESIGN_REVISE,
    ),
    user,
    references: references !== "",
  };
}
