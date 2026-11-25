#!/usr/bin/env node
// BWA MCP server (stdio).
// Lets Claude Code, Codex, Cursor, Gemini CLI and other MCP clients take tasks from BWA,
// implement them, and tick them off. Requires the BWA app to be running.
// The same clients can also act as BWA's AI brain (instead of 9router): see the "brain" tools below.
//
//   claude mcp add bwa -e BWA_PROJECT_ID=p_xxx -- node /path/to/BWA/bridge/mcp-server.mjs
//
// Env: BWA_URL (default http://127.0.0.1:3900), BWA_PROJECT_ID, BWA_AGENT_NAME.
// stdout is the MCP channel: log only to stderr.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { call, resolveProjectId, withWarnings } from "./client.mjs";

const INSTRUCTIONS = `BWA is the planning app for the software project you are working on. It holds the brief, the feature topology and an ordered task backlog.
Workflow: call get_project_context once, then get_next_task (claim=true), implement the task in the current repository until its acceptance criteria are met, verify it, then call complete_task with a summary and the changed files. Repeat until no task is left.
Use block_task when you need a human decision, add_task_note for progress on long tasks, and create_task for necessary work that is not planned. Never mark a task done unless its acceptance criteria are met.
Brain mode (only when the user asks you to be BWA's brain, e.g. via the jadi_otak prompt): loop on wait_for_brain_job, answer each job exactly as its SYSTEM section asks, send it with submit_brain_result, and call wait_for_brain_job again. Brain jobs never involve files or other tools, with three exceptions. A job whose INPUT lists the user's reference documents may read them with get_reference_doc and get_reference_image. A website job (titled "Pembuat Website") writes that project's website through the website_* tools only (website_list_files, website_read_file, website_write_file, website_delete_file, website_search_photos, website_use_photo, website_design_guide, website_use_font), plus those two reference tools, still with no other tools, and its output is a short summary. A design job (titled "Perancang Desain") works in that project's BWADesain design through the design_* tools only (design_inspect, design_write_screen, design_run_command, design_screenshot, design_guide, design_audit), plus those two reference tools, still with no other tools, and its output is a short summary.
When wait_for_brain_job returns a "BWA handover", brain mode is over: stop polling and follow the handover, which makes you the project's coding agent.
Changing models: BWA cannot choose your model; whatever model this session runs answers the jobs. You cannot switch it yourself either. If the user interrupts brain mode to change models (or asks how), tell them to switch with /model (or the app's model picker), then resume calling wait_for_brain_job when they say to continue. Jobs sent meanwhile wait in BWA's queue for about two minutes, so nothing is lost.`;

const server = new McpServer({ name: "bwa", version: "0.1.0" }, { instructions: INSTRUCTIONS });

function agentName() {
  if (process.env.BWA_AGENT_NAME) return process.env.BWA_AGENT_NAME.trim();
  const name = String(server.server.getClientVersion()?.name ?? "").toLowerCase();
  if (name.includes("claude")) return "claude-code";
  if (name.includes("codex")) return "codex";
  if (name.includes("cursor")) return "cursor";
  if (name.includes("gemini")) return "gemini-cli";
  if (name.includes("windsurf") || name.includes("codeium")) return "windsurf";
  if (name.includes("cline")) return "cline";
  if (name.includes("copilot") || name.includes("vscode")) return "copilot";
  return name.slice(0, 40) || "mcp-agent";
}

function tool(name, config, handler) {
  server.registerTool(name, config, async (args, extra) => {
    try {
      const out = await handler(args ?? {}, extra);
      // Most tools answer with text; one that returns MCP content itself (a picture) passes it through.
      return typeof out === "string" ? { content: [{ type: "text", text: out }] } : out;
    } catch (err) {
      return { content: [{ type: "text", text: `Error: ${err?.message ?? err}` }], isError: true };
    }
  });
}

const project = {
  project_id: z
    .string()
    .optional()
    .describe("BWA project id (p_…). Optional when BWA_PROJECT_ID is set or only one project exists."),
};
const task = { task_id: z.string().describe('Task id, e.g. "T03".') };

