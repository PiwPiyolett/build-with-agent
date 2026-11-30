# Build With Agent (BWA)

**English** · [Bahasa Indonesia](README.id.md)

From a one-sentence idea (or a PRD or brief you already have) to screen designs, tasks that a coding agent builds and ticks off, a PRD you can share, or a website you preview and revise by clicking on it. BWA comes in two editions from the same code: one themed for SMK Telkom Purwokerto, and a general edition without the school's branding (see For developers).

**[Download the latest version](https://github.com/PiwPiyolett/build-with-agent/releases/latest)** for Windows, macOS, or Linux. BWA is free and runs on your own computer.

| SMK Telkom Purwokerto edition | General edition |
| --- | --- |
| ![The BWA home page in the SMK Telkom Purwokerto edition: the school building at the top, the title, and the box for writing an idea](docs/home.jpg) | ![The BWA home page in the general edition: a feature map drawn in indigo at the top, the title, and the box for writing an idea](docs/home-umum.jpg) |

**[Take the full tour of BWA](docs/TOUR.md)**: 17 pictures from idea to website, with captions.

| Idea | Feature map |
| --- | --- |
| [![The Idea stage: directions and clickable choices](docs/tur/03-ide.jpg)](docs/TOUR.md#2-idea) | [![The feature map: modules, features and integrations as a diagram](docs/tur/04-peta-fitur.jpg)](docs/TOUR.md#3-feature-map) |
| **Tasks for a coding agent** | **Website** |
| [![The task board with progress and agent activity](docs/tur/07-task.jpg)](docs/TOUR.md#5-tasks-for-a-coding-agent) | [![A library website previewed on the Website screen](docs/tur/10-website.jpg)](docs/TOUR.md#7-website) |

## What it does

BWA runs three AI agents. Their brain is the coding agent you already use, **Claude Code or Codex**, connected over MCP and running on its own subscription or model, so you need no API key.

1. **Agent 1 · Idea Developer**: turns a raw idea into directions and clickable choice groups (users, platform, features, stack, MVP scope), then sums your picks up as a project brief.
2. **Agent 2 · Feature Architect**: maps the brief into a feature map (product → modules → features, integrations, dependencies) that you edit like a network diagram.
3. **Agent 3**: once the feature map is ready, pick a path:
   - **Build it with a coding agent**: Agent 3 splits the features into ordered tasks. Claude Code, Codex, Cursor, and other agents take them over MCP, implement them in your repository, and tick them off in BWA live.
   - **Write a PRD (.md)**: a complete Product Requirements Document for your team, client, lecturer, or investors.
   - **Make a website**: your assistant builds a static website (HTML, CSS, JavaScript) in a folder of its own. You preview it in BWA, revise it by clicking on it, and export it as a zip ready to upload. This path can also start straight from the idea, without a feature map.

Before the tasks or the website you can design the screens first in **BWADesain**, the design canvas inside BWA (see [Design with BWADesain](#design-with-bwadesain)).

Already have a PRD or brief? Drop it into the idea box: Agent 1 checks how complete it is, suggests where to start, and every agent keeps it as a reference (see [Import a PRD or brief](#import-a-prd-or-brief)).

> The app's interface is currently in Indonesian. The agents answer in the language of your idea.

## Install

Download the installer for your system from the [latest release](https://github.com/PiwPiyolett/build-with-agent/releases/latest):

| System | File | First launch |
| --- | --- | --- |
| Windows | `BWA-Setup-<version>.exe` | SmartScreen may warn because the installer is unsigned: **More info → Run anyway** |
| macOS (Apple Silicon / Intel) | `BWA-<version>-mac-arm64.dmg` / `-mac-x64.dmg` | The app is unsigned. If macOS says it is damaged or cannot be opened, run `xattr -cr /Applications/BWA.app` |
| Linux | `BWA-<version>-linux-x86_64.AppImage` | `chmod +x BWA-*.AppImage`, then run it |

Every build is started on Windows, macOS, and Linux in CI to check that the app launches and serves its UI. The macOS and Linux builds have not yet been tried on personal machines, so reports are welcome.

The app keeps running in the tray (the menu bar on macOS) when you close its window, so agents can keep answering and ticking off tasks. Your projects and settings live in the app's data folder (Windows `%APPDATA%\Build With Agent\data`, macOS `~/Library/Application Support/Build With Agent/data`, Linux `~/.config/Build With Agent/data`).

## Connect Claude Code or Codex

### Option A: one click in BWA (recommended)

The first time you open BWA, it shows the **Hubungkan asisten AI** (Connect your AI assistant) guide. You can reopen it from **Bantuan** (Help) or **Pengaturan** (Settings, top right). Follow its four steps: install the Claude or ChatGPT app, sign in, click **Hubungkan** (Connect), then start a new conversation. Steps BWA can check tick themselves off. Before changing anything, BWA shows exactly what it will change:

- **Claude Code**: runs `claude mcp add bwa --scope user …` and installs the `/bwa` command. BWA also finds the `claude` that ships with the Claude desktop app, including the Microsoft Store build, even when it is not on your PATH.
- **Codex**: writes a `[mcp_servers.bwa]` table into `~/.codex/config.toml` and installs the `$bwa` command in `~/.agents/skills/bwa`. The rest of the file is untouched, and the previous version is saved as `config.toml.bak-bwa`.

If you move, reinstall, or update BWA, the card turns yellow ("sambungan perlu diperbarui") and **Perbarui** (Update) fixes it. **Putuskan** (Disconnect) unregisters BWA from that agent. It is not how you stop the assistant: for that, press Esc or close the conversation. The manual commands are in the manual section below the cards.

### Option B: Claude Code plugin

In Claude Code:

```
/plugin marketplace add PiwPiyolett/build-with-agent
/plugin install bwa@build-with-agent
```

The plugin adds `/bwa:start`. With BWA running, it registers the `bwa` MCP server by itself the first time; then open a new session and run it again.

## Use it

```
Claude Code session, opened in your project folder → /bwa
  │ Idea and Feature map: you work in BWA; the session answers each step in the background
  ▼
"Split into tasks" → the tasks are ready
  ▼
Handover: the same session becomes the project's coding agent
  ├─ "Wait for my instructions": it summarises the plan and asks "Start with T01?"
  └─ "Start right away": it takes, builds, and ticks off the tasks one by one
```

1. Open a **new** agent session in **your project's repository folder** (where the code will be written).
2. Claude Code: type `/bwa` (or `/bwa:start` from the plugin). Codex: type `$bwa`.
3. The light in BWA turns green ("Asisten AI siap · Claude"). Work through Idea and Feature map (Peta fitur) in BWA; keep the session open. Close it when you finish, because even waiting uses a little of your plan.
4. Choose what happens after the tasks are split, in **Mau diapakan idenya?** (above "Bagi jadi task") or in Settings:

| Mode | What the session does |
| --- | --- |
| Tunggu perintahku (wait, default) | Summarises the project (phases, task counts, first task), asks "Start with T01?", and waits for you |
| Langsung kerjakan (start right away) | Gives a short summary, then takes, builds, and ticks off the tasks until none are left. You can steer it in chat at any time |

To continue a project later in a fresh session, type `/bwa task` (or `/bwa task p_xxxx`).

<details>
<summary><b>Good to know</b></summary>

- If no agent is standby for about 45 seconds, the run stops with instructions. Jobs live in memory and are dropped when BWA closes.
- The Timeout setting limits how long an agent may take to answer one job after picking it up; time waiting in the queue does not count.
- One session answers one job at a time. A PRD is two jobs, so it is faster with two sessions standby.
- The agent's own model decides quality and speed. To switch models midway (for example Sonnet for ideas, Opus for the feature map and tasks): press Esc, run `/model`, then type `/bwa` or "continue". Jobs sent in the meantime wait in the queue for about two minutes.
- In brain mode the session never touches your files. Code is written only after the handover. The exceptions are a website job, which writes only to that project's website folder, through BWA's `website_*` tools, and a design job, which changes only that project's BWADesain design, through the `design_*` tools. A job that carries your imported references may also read them, read-only, with `get_reference_doc` and `get_reference_image`.

</details>

<details>
<summary><b>How it works</b></summary>

When you run an agent in the UI, BWA queues its prompt. The standby session long-polls `wait_for_brain_job` (about 100 seconds per call when connected through BWA, 40 when connected by hand), answers exactly as the job instructs, and returns it with `submit_brain_result`. BWA turns the answer into ideas, a feature map, or tasks. Every empty answer costs one model turn, so a longer wait uses less of your plan.

</details>

## PRD path

From the feature map, click **Lanjut: pilih jalur** (Next: choose a path), then **Tulis PRD** (Write PRD). Agent 3 writes the strategy and the detailed requirements in parallel, and BWA assembles them with your edited feature map into one document: summary, background, goals and constraints, success metrics, personas, platforms and architecture, data entities, feature scope per module (MoSCoW priorities, FR-xx requirements), integrations, dependencies, user stories with acceptance criteria, user flows, non-functional requirements, release plan, risks, open questions, and a glossary. Mermaid diagrams render as images on GitHub and Notion. Preview, edit (autosaved), copy, or download the `.md`.

## Website path

Choose **Jadikan website** (Make a website) after the feature map, or **Langsung bangun website** (Build the website now) on the Idea stage to skip the feature map. BWA makes a folder for the site in `Documents\BWA\<project name>` (you can change the location in Settings → Lanjutan), and your assistant writes the whole site in one job through BWA's `website_*` MCP tools, which reach nothing outside that folder.

- **Build**: add optional wishes (colours, style, sections). The site is plain HTML, CSS and JavaScript, responsive, in Indonesian unless you ask otherwise, and loads nothing from the internet, so it works offline and from a zip.
- **Design**: before writing code, the assistant looks up design references that BWA keeps (styles, palettes, font pairings, page patterns and UX rules from the ui-ux-pro-max data) and plans colours and type for the subject. A font it picks is downloaded from [Fontsource](https://fontsource.org) into the site's `fonts/` folder with its license (OFL, Apache or UFL only), so the site still works offline; with no internet it uses system fonts instead.
- **Preview**: the site runs inside BWA at its own address (`http://p-<id>.localhost:<port>/`), at phone, tablet or desktop width, and reloads by itself when a file changes.
- **Revise**: in Revisi mode, click a part of the page and describe the change. Send it now, or add it to a list and send the list in one job. Double-click a plain text to edit it in place, without the AI.
- **History**: BWA copies the site before every change (one copy per AI job), keeps the last 20, and lets you undo or restore any of them.
- **Pictures**: drop your own pictures in; otherwise the assistant picks openly licensed photos from [Openverse](https://openverse.org) (CC0, Public Domain Mark, CC BY, CC BY-SA), saves them into the folder, and BWA writes the credits into the footer of each page that shows them. Without an API key Openverse allows 20 searches a minute and 200 a day per internet address.
- **Export**: download a zip with the site at its root and `CARA-MENGUNGGAH.txt`, a guide for Netlify Drop, GitHub Pages and cPanel hosting.

In the Claude app, allow BWA's tools permanently when asked, or a build asks once per file. The `/bwa` command in Claude Code already allows them.

## Design with BWADesain

![BWADesain: pages and layers on the left, the canvas with screens in the middle, properties on the right, and the request box for the AI at the bottom](docs/tur/12-desain.jpg)

BWADesain is a canvas inside BWA for designing the screens of an app or a website. Start with **Mulai dari desain** (Start from a design) on the home page, or pick **Desain dulu** (Design first) before splitting tasks or making a website. Every path still works without a design.

- **Canvas**: screens, frames, rectangles, ellipses, text, pictures and Lucide icons, with auto layout, pages, undo, and a command palette (Ctrl+K). A design of 20,000 objects stays smooth to edit on a laptop that is plugged in.
- **Components and variables**: components with variants, copies that follow them, and colour, number and font variables with modes (such as light and dark) per screen.
- **Prototype and motion**: link screens with arrows, set transitions and motion per layer, then press **Putar** (Play). Nothing moves when the computer asks for less motion.
- **AI**: write a request under the canvas (the selected layers go along as context), and send it now or collect requests in a list. **Buat desain dengan AI** (Design with AI) makes a design system first, then the screens you tick. One **Batalkan** (Undo) takes back one AI job. These jobs use the same assistant as the rest of BWA.
- **Design audit**: checks text contrast, touch targets, text size and line length, and can ask the AI for a review.
- **To tasks**: **Bagi jadi task** (Split into tasks) makes Agent 3 link tasks to their screens. A coding agent reads a screen with the MCP tool `get_design_screen` (layers, variables, reference HTML/CSS, and a picture when BWA runs as the desktop app).
- **To a website**: **Jadikan website** (Make a website) writes one page per screen (one stylesheet, links from the prototype, and motion), the same every time; your assistant then only adds behaviour such as a phone menu and a responsive layout. One undo on the Website screen takes back both. Pictures on a website can be up to 5 MB.
- **Export**: PNG (1× or 2×), SVG with real shapes and text, and a PDF of every screen are available in the desktop app only. The `.bwadesain` file for sharing works everywhere, and opens with **Buka .bwadesain**.

Designs are saved in `Documents\BWA\<project name>\desain` (a design on its own in `Documents\BWA\Desain\<name>\desain`). BWADesain is inspired by how [FigCraft](https://github.com/storytold/figcraft) works: one list of commands for the hand, the palette and the AI. It contains no FigCraft code. BWA does not open Figma files, and has no vector editing, Smart Animate or collaboration yet.

## Import a PRD or brief

Already have a document? Drop it into the idea box on the home page, attach it with the paper clip, or paste it (a paste longer than 1,000 characters becomes an attachment, so nothing is cut off). Then click **Impor dan nilai** (Import and assess).

- **Files**: PDF, Word (.docx), OpenDocument (.odt), RTF, HTML, Markdown and plain text, plus PNG, JPG and WebP pictures as examples of the look you want. Up to 20 MB per file and 20 references per project. Pictures inside a PDF or Word file are not read. A scanned PDF (pictures of pages, no text) is refused with a clear message, because BWA does not read text in images.
- **Assessment**: Agent 1 checks six things (problem, users, features, screens, technology, constraints) and suggests where to start. The suggestion never goes further than its own checklist allows, and you can pick any start:
  - **Mulai dari Ide** (start at Idea): Agent 1 develops the idea as usual, with your documents as reference.
  - **Mulai dari Peta fitur** (start at the feature map): Agent 1 writes the brief from your documents; you check it, then map the features.
  - **Langsung pilih jalur** (choose the path straight away): the brief and the feature map are made from your documents, and the choice of path opens.
- **References for every agent**: Idea, Feature map, Tasks, PRD and Website all receive your documents, in full up to 30,000 characters per job. Longer ones go as a summary, made once by your assistant the first time a job needs it; the full text stays readable with the `get_reference_doc` tool. Only the Website agent receives the pictures (`get_reference_image`), with your description of each for assistants that cannot see images.
- **Dokumen acuan** (references): the paper clip next to the project name opens the project's references on every stage. Add or remove files and describe pictures. When a name is taken, choose to replace the old file or keep both.

## For developers

<details>
<summary><b>Other coding agents</b></summary>

Agents that only build tasks (no brain mode) can connect from the Tasks page via **Hubungkan agent** (Connect agent), which gives ready-to-copy commands for Claude Code, Codex, Cursor, Gemini CLI, Windsurf, Cline, and Claude Desktop (all use the same `mcpServers` format).

MCP tools: `list_projects`, `get_project_context`, `get_prd`, `get_design_screen`, `list_tasks`, `get_next_task`, `get_task`, `claim_task`, `add_task_note`, `complete_task`, `block_task`, `release_task`, `create_task`, the prompt `kerjakan_task`, and for brain mode `wait_for_brain_job`, `submit_brain_result`, `fail_brain_job`, and the prompt `jadi_otak`. Website jobs use the `website_*` tools, and design jobs use `design_inspect`, `design_write_screen`, `design_run_command`, `design_screenshot`, `design_guide` and `design_audit`.

Agents without MCP can use the CLI (`node bridge/cli.mjs help`) or the REST API under `/api/agent/projects/:id/…` (`context`, `prd`, `tasks`, `tasks/next`, `tasks/:taskId/claim`, `note`, `complete`, `block`, `release`).

</details>

<details>
<summary><b>Run from source</b></summary>

Requires Node.js 22.6 or newer.

```bash
npm install
npm run dev        # API on http://127.0.0.1:3900, UI on http://localhost:5173
```

Production mode on one port: `npm run build && npm start`, then open http://127.0.0.1:3900.

Desktop app: `npm run desktop` to try it, or build an installer with `npm run desktop:dist` (Windows), `desktop:dist:mac`, or `desktop:dist:linux`. Pushing a `v*` tag builds all three in [GitHub Actions](.github/workflows/release.yml) and attaches them to a draft release.

General edition: the same app without the school's name, logo and picture, in indigo. Build its Windows installer with `npm run desktop:dist:umum` (`release/BWA-Umum-Setup-<version>.exe`), or try the web UI with `BWA_EDITION=umum npm run dev`. Both editions share one app id and data folder, because they register the same MCP server and only one BWA can run at a time, so installing one replaces the other and keeps the projects.

The web and desktop versions share the code and the port (3900), so run one at a time. Their data is separate (`data/` for the web version).

Tests (each uses a throwaway server, data folder, and Claude Code/Codex config folder, so your own setup is never touched):

```bash
node scripts/brain-smoke-test.mjs     # the MCP brain, end to end
node scripts/connect-smoke-test.mjs   # one-click connect (needs Claude Code installed; BWA_TEST_CODEX=1 also asks the real Codex CLI)
node --import tsx scripts/setup-guide-test.mjs   # the step logic of the connect guide
node --import tsx scripts/ui-logic-test.mjs      # page addresses, progress on Riwayat, where the red glow drifts
node --import tsx scripts/desktop-shell-test.mjs # the app menu and close dialog on each operating system
node --import tsx scripts/website-test.mjs        # the Website path: safe files, versions, preview, photos, credits, export
node --import tsx scripts/website-design-test.mjs # design references, offline fonts, one list of website tools
node --import tsx scripts/import-test.mjs         # importing PRDs and briefs: readers, references API, agent jobs, assessment
node --import tsx scripts/design-test.mjs         # BWADesain: documents and commands, components, prototypes, motion, AI jobs, audit, website, export
node scripts/launch-test.mjs          # start the packaged desktop app from release/ and check it
node scripts/tour-screenshots.mjs     # retakes the tour pictures (docs/tur) with a throwaway server and browser
```

</details>

<details>
<summary><b>Optional: 9router</b></summary>

BWA can also use [9router](https://github.com/decolua/9router), an OpenAI-compatible API proxy, as the brain. It is hidden by default. Enable it with `BWA_ENABLE_9ROUTER=1` in `.env` (web) or `"enable9router": true` in the data folder's `settings.json` (desktop), then restart BWA. Settings then offers the choice of brain, with per-agent models. See `.env.example`.

</details>

<details>
<summary><b>Project structure</b></summary>

```
server/app.ts          HTTP app (Hono): routes, agent bridge; server/index.ts starts it for the web version
server/agents/         prompts and normalisation for Agent 1 (idea), 2 (feature map), 3 (tasks, PRD)
server/llm.ts          the brain's entry point: chat() → server/brainQueue.ts (MCP) or 9router (optional)
server/brainQueue.ts   job queue for the MCP brain (long-poll, timeouts, standby status, handover)
server/connect.ts      one-click connect for Claude Code and Codex
server/website/        the Website path: safe file access, folders, versions, preview server, photos, credits, export, design references, fonts
server/agents/website.ts  instructions for the assistant's website jobs (build, revise)
shared/websiteTools.ts the one list of website_* tools a website job may use
shared/design/         the core of BWADesain: document model, commands, components, variables, motion, audit, HTML, website, SVG
server/design/         BWADesain on the server: folders, versions, AI jobs, agent tools, captures, export, making a website
server/agents/design.ts  instructions for the assistant's design jobs
shared/designTools.ts  the one list of design_* tools a design job may use
src/design/            the BWADesain screen: canvas, panels, AI box, Play mode, export
server/references/     imported references: readers (PDF, Word, ODT, RTF, HTML), storage, the agents' reference section
server/agents/assess.ts  the import assessor (checklist, start point) and the brief written from documents
shared/importFiles.ts  file kinds and limits for importing, shared by the server and the screens
third_party/           work by others that BWA ships: the ui-ux-pro-max design data, the frontend-design license, taste-skill, web-interface-guidelines
bridge/                MCP server (stdio) and CLI for coding agents
plugins/bwa/           Claude Code plugin (/bwa:start); also installed as /bwa by the Connect button, and codex/ as $bwa
.claude-plugin/        plugin marketplace for this repository
electron/main.ts       desktop app: in-process server, window, tray
electron/platform.ts   what differs per operating system: app menu, close dialog
shared/types.ts        shared data model
shared/setupGuide.ts   step logic of the connect guide; its wording is in src/lib/setupGuide.ts
src/                   React UI: home, Riwayat (projects), Bantuan (help), Idea, Peta fitur (feature map), Design, Tasks, PRD, Website
src/website/picker.js  the element picker the preview adds to every page of a website
src/lib/editions.ts    per edition: title, school name, logo, picture, builders
src/lib/brand.ts       the edition being built, and the quotes
editions/              brand files per edition (telkom, umum); only the chosen one goes into the build
scripts/               desktop build, icons, tests
```

</details>

## Security

- The server listens on 127.0.0.1 only and rejects any Host or Origin other than localhost, so websites cannot call it.
- Connecting an agent changes its configuration only after you confirm, and only BWA's own entries.
- The website tools reach only the project's website folder: paths that leave it, Windows device names, and links that point outside it are refused. The preview runs on its own port, at `p-<id>.localhost`, which the API refuses as an origin.
- The design tools change only the project's design. A `.bwadesain` file from someone else is checked first: pictures may come only from its own `gambar/` folder, and font names or ids that could inject CSS are refused.
- Imported references stay in BWA's data folder on this computer and are removed with their project. Only their text, or a summary, goes to your assistant, in the jobs that use it.
- To reach BWA from another device, set `HOST=0.0.0.0` and `BWA_ALLOWED_HOSTS` deliberately.

## License

[MIT](LICENSE) © Ariqo Banyusila Abrar

The MIT license covers the code. The Telkom Schools logo and the picture of the school in `editions/telkom/brand/` belong to their owners and are not covered by it. The general edition's logo and picture in `editions/umum/brand/` were made for BWA and are covered by it.

`third_party/` holds work by others under its own license: the design data of ui-ux-pro-max by Next Level Builder (MIT, `third_party/ui-ux-pro-max/LICENSE`), and the license of the frontend-design skill from [anthropics/skills](https://github.com/anthropics/skills) (Apache License 2.0, `third_party/frontend-design/LICENSE.txt`), whose design rules `server/agents/website.ts` adapts. For BWADesain, `server/agents/design.ts` also adapts rules from [taste-skill](https://github.com/Leonxlnx/taste-skill) by Leonxlnx (MIT, `third_party/taste-skill/LICENSE`) and the [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines) by Vercel (MIT, `third_party/web-interface-guidelines/LICENSE`). Its icons come from [Lucide](https://lucide.dev) (ISC), and PDFs are put together with [pdf-lib](https://pdf-lib.js.org) (MIT). BWA wrote its own motion library; GSAP and React Bits were only an inspiration, and none of their code is used. A font BWA downloads into a website keeps its own license, saved beside it in `fonts/`.
