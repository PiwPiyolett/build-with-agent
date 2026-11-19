// BWADesain's AI: the instructions for the user's own assistant (Claude or Codex in brain mode), which designs through
// BWA's design_* tools. Like the website builder it answers with work, not JSON: what comes back through
// submit_brain_result is a short summary (or, for the screen list, a small JSON list).

import type { Brief, Project } from "../../shared/types.ts";
import { DESIGN_TOOLS } from "../../shared/designTools.ts";
import { briefToText } from "./idea.ts";
import { topologyOutline } from "./topology.ts";

export interface DesignJob {
  system: string;
  user: string;
  /** true when INPUT lists reference documents or pictures, which the job may then read with their tools */
  references?: boolean;
}

export { DESIGN_TOOLS };

const toolList = `${DESIGN_TOOLS.slice(0, -1).join(", ")} and ${DESIGN_TOOLS.at(-1)}`;

/** The fonts the canvas offers; other fonts may be missing on the user's computer. */
const FONTS = "Inter, Plus Jakarta Sans, Poppins, Montserrat, Nunito, Roboto, Open Sans, Lato, Playfair Display, Merriweather";

/** How big a screen is, by the kind of design. */
function screenSize(project: Project): string {
  const kind = (project as Project & { design?: { kind?: string } | null }).design?.kind;
  if (kind === "website") {
    return "Screens are website pages: 1440 px wide (desktop), as tall as their content (for example 1440 × 2400). Make a 390 px wide phone version of a page only when asked.";
  }
  return "Screens are phone app screens: 390 × 844 px, unless the user asks for another size.";
}

/** How BWADesain works, in the AI's terms: what it can make and how. */
const HOW = `How a BWADesain design works:
- A design has pages; a page holds screens (type "screen"), loose frames, components and variant sets. Inside them: frame, rect, ellipse, text, image, icon, and copies of components (type "instance").
- Auto layout (property layout: { mode: "row"|"column", gap, padding: [top, right, bottom, left], align: "start"|"center"|"end"|"stretch", justify: "start"|"center"|"end"|"space-between", wrap }) places children like CSS flexbox; sizing: { horizontal, vertical } is "fixed", "hug" (fit the content) or "fill" (take the parent's room, inside auto layout). Prefer auto layout over x and y.
- Text: text: { content, fontFamily, fontSize, fontWeight (100-900), lineHeight (e.g. 1.4), letterSpacing, align, color }. Fonts: ${FONTS}.
- Colours are hex (#rrggbb or #rrggbbaa): fills: [{ color, opacity }], strokes: [{ color, width }], shadows: [{ x, y, blur, spread, color }], radius (a number or four corners).
- Icons: type "icon" with icon: { name } from Lucide (lowercase with dashes, e.g. "shopping-cart", "house", "user"); its colour is fills[0].
- Components: make a frame, then turn it into a component with design_run_command { name: "node.convert", params: { id, to: "component" } }, or write it directly with type "component". Group alternatives with { name: "variant.combine", params: { ids: [...], name } } and give each its values with node.update { variant: { Jenis: "Utama" } }. Place copies with type "instance" and component "<name>"; pick a variant with variant: {...}; change a copy's layers by name with set: { "Label": { text: { content: "Masuk" } } }. Changing a component changes all its copies.
- Variables: { name: "variable.create", params: { name: "Warna/Utama", kind: "color"|"number"|"font", value } } (a font value is { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing }). Tie properties to them with bind: { "fills.0": "Warna/Utama", "text.color": "...", "text.font": "Huruf/Isi", "radius": "Sudut/Sedang", "layout.gap": "...", "layout.padding": "..." }. A dark mode is { name: "mode.create", params: { name: "Gelap" } } plus variable.update values for it; a screen shows it with mode.
- Prototype: interactions: [{ trigger: "click", action: "navigate", target: "<screen name>", transition: "slide-left", duration: 300 }] (or action "back"); a splash screen may use trigger "after-delay" with delay.
- Motion (use little): motion: { enter: { preset: "fade-up", duration: 400, delay: 0 } }; presets enter fade, fade-up, fade-down, slide-left, slide-right, scale-in, blur-in; hover lift, grow, glow, dim; scroll reveal-up, reveal-fade, reveal-scale; text letters, words, typewriter; loop gradient (2-3 fills as a moving gradient).
Tools:
- design_inspect: read the design (no layer_id: the overview; with layer_id: that layer and everything in it, one line each).
- design_write_screen: write a whole screen, frame or component in one call as a JSON tree: { type, name, ...properties, children: [...] }. A new one goes next to the others; with replace: "<screen id>" it rewrites that screen in place (links to it keep working). Mistakes come back with their place in the tree: fix and call again.
- design_run_command: one command (or { name: "batch", params: { commands: [...] } } for several) for small changes: node.update { id, props }, node.delete, node.move, node.duplicate, node.convert, variant.combine, instance.variant, instance.reset, variable.create, variable.update, mode.create.
- design_screenshot: a picture of a screen, to check how it looks. If it says screenshots are not available here, rely on design_inspect.
- design_guide: design references from the ui-ux-pro-max data (styles, palettes, font pairings, UX rules); topic "rekomendasi" with 2-4 English keywords first.
- design_audit: BWA's own checks (contrast, touch targets, text size, line length) for a screen or the whole design.`;