tool(
  "list_projects",
  {
    title: "List BWA projects",
    description: "List the projects planned in BWA with their stage and task progress.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => (await call("GET", "/projects", undefined, agentName())).markdown,
);

tool(
  "get_project_context",
  {
    title: "Get project context",
    description:
      "Read the project brief (problem, users, tech stack, MVP scope), the feature topology, phases, progress and the working agreement. Call this once before starting work.",
    inputSchema: { ...project },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/context`, undefined, agentName())).markdown;
  },
);

tool(
  "get_prd",
  {
    title: "Read the PRD",
    description:
      "Read the project's Product Requirements Document (user stories, functional and non-functional requirements, release plan) when one exists.",
    inputSchema: { ...project },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/prd`, undefined, agentName())).markdown;
  },
);

tool(
  "get_design_screen",
  {
    title: "Read a design screen",
    description:
      "Read one screen of the project's BWADesain design before building it: its layers with sizes and styles, the design tokens, an exact reference " +
      "HTML/CSS rendering, and a picture when BWA runs as the desktop app. Tasks that build a screen name its screen_id. Without screen_id it lists the screens.",
    inputSchema: {
      ...project,
      screen_id: z.string().optional().describe("The screen's id (from the task or the list) or its exact name. Leave out to list the screens."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, screen_id }) => {
    const id = await resolveProjectId(project_id);
    const query = screen_id ? `?screen=${encodeURIComponent(screen_id)}` : "";
    const res = await call("GET", `/projects/${id}/design/screen${query}`, undefined, agentName(), 60_000);
    return res.image
      ? { content: [{ type: "image", data: res.image, mimeType: res.mimeType }, { type: "text", text: res.markdown }] }
      : res.markdown;
  },
);

tool(
  "list_tasks",
  {
    title: "List tasks",
    description: "List tasks in plan order with their status, assignee and unmet dependencies.",
    inputSchema: {
      ...project,
      status: z
        .enum(["all", "open", "todo", "in_progress", "blocked", "done"])
        .optional()
        .describe('Filter. "open" = everything not done. Default "all".'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, status }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/tasks?status=${status ?? "all"}`, undefined, agentName())).markdown;
  },
);

tool(
  "get_next_task",
  {
    title: "Get next task",
    description:
      "Get the task to work on now: your own unfinished task first, otherwise the first todo task whose dependencies are done. With claim=true (default) the task is marked in progress and assigned to you, so other agents skip it.",
    inputSchema: {
      ...project,
      claim: z.boolean().optional().describe("Claim the task for yourself. Default true."),
    },
  },
  async ({ project_id, claim }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    if (claim === false) return (await call("GET", `/projects/${id}/tasks/next?agent=${encodeURIComponent(agent)}`, undefined, agent)).markdown;
    return withWarnings(await call("POST", `/projects/${id}/tasks/next`, { agent }, agent));
  },
);

tool(
  "get_task",
  {
    title: "Get task details",
    description: "Read one task: description, acceptance criteria, implementation hint, dependencies, notes.",
    inputSchema: { ...project, ...task },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, task_id }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/tasks/${encodeURIComponent(task_id)}`, undefined, agentName())).markdown;
  },
);

tool(
  "claim_task",
  {
    title: "Claim a task",
    description: "Mark a specific task as in progress and assigned to you. Prefer get_next_task unless the user asked for a specific task.",
    inputSchema: {
      ...project,
      ...task,
      force: z.boolean().optional().describe("Take over a task another agent claimed (only if that agent stopped)."),
    },
  },
  async ({ project_id, task_id, force }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return withWarnings(await call("POST", `/projects/${id}/tasks/${encodeURIComponent(task_id)}/claim`, { agent, force: force === true }, agent));
  },
);

tool(
  "add_task_note",
  {
    title: "Add a progress note",
    description: "Post a short progress note or decision on a task. The user sees it live in BWA.",
    inputSchema: { ...project, ...task, note: z.string().describe("The note, 1-3 sentences.") },
  },
  async ({ project_id, task_id, note }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("POST", `/projects/${id}/tasks/${encodeURIComponent(task_id)}/note`, { agent, text: note }, agent)).markdown;
  },
);

tool(
  "complete_task",
  {
    title: "Complete a task",
    description:
      "Tick a task off as done in BWA. Only call this when every acceptance criterion is met and you verified the work. Include what you did and which files changed.",
    inputSchema: {
      ...project,
      ...task,
      summary: z.string().describe("What you implemented and how you verified it, 2-6 sentences."),
      files_changed: z.array(z.string()).optional().describe("Paths of files you created or changed."),
    },
  },
  async ({ project_id, task_id, summary, files_changed }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (
      await call(
        "POST",
        `/projects/${id}/tasks/${encodeURIComponent(task_id)}/complete`,
        { agent, summary, files: files_changed ?? [] },
        agent,
      )
    ).markdown;
  },
);

tool(
  "block_task",
  {
    title: "Mark a task blocked",
    description: "Flag that you cannot finish a task without a human decision or an external dependency. Explain exactly what is needed.",
    inputSchema: { ...project, ...task, reason: z.string().describe("What blocks you and what you need from the user.") },
  },
  async ({ project_id, task_id, reason }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("POST", `/projects/${id}/tasks/${encodeURIComponent(task_id)}/block`, { agent, reason }, agent)).markdown;
  },
);

tool(
  "release_task",
  {
    title: "Release a task",
    description: "Give a claimed task back to the queue without finishing it.",
    inputSchema: { ...project, ...task, note: z.string().optional().describe("Why you release it.") },
  },
  async ({ project_id, task_id, note }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("POST", `/projects/${id}/tasks/${encodeURIComponent(task_id)}/release`, { agent, note: note ?? "" }, agent)).markdown;
  },
);

tool(
  "create_task",
  {
    title: "Create a task",
    description: "Add necessary work you discovered that is not in the plan yet. It is appended to the backlog.",
    inputSchema: {
      ...project,
      title: z.string().describe("Imperative title, max 10 words."),
      description: z.string().describe("What needs to be built and why."),
      acceptance: z.array(z.string()).optional().describe("Testable acceptance criteria."),
      depends_on: z.array(z.string()).optional().describe('Task ids that must be done first, e.g. ["T03"].'),
      priority: z.enum(["high", "medium", "low"]).optional(),
      type: z.string().optional().describe("setup | frontend | backend | database | integration | testing | devops | design | docs"),
    },
  },
  async ({ project_id, title, description, acceptance, depends_on, priority, type }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (
      await call(
        "POST",
        `/projects/${id}/tasks`,
        { agent, title, description, acceptance: acceptance ?? [], dependsOn: depends_on ?? [], priority, type },
        agent,
      )
    ).markdown;
  },
);

// ---------- website: read and write the project's website folder, and nothing outside it ----------

const sitePath = {
  path: z.string().describe('Path inside the website folder, with forward slashes, e.g. "index.html" or "css/style.css".'),
};
const websiteNote =
  "Works only inside this project's website folder; paths that leave it are refused. The user must have created the website in BWA first.";

tool(
  "website_list_files",
  {
    title: "List website files",
    description: `List the files of the project's website (path, kind, size). ${websiteNote}`,
    inputSchema: { ...project },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/website/files`, undefined, agentName())).markdown;
  },
);

tool(
  "website_read_file",
  {
    title: "Read a website file",
    description: `Read one text file of the website (html, css, js, json, svg, txt) exactly as stored. Pictures and fonts return a short description instead. ${websiteNote}`,
    inputSchema: { ...project, ...sitePath },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, path }) => {
    const id = await resolveProjectId(project_id);
    return (await call("GET", `/projects/${id}/website/files?path=${encodeURIComponent(path)}`, undefined, agentName())).markdown;
  },
);

tool(
  "website_write_file",
  {
    title: "Write a website file",
    description:
      "Create or replace one text file of the website (html, css, js, json, svg or txt, at most 1 MB) with the complete new content. " +
      `Folders are created as needed. BWA keeps a copy of the site before changes, so the user can undo. ${websiteNote}`,
    inputSchema: { ...project, ...sitePath, content: z.string().describe("The complete file content.") },
  },
  async ({ project_id, path, content }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("PUT", `/projects/${id}/website/files`, { agent, path, content }, agent)).markdown;
  },
);

tool(
  "website_delete_file",
  {
    title: "Delete a website file",
    description: `Delete one file of the website. Only files BWA manages can be deleted; the user's other files stay. ${websiteNote}`,
    inputSchema: { ...project, ...sitePath },
    annotations: { destructiveHint: true },
  },
  async ({ project_id, path }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("DELETE", `/projects/${id}/website/files`, { agent, path }, agent)).markdown;
  },
);