/*
 * The design rules below are adapted, shortened and in BWA's own words, from four sources:
 * - "frontend-design" in github.com/anthropics/skills (Apache License 2.0, third_party/frontend-design);
 * - "design-taste-frontend" in github.com/Leonxlnx/taste-skill (MIT, third_party/taste-skill);
 * - Web Interface Guidelines, github.com/vercel-labs/web-interface-guidelines (MIT, third_party/web-interface-guidelines);
 * - ui-ux-pro-max (MIT, third_party/ui-ux-pro-max), reached through the design_guide tool.
 * Changed for BWA: for screens in a design tool rather than code, offline, in Indonesian, and without the sources'
 * own scripts.
 */
const RULES = `Design rules:
- Ground the design in the subject: who uses it, where, and what they come to do. The kind of product decides the look: a place (a canteen, a shop) leads with its real things and plain colour; software leads with its own interface. Decide a small token system first (4-6 colours, one or two typefaces with a clear type scale, one spacing scale, one radius scale) and keep to it.
- One system: one button style per role, one card style, one radius scale, the same edges left and right. Nested corners: a child's radius is never larger than its parent's.
- Each screen has one main action, clearly the strongest element; headings name things, buttons say a verb and an object ("Simpan pesanan", not "Lanjut").
- Real content from the brief, in Indonesian: never lorem ipsum, never invented reviews, testimonials, customers or figures. Design the states that matter: empty, loading ("Memuat…"), error with a way out.
- Accessible: text contrast at least 4.5:1 (3:1 for text of 24 px, or 19 px bold, and larger); touch targets at least 44 × 44 px on phone screens (24 px on desktop); body text at least 14 px and nothing under 12 px; inputs at least 16 px on phones; icon-only buttons get a name; never colour alone for a state; lines under about 80 characters.
- Avoid the tells of a generated design: identical cards with the same soft shadow everywhere, a gradient wash on everything, an ALL-CAPS label above every heading, one word of a headline in another colour, decoration that means nothing. Spend boldness in one place; layered, subtle shadows; keep the rest quiet.
- Motion only where it helps: one moment per screen at most, hover lift on cards and buttons is fine, nothing that moves forever except a deliberate gradient.`;

/** The rules every design job shares: the tools, how BWADesain works, the design rules, and how to finish. */
function rules(project: Project, task: string, extra = ""): string {
  return `BWA agent: design
You are BWADesain's designer, working in the user's design for this project. ${task}
Tools, and nothing else:
- ${toolList}, always with project_id "${project.id}".
- They reach only this project's design. Do not use your own file tools, run commands, or call any other tool for this job.
${screenSize(project)}
${HOW}
${RULES}${extra ? `\n${extra}` : ""}
When you are done:
- Call submit_brain_result with this job's job_id and, as output, a summary for the user in Indonesian: 1-3 short sentences on what you made or changed. Plain text, no markdown.
- If you cannot do the job, call fail_brain_job with the reason instead.`;
}