tool(
  "website_search_photos",
  {
    title: "Search photos for the website",
    description:
      "Search Openverse for photos the website may use (CC0, Public Domain Mark, CC BY, CC BY-SA). Short English keywords work best. " +
      "Returns photo ids with title, creator, license, size and tags. Searches are limited for a whole school, so search sparingly; " +
      `when this says the limit is reached, stop searching and use CSS instead. ${websiteNote}`,
    inputSchema: {
      ...project,
      query: z.string().describe('Keywords, e.g. "coffee shop interior".'),
      count: z.number().int().min(1).max(20).optional().describe("How many results, default 8."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, query, count }) => {
    const id = await resolveProjectId(project_id);
    const params = new URLSearchParams({ q: query, count: String(count ?? 8) });
    return (await call("GET", `/projects/${id}/website/photos?${params}`, undefined, agentName(), 30_000)).markdown;
  },
);

tool(
  "website_use_photo",
  {
    title: "Save a photo into the website",
    description:
      "Download one photo from your last website_search_photos results into the website's gambar/ folder, then link to the path it returns. " +
      `BWA writes the photo credit itself in the footer of every page that shows it: do not write credits yourself. ${websiteNote}`,
    inputSchema: {
      ...project,
      photo_id: z.string().describe("A photo id from website_search_photos."),
      name: z.string().optional().describe('A short file name without extension, e.g. "kopi-susu". Default: from the title.'),
    },
  },
  async ({ project_id, photo_id, name }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    // A photo of up to 5 MB from a school network can take longer than the usual 20 seconds.
    return (await call("POST", `/projects/${id}/website/photos/use`, { agent, photo_id, name: name ?? "" }, agent, 60_000)).markdown;
  },
);

tool(
  "website_design_guide",
  {
    title: "Get design references for the website",
    description:
      "Design references from the ui-ux-pro-max data that BWA keeps: styles, colour palettes, font pairings, page patterns and UX rules. " +
      'Topic "rekomendasi" gives one starting point for a kind of site; "gaya", "warna", "huruf", "halaman" and "ux" list the closest matches for one choice. ' +
      `Use short English keywords, e.g. "coffee cafe". These are references to choose from: the brief and the user's wishes win. ${websiteNote}`,
    inputSchema: {
      ...project,
      topic: z.enum(["rekomendasi", "gaya", "warna", "huruf", "halaman", "ux"]).describe('What to look up. Start with "rekomendasi".'),
      query: z.string().describe('Short English keywords, e.g. "math tutoring school".'),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, topic, query }) => {
    const id = await resolveProjectId(project_id);
    const params = new URLSearchParams({ topic, q: query });
    return (await call("GET", `/projects/${id}/website/design?${params}`, undefined, agentName())).markdown;
  },
);

tool(
  "website_use_font",
  {
    title: "Install a font into the website",
    description:
      "Download a free-licensed Google Font (OFL, Apache or UFL) into the website's fonts/ folder with its license, and write fonts/<id>.css with its @font-face rules, " +
      "so the site keeps working offline. Then link that CSS from every page and use the font-family it names. At most two families per site. " +
      `When it says the font service cannot be reached, use system font stacks instead. ${websiteNote}`,
    inputSchema: {
      ...project,
      family: z.string().describe('The font family as on Google Fonts, e.g. "Playfair Display".'),
      weights: z.array(z.number().int().min(100).max(900)).max(4).optional().describe("The weights you use, e.g. [400, 700]. Default [400, 700]."),
      italic: z.boolean().optional().describe("Also download italic. Default false."),
    },
  },
  async ({ project_id, family, weights, italic }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    // Several small files from a school network can take longer than the usual 20 seconds.
    return (await call("POST", `/projects/${id}/website/fonts`, { agent, family, weights: weights ?? [], italic: italic === true }, agent, 60_000)).markdown;
  },
);

// ---------- design: the project's BWADesain design, through the same commands as its canvas ----------

const designNote =
  "Works only on this project's BWADesain design; the user must have made the design in BWA first. Every change shows on the user's canvas at once.";

tool(
  "design_inspect",
  {
    title: "Read the design",
    description:
      "Without layer_id: the whole design in a few lines (pages, screens with ids and sizes, components with their variants and layer names, variables with their values per mode). " +
      `With layer_id: that layer and everything inside it, one line each (type, size, auto layout, text, colours, copies, variable ties, links). ${designNote}`,
    inputSchema: { ...project, layer_id: z.string().optional().describe('A screen or layer id from the overview, e.g. "n_1a2b3c4d".') },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, layer_id }) => {
    const id = await resolveProjectId(project_id);
    const query = layer_id ? `?layer=${encodeURIComponent(layer_id)}` : "";
    return (await call("GET", `/projects/${id}/design/inspect${query}`, undefined, agentName())).markdown;
  },
);

tool(
  "design_write_screen",
  {
    title: "Write a whole screen",
    description:
      "Create a screen, frame or component from one JSON tree, or rewrite a screen with replace: { type, name, ...properties, children: [...] }. " +
      'Copies of components: type "instance" with component (its name or id), variant, and set (changes to its layers by layer name). ' +
      "Tie properties to variables with bind (by variable name); link with interactions whose target is a screen name. " +
      `A mistake comes back with its place in the tree and changes nothing: fix it and call again. ${designNote}`,
    inputSchema: {
      ...project,
      tree: z.record(z.string(), z.unknown()).describe('The tree, e.g. { "type": "screen", "name": "Masuk", "layout": { … }, "children": [ … ] }.'),
      replace: z.string().optional().describe("The id of a screen to rewrite in place; links to it keep working."),
      page: z.string().optional().describe("The page id for a new screen. Default: the first page."),
    },
  },
  async ({ project_id, tree, replace, page }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("POST", `/projects/${id}/design/write-screen`, { agent, tree, replace, page }, agent, 60_000)).markdown;
  },
);

tool(
  "design_run_command",
  {
    title: "Run design commands",
    description:
      "Run commands from BWADesain's command list, in order, as one step: node.create, node.update { id, props }, node.delete, node.move, node.duplicate, " +
      "node.convert, variant.combine, instance.variant, instance.reset, variable.create, variable.update, variable.delete, mode.create, mode.update. " +
      `A refused command changes nothing and says why. ${designNote}`,
    inputSchema: {
      ...project,
      commands: z
        .array(z.object({ name: z.string(), params: z.record(z.string(), z.unknown()) }))
        .min(1)
        .max(200)
        .describe('E.g. [{ "name": "node.update", "params": { "id": "n_1a2b3c4d", "props": { "radius": 16 } } }].'),
    },
  },
  async ({ project_id, commands }) => {
    const id = await resolveProjectId(project_id);
    const agent = agentName();
    return (await call("POST", `/projects/${id}/design/commands`, { agent, commands }, agent, 60_000)).markdown;
  },
);

tool(
  "design_screenshot",
  {
    title: "Look at a screen",
    description:
      "A picture of one screen as the user's canvas draws it, to check your own work. It works in the BWA desktop app; elsewhere it says so, " +
      `and design_inspect reads the screen instead. ${designNote}`,
    inputSchema: { ...project, screen_id: z.string().describe("The screen's id, from design_inspect.") },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, screen_id }) => {
    const id = await resolveProjectId(project_id);
    const shot = await call("GET", `/projects/${id}/design/screenshot?screen=${encodeURIComponent(screen_id)}`, undefined, agentName(), 60_000);
    return { content: [{ type: "image", data: shot.image, mimeType: shot.mimeType }, { type: "text", text: shot.markdown }] };
  },
);

tool(
  "design_guide",
  {
    title: "Get design references",
    description:
      "Design references from the ui-ux-pro-max data that BWA keeps: styles, colour palettes, font pairings, page patterns and UX rules. " +
      'Topic "rekomendasi" gives one starting point for a kind of product; "gaya", "warna", "huruf", "halaman" and "ux" list the closest matches. ' +
      `Use short English keywords, e.g. "school canteen app". These are references to choose from: the brief and the user's wishes win. ${designNote}`,
    inputSchema: {
      ...project,
      topic: z.enum(["rekomendasi", "gaya", "warna", "huruf", "halaman", "ux"]).describe('What to look up. Start with "rekomendasi".'),
      query: z.string().describe("Short English keywords."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, topic, query }) => {
    const id = await resolveProjectId(project_id);
    const params = new URLSearchParams({ topic, q: query });
    return (await call("GET", `/projects/${id}/design/guide?${params}`, undefined, agentName())).markdown;
  },
);

tool(
  "design_audit",
  {
    title: "Check the design",
    description:
      "BWA's own checks: text contrast against what is behind it, touch targets (44 px on phone screens, 24 px on desktop), text under 12 px, and lines over about 80 characters. " +
      `For one screen (screen_id) or the whole design. ${designNote}`,
    inputSchema: { ...project, screen_id: z.string().optional().describe("One screen's id. Default: the whole design.") },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, screen_id }) => {
    const id = await resolveProjectId(project_id);
    const query = screen_id ? `?screen=${encodeURIComponent(screen_id)}` : "";
    return (await call("GET", `/projects/${id}/design/audit${query}`, undefined, agentName())).markdown;
  },
);