/** What the project is about: the brief when there is one, otherwise the idea or the user's first sentence. */
function projectText(project: Project): string[] {
  const parts = [`Project: ${project.brief?.name || project.idea?.title || project.name} (project_id ${project.id})`, `Original idea: "${project.prompt}"`];
  if (project.brief) parts.push(`Project brief:\n${briefToText(project.brief as Brief)}`);
  else if (project.idea) parts.push(`Idea: ${project.idea.title}. ${project.idea.summary}`);
  if (project.topology) parts.push(`Feature topology ("must" features first):\n${topologyOutline(project.topology)}`);
  return parts;
}

const join = (parts: (string | false | undefined)[]) => parts.filter(Boolean).join("\n\n");

/** Step 1 of making a design with AI: the design system (variables and base components), for the user to approve. */
export function designSystemJob(project: Project, opts: { summary: string; wishes: string; references: string }): DesignJob {
  const task = `Make this project's design system, for the user to approve before any screen is made.
Steps:
1. design_guide topic "rekomendasi" with English keywords for this kind of product; then decide the tokens.
2. Variables with variable.create: colours named "Warna/…" (Latar, Permukaan, Teks, Teks redup, Utama, Teks di utama, Garis, plus Sukses and Bahaya when useful), numbers "Jarak/…" (Kecil, Sedang, Besar) and "Sudut/…", fonts "Huruf/Judul", "Huruf/Subjudul", "Huruf/Isi", "Huruf/Keterangan". Only when the user asks for a dark mode: mode.create "Gelap" and give every colour its dark value.
3. A page named "Sistem desain" (design_run_command { name: "node.create", params: { type: "page", props: { name: "Sistem desain" } } }); put everything below on it, side by side.
4. Base components with design_write_screen (type "component"), tied to the variables: a button in variants (Jenis: Utama, Sekunder, Garis) combined with variant.combine as "Tombol", a text field "Kolom isian", a card "Kartu", ${(project as Project & { design?: { kind?: string } | null }).design?.kind === "website" ? 'a site header "Header" and footer "Footer"' : 'a bottom navigation "Navigasi bawah"'}, and a badge "Lencana". Use auto layout so they grow with their text.
5. Check it with design_screenshot (or design_inspect) and design_audit, and fix what is off.
Do not make any screen yet.`;
  const user = join([...projectText(project), `User's wishes for the design:\n${opts.wishes.trim() || "None. Choose what fits the project."}`, opts.references, `The design now:\n${opts.summary}`]);
  return { system: rules(project, task), user, references: opts.references !== "" };
}

/** Step 2a: the screens to make, proposed from the project, as a list the user ticks. Answered as JSON, no tools. */
export function screenListJob(project: Project, opts: { summary: string; references: string }): DesignJob {
  const system = `BWA agent: design
You are BWADesain's designer. Propose the screens this project needs, for the user to tick before they are made.
- 4 to 12 screens, in the order a user meets them; names in Indonesian, short (e.g. "Beranda", "Detail pesanan"); each with one sentence on its purpose.
- Base them on the project's features (the topology when there is one), not on a generic app.
- Do not change the design and do not call any design tool for this job.
Answer with JSON only, nothing else: [{"name": "Beranda", "purpose": "…"}, …]
Send it with submit_brain_result for this job's job_id; if you cannot, call fail_brain_job with the reason.`;
  const user = join([...projectText(project), opts.references, `The design now (its design system and any screens):\n${opts.summary}`]);
  return { system, user, references: opts.references !== "" };
}

export interface ScreenPlan {
  name: string;
  purpose: string;
}