// ---------- reference documents: the PRDs, briefs and pictures the user imported ----------

const reference = { ref_id: z.string().describe('Reference id from the job\'s "Reference documents" list, e.g. "r_1a2b3c4d".') };

tool(
  "get_reference_doc",
  {
    title: "Read a reference document",
    description:
      "Read the text of a document the user imported into a BWA project (a PRD, brief or notes), in parts of 20,000 characters. " +
      "Use it when a job lists the document only as a summary or opening and you need its details. Part 1 says how many parts there are.",
    inputSchema: {
      ...project,
      ...reference,
      part: z.number().int().min(1).optional().describe("Which part to read. Default 1."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, ref_id, part }) => {
    const id = await resolveProjectId(project_id);
    const params = new URLSearchParams({ part: String(part ?? 1) });
    return (await call("GET", `/projects/${id}/references/${encodeURIComponent(ref_id)}/text?${params}`, undefined, agentName())).markdown;
  },
);

tool(
  "get_reference_image",
  {
    title: "Look at a reference picture",
    description:
      "See a picture the user imported into a BWA project as an example of the look they want, with their description of it. " +
      "A picture too large to show comes back as its description only.",
    inputSchema: { ...project, ...reference },
    annotations: { readOnlyHint: true },
  },
  async ({ project_id, ref_id }) => {
    const id = await resolveProjectId(project_id);
    const image = await call("GET", `/projects/${id}/references/${encodeURIComponent(ref_id)}/image`, undefined, agentName());
    const text = { type: "text", text: image.markdown };
    return { content: image.data ? [{ type: "image", data: image.data, mimeType: image.mime }, text] : [text] };
  },
);

// ---------- brain mode: answer the prompts of BWA's Agent 1, 2 and 3 instead of 9router ----------

const job = { job_id: z.string().describe('Brain job id from wait_for_brain_job, e.g. "b1a2b3c".') };

tool(
  "wait_for_brain_job",
  {
    title: "Wait for a BWA brain job",
    description:
      "Brain mode: wait up to wait_seconds for the next prompt BWA wants you to answer (idea development, feature topology, task plan, PRD). " +
      "Returns the job with its SYSTEM instructions and INPUT, or says no job arrived yet. Call it again in a loop. " +
      'When it returns a "BWA handover" instead, planning is finished: stop calling it and follow the handover instructions.',
    inputSchema: {
      wait_seconds: z
        .number()
        .int()
        .min(1)
        .max(110)
        .optional()
        .describe("How long to wait for a job. Leave it out to use the wait BWA set up for this client; keep it under your client's tool timeout."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ wait_seconds }, extra) => {
    // BWA_WAIT_SEC is set when BWA connects the client itself. A client connected by hand may have a 60-second limit.
    const waitSec = wait_seconds ?? (Number(process.env.BWA_WAIT_SEC) || 40);
    const agent = agentName();
    // Passing the signal on means a cancelled call stops waiting at once, so BWA never hands a job to a caller that left.
    return (await call("POST", "/brain/wait", { agent, waitSec }, agent, (waitSec + 15) * 1000, extra.signal)).markdown;
  },
);

tool(
  "submit_brain_result",
  {
    title: "Submit a brain job answer",
    description:
      "Brain mode: send your complete answer for a job. The output must be exactly what the job's SYSTEM section asks for (usually one JSON object, no fences, no commentary).",
    inputSchema: { ...job, output: z.string().describe("Your complete answer.") },
  },
  async ({ job_id, output }) => {
    const agent = agentName();
    return (await call("POST", `/brain/jobs/${encodeURIComponent(job_id)}/result`, { agent, output }, agent)).markdown;
  },
);

tool(
  "fail_brain_job",
  {
    title: "Fail a brain job",
    description: "Brain mode: give up on a job you cannot answer. BWA shows the reason to the user.",
    inputSchema: { ...job, reason: z.string().describe("Why you cannot answer.") },
  },
  async ({ job_id, reason }) => {
    const agent = agentName();
    return (await call("POST", `/brain/jobs/${encodeURIComponent(job_id)}/fail`, { agent, reason }, agent)).markdown;
  },
);

server.registerPrompt(
  "jadi_otak",
  {
    title: "Jadi otak AI BWA",
    description:
      "Standby sebagai otak AI BWA (pengganti 9router): jawab job Agent 1, 2, dan 3, lalu lanjut sebagai agent coding setelah task terbentuk.",
    argsSchema: {},
  },
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text:
            "Jadilah otak AI untuk aplikasi BWA (pengganti 9router). Ulangi terus:\n" +
            "1. Panggil wait_for_brain_job.\n" +
            "2. Kalau belum ada job, langsung panggil wait_for_brain_job lagi. Jangan menulis apa pun di antara panggilan.\n" +
            "3. Kalau ada job, kerjakan persis sesuai bagian SYSTEM dengan data di bagian INPUT. Biasanya jawabannya satu objek JSON tanpa markdown fence dan tanpa komentar.\n" +
            "4. Kirim jawaban lengkap dengan submit_brain_result (job_id dan output), lalu kembali ke langkah 1.\n" +
            "Untuk job otak, jangan membaca atau mengubah file, menjalankan perintah, atau memakai tool lain. " +
            "Pengecualiannya tiga. Job yang INPUT-nya memuat dokumen acuan pengguna boleh membacanya dengan get_reference_doc dan get_reference_image. " +
            "Pekerjaan website (bertanda Pembuat Website) menulis website proyek itu hanya lewat alat website_* BWA (website_list_files, website_read_file, website_write_file, website_delete_file, website_search_photos, website_use_photo, website_design_guide, website_use_font) ditambah kedua alat acuan itu, tetap tanpa tool lain, lalu kirim ringkasan singkat dengan submit_brain_result. " +
            "Pekerjaan desain (bertanda Perancang Desain) mengubah desain BWADesain proyek itu hanya lewat alat design_* BWA (design_inspect, design_write_screen, design_run_command, design_screenshot, design_guide, design_audit) ditambah kedua alat acuan itu, tetap tanpa tool lain, lalu kirim ringkasan singkat dengan submit_brain_result. " +
            "Kalau sebuah job benar-benar tidak bisa dijawab, panggil fail_brain_job dengan alasannya.\n" +
            'Kalau wait_for_brain_job mengirim "BWA handover", mode otak selesai: berhenti memanggil wait_for_brain_job dan ikuti instruksi di pesan itu (kamu menjadi agent coding untuk proyek tersebut). ' +
            "Selain itu, berhenti hanya kalau saya minta.\n" +
            "Ganti model: job dijawab oleh model yang sedang aktif di sesi ini, dan kamu tidak bisa menggantinya sendiri. " +
            "Kalau saya menyela untuk ganti model, ingatkan caranya (/model atau pemilih model di aplikasi). " +
            "Setelah saya bilang lanjut, kembali ke langkah 1. Job yang masuk selama jeda tetap menunggu di antrean BWA sekitar 2 menit.",
        },
      },
    ],
  }),
);

server.registerPrompt(
  "kerjakan_task",
  {
    title: "Kerjakan backlog BWA",
    description: "Ambil task dari BWA satu per satu, kerjakan, lalu centang sampai habis.",
    argsSchema: { project_id: z.string().optional().describe("ID proyek BWA (opsional).") },
  },
  ({ project_id }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text:
            `Kerjakan backlog proyek BWA${project_id ? ` ${project_id}` : ""} di repository ini.\n` +
            "1. Panggil get_project_context sekali untuk membaca brief, peta fitur, dan aturan kerja.\n" +
            "2. Panggil get_next_task (claim=true).\n" +
            "3. Kerjakan task itu sampai semua acceptance criteria terpenuhi, lalu verifikasi (build/test/jalankan).\n" +
            "4. Panggil complete_task dengan ringkasan dan daftar file yang diubah.\n" +
            "5. Ulangi dari langkah 2 sampai tidak ada task tersisa.\n" +
            "Jika butuh keputusan dari saya, panggil block_task dengan alasannya lalu lanjut ke task lain.",
        },
      },
    ],
  }),
);

await server.connect(new StdioServerTransport());
console.error(`[bwa-mcp] siap · BWA_URL=${process.env.BWA_URL || "http://127.0.0.1:3900"}`);