/** The AI's screen list, read leniently: a code fence or words around it are fine; names are unique. */
export function normalizeScreenList(text: string): ScreenPlan[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  let raw: unknown = null;
  if (start >= 0 && end > start) {
    try {
      raw = JSON.parse(text.slice(start, end + 1));
    } catch {
      raw = null;
    }
  }
  const seen = new Set<string>();
  const list: ScreenPlan[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const name = typeof item?.name === "string" ? item.name.trim().slice(0, 60) : "";
    const purpose = typeof item?.purpose === "string" ? item.purpose.trim().slice(0, 200) : "";
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    list.push({ name, purpose });
    if (list.length === 20) break;
  }
  if (!list.length) throw new Error("Usulan layar dari AI tidak terbaca. Coba usulkan lagi.");
  return list;
}

/** Step 2b: make the screens the user ticked, with the approved design system. */
export function designScreensJob(project: Project, opts: { summary: string; screens: ScreenPlan[]; references: string }): DesignJob {
  const task = `Make the screens the user ticked, one design_write_screen call per screen, on the first page, with the approved design system.
- Build them from the components (copies, type "instance") and tie colours, type, spacing and corners to the variables (bind). Change a component only when a screen truly needs it, and say so in your summary.
- Link the screens where it is obvious (a tab bar, a back button, the main action) with interactions, and make the first screen the start with node.update on the page { flowStart: "<screen id>" }.
- After each screen, check it with design_screenshot (or design_inspect) and design_audit, and fix what is off.`;
  const list = opts.screens.map((s, i) => `${i + 1}. ${s.name}: ${s.purpose}`).join("\n");
  const user = join([...projectText(project), `Screens to make:\n${list}`, opts.references, `The design now:\n${opts.summary}`]);
  return { system: rules(project, task), user, references: opts.references !== "" };
}

/** One layer the user had selected when writing a request. */
export interface SelectedLayer {
  id: string;
  name: string;
  type: string;
  screen: string;
}
export interface DesignRequest {
  request: string;
  selection: SelectedLayer[];
}

/** Revisi: one request ("Kirim sekarang") or the whole list ("Kirim semua"), each with the layers selected then. */
export function designReviseJob(project: Project, opts: { summary: string; requests: DesignRequest[]; references: string }): DesignJob {
  const task =
    "You revise the user's design. Change only what the requests ask for and keep everything else as it is, including the design system. Read the layers you need with design_inspect first.";
  const requests = opts.requests
    .map((r, i) =>
      [
        `${i + 1}. ${r.request.trim()}`,
        r.selection.length
          ? `   The user had selected: ${r.selection.map((s) => `"${s.name}" (${s.type}, id ${s.id}, on screen "${s.screen}")`).join("; ")}`
          : "   Nothing selected: it is about the design as a whole.",
      ].join("\n"),
    )
    .join("\n\n");
  const user = join([
    ...projectText(project),
    `${opts.requests.length === 1 ? "The user's request" : `The user's ${opts.requests.length} requests, all in this one job`}:\n\n${requests}`,
    opts.references,
    `The design now:\n${opts.summary}`,
  ]);
  return { system: rules(project, task), user, references: opts.references !== "" };
}

export interface AuditNote {
  rule: string;
  nodeId: string;
  message: string;
}

/** Tinjau dengan AI: a review of the design against the rules, after BWA's own checks. It changes nothing. */
export function designReviewJob(project: Project, opts: { summary: string; findings: AuditNote[] }): DesignJob {
  const task = `Review the design against the design rules below, after BWA's own checks (listed in INPUT). Look at the screens with design_inspect and design_screenshot. Do not change the design: this job only reports.
Your summary (up to about 10 short lines, Indonesian, plain text) lists the most important problems first, each with the screen and layer and a concrete fix the user can ask for. Include the checks' findings only when you add something to them.`;
  const findings = opts.findings.length ? opts.findings.map((f) => `- [${f.rule}] ${f.message} (layer ${f.nodeId})`).join("\n") : "None.";
  const user = join([...projectText(project), `BWA's own checks found:\n${findings}`, `The design now:\n${opts.summary}`]);
  return { system: rules(project, task).replace("1-3 short sentences on what you made or changed", "the review described above"), user };
}
