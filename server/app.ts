// The BWA HTTP app. Started by server/index.ts (web/dev) or by the desktop shell (electron/main.ts).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { serve } from "@hono/node-server";
import { stream, streamSSE } from "hono/streaming";
import type { AgentEvent, HandoverMode, Project, RouterStatus, Selections, Task } from "../shared/types.ts";
import * as ideaAgent from "./agents/idea.ts";
import * as topologyAgent from "./agents/topology.ts";
import * as assessAgent from "./agents/assess.ts";
import * as tasksAgent from "./agents/tasks.ts";
import { prdFileName, writePrd } from "./agents/prd.ts";
import {
  agentsMd,
  contextMarkdown,
  handoverMarkdown,
  progressLine,
  taskListMarkdown,
  taskMarkdown,
  type BridgeInfo,
} from "./context.ts";
import { claudeStatus, codexStatus, connectClaude, connectCodex, disconnectClaude, disconnectCodex } from "./connect.ts";
import { CONNECT_HINT, failJob, MAX_WAIT_SEC, pendingCount, queueHandover, standbyWorkers, submitJob, waitForJob } from "./brainQueue.ts";
import { chat, diagnoseRouter, LlmError, listModels, normalizeBaseUrl } from "./llm.ts";
import { brainLabel, getSettings, publicSettings, updateSettings, type SettingsPatch } from "./settings.ts";
import {
  bus,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  mutateProject,
  pushActivity,
  ROOT_DIR,
  summarize,
  type ProjectEvent,
} from "./store.ts";
import * as ops from "./taskOps.ts";
import { HttpError, isRecord, pick, str, strList } from "./util.ts";
import { startPreview } from "./website/preview.ts";
import * as website from "./website/site.ts";
import * as references from "./references/store.ts";
import * as designAgent from "./design/agent.ts";
import { setCapture, type CaptureFn } from "./design/capture.ts";
import * as designAi from "./design/ai.ts";
import * as design from "./design/store.ts";
import * as toWebsite from "./design/toWebsite.ts";
import * as designExport from "./design/export.ts";

const PORT = Number(process.env.PORT || 3900);
const HOST = process.env.HOST || "127.0.0.1";
/** true when running inside the desktop app */
const DESKTOP = process.env.BWA_DESKTOP === "1";
const toPosix = (p: string) => p.split(path.sep).join("/");
const BRIDGE_DIR = process.env.BWA_BRIDGE_DIR || path.join(ROOT_DIR, "bridge");
const BRIDGE: BridgeInfo = {
  apiUrl: `http://${HOST === "0.0.0.0" ? "127.0.0.1" : HOST}:${PORT}`,
  mcpServerPath: toPosix(path.join(BRIDGE_DIR, "mcp-server.mjs")),
  cliPath: toPosix(path.join(BRIDGE_DIR, "cli.mjs")),
  // The desktop app runs the bridge with its own executable in Node mode, so no separate Node install is needed.
  command: toPosix(process.env.BWA_BRIDGE_COMMAND || "node"),
  commandEnv: DESKTOP ? { ELECTRON_RUN_AS_NODE: "1" } : {},
};

const app = new Hono();

// ---------- guard: local-only API (blocks DNS rebinding and cross-site requests) ----------

const allowedHosts = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
  ...(process.env.BWA_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
]);

function hostnameOf(value: string): string {
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

app.use("/api/*", async (c, next) => {
  if (process.env.BWA_ALLOW_ANY_HOST !== "1") {
    const host = hostnameOf(c.req.header("host") ?? "");
    if (!allowedHosts.has(host)) return c.json({ error: `Host "${host}" tidak diizinkan.` }, 403);
    const origin = c.req.header("origin");
    if (origin && !allowedHosts.has(hostnameOf(origin))) return c.json({ error: "Origin tidak diizinkan." }, 403);
  }
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && !(c.req.header("content-type") ?? "").includes("application/json")) {
    return c.json({ error: "Content-Type harus application/json." }, 415);
  }
  await next();
});

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ ...err.data, error: err.message, hint: err.hint }, err.status);
  if (err instanceof LlmError) return c.json({ error: err.message, hint: err.hint, code: err.code }, 502);
  console.error(err);
  return c.json({ error: (err as Error).message || "Terjadi kesalahan di server." }, 500);
});

const sourceOf = (c: Context) => c.req.header("x-bwa-client") || "api";

const HANDOVER_LABEL: Record<HandoverMode, string> = {
  wait: "lapor lalu tunggu perintah di percakapan",
  auto: "langsung mengerjakan task",
};

async function readBody(c: Context): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return isRecord(body) ? body : {};
  } catch {
    return {};
  }
}

// ---------- streaming agent runs (NDJSON: status / progress / done / error) ----------

interface RunContext {
  signal: AbortSignal;
  onStatus: (message: string) => void;
  onProgress: (p: { chars: number; reasoningChars: number }) => void;
}

function agentStream(c: Context, agent: "idea" | "topology" | "tasks" | "website" | "design", work: (run: RunContext) => Promise<unknown>) {
  c.header("Content-Type", "application/x-ndjson; charset=utf-8");
  c.header("Cache-Control", "no-cache, no-transform");
  c.header("X-Accel-Buffering", "no");
  return stream(c, async (s) => {
    const controller = new AbortController();
    s.onAbort(() => controller.abort());
    const emit = (event: AgentEvent) => (s.aborted ? Promise.resolve() : s.write(`${JSON.stringify(event)}\n`));
    let lastProgress = 0;
    const run: RunContext = {
      signal: controller.signal,
      onStatus: (message) => void emit({ type: "status", message }),
      onProgress: (p) => {
        const now = Date.now();
        if (now - lastProgress < 200) return;
        lastProgress = now;
        void emit({ type: "progress", ...p });
      },
    };
    try {
      await emit({
        type: "status",
        message:
          getSettings().provider === "mcp"
            ? "Mengirim permintaan ke asisten AI…"
            : `Menghubungi 9router · model ${brainLabel(agent === "website" || agent === "design" ? "tasks" : agent) || "(belum dipilih)"}`,
      });
      const result = await work(run);
      await emit({ type: "done", result });
    } catch (err) {
      const e = err as LlmError;
      if (!controller.signal.aborted) console.warn(`[agent:${agent}] ${e.message}`);
      if (e?.code === "unreachable" || e?.code === "timeout") {
        const d = await diagnoseRouter(err);
        await emit({ type: "error", message: d.state === "stalled" ? d.message : e.message, hint: d.hint ?? e.hint });
      } else {
        await emit({ type: "error", message: e.message || "Agent gagal.", hint: e.hint });
      }
    }
  });
}

// ---------- health, settings, 9router ----------

app.get("/api/health", (c) => c.json({ ok: true, name: "bwa", desktop: DESKTOP, platform: process.platform, arch: process.arch }));

/** Desktop only: opens a console window running the 9router CLI. */
app.post("/api/system/start-9router", (c) => {
  if (!DESKTOP) throw new HttpError(403, "Hanya tersedia di aplikasi desktop.");
  const child =
    process.platform === "win32"
      ? spawn("cmd.exe", ["/c", "start", '"9router"', "cmd.exe", "/k", "9router"], {
          detached: true,
          stdio: "ignore",
          windowsVerbatimArguments: true,
        })
      : spawn("9router", [], { detached: true, stdio: "ignore" });
  child.on("error", (err) => console.warn(`[9router] gagal dijalankan: ${err.message}`));
  child.unref();
  return c.json({ ok: true });
});

app.get("/api/settings", (c) => c.json(publicSettings()));

app.put("/api/settings", async (c) => {
  updateSettings((await readBody(c)) as SettingsPatch);
  return c.json(publicSettings());
});

/** Checks the 9router endpoint with draft values (not saved yet) and lists its models. */
app.post("/api/settings/test", async (c) => {
  const body = await readBody(c);
  const draft = { ...getSettings() };
  if (typeof body.baseUrl === "string" && body.baseUrl.trim()) draft.baseUrl = body.baseUrl.trim();
  if (typeof body.apiKey === "string" && body.apiKey.trim()) draft.apiKey = body.apiKey.trim();
  if (body.apiKey === null) draft.apiKey = "";
  const started = Date.now();
  try {
    const models = await listModels(draft);
    return c.json({ ok: true, models, latencyMs: Date.now() - started, baseUrl: normalizeBaseUrl(draft.baseUrl) });
  } catch (err) {
    const d = await diagnoseRouter(err, draft);
    return c.json({ ok: false, error: d.message, hint: d.hint, code: d.state });
  }
});

/** Sends one tiny completion to prove the chosen model actually answers. */
app.post("/api/settings/test-model", async (c) => {
  const body = await readBody(c);
  const model = str(body.model, 200) || getSettings().model;
  const draft = { ...getSettings(), model, agentModels: { idea: "", topology: "", tasks: "" }, maxTokens: 64 };
  const started = Date.now();
  try {
    const res = await chat(
      { agent: "idea", system: "Reply with exactly: OK", user: "Ping from BWA.", temperature: 0 },
      draft,
    );
    return c.json({ ok: true, model, reply: res.text.trim().slice(0, 80), latencyMs: Date.now() - started });
  } catch (err) {
    const e = err as LlmError;
    return c.json({ ok: false, model, error: e.message, hint: e.hint });
  }
});

/** Sends one tiny job through the MCP brain to prove a standby agent answers. */
app.post("/api/settings/test-brain", async (c) => {
  const draft = { ...getSettings(), provider: "mcp" as const, timeoutSec: 120 };
  const started = Date.now();
  try {
    const res = await chat(
      { agent: "idea", system: "Reply with exactly: OK", user: "Ping from BWA settings. Reply with exactly: OK", signal: c.req.raw.signal },
      draft,
    );
    return c.json({ ok: true, model: res.model, reply: res.text.trim().slice(0, 80), latencyMs: Date.now() - started });
  } catch (err) {
    const e = err as LlmError;
    return c.json({ ok: false, model: "mcp", error: e.message, hint: e.hint });
  }
});

// ---------- "Sambungkan otomatis": register the bwa MCP bridge in Claude Code / Codex ----------

app.get("/api/connect", async (c) => c.json({ claude: await claudeStatus(BRIDGE), codex: codexStatus(BRIDGE) }));
app.post("/api/connect/claude", async (c) => c.json(await connectClaude(BRIDGE)));
app.delete("/api/connect/claude", async (c) => c.json(await disconnectClaude(BRIDGE)));
app.post("/api/connect/codex", (c) => c.json(connectCodex(BRIDGE)));
app.delete("/api/connect/codex", (c) => c.json(disconnectCodex(BRIDGE)));

/** Cheap and provider-independent, so Settings can show standby agents before switching to MCP. */
app.get("/api/brain/status", (c) => c.json({ workers: standbyWorkers(), pending: pendingCount() }));

app.get("/api/llm/status", async (c) => {
  const s = getSettings();
  if (s.provider === "mcp") {
    const workers = standbyWorkers();
    return c.json({
      provider: "mcp",
      state: workers.length ? "ok" : "off",
      reachable: workers.length > 0,
      configured: true,
      model: workers.map((w) => w.name).join(", "),
      modelCount: workers.length,
      workers,
      pending: pendingCount(),
      ...(workers.length
        ? {}
        : { error: "Asisten AI belum terhubung.", hint: CONNECT_HINT }),
    } satisfies RouterStatus);
  }
  try {
    const models = await listModels(s, 5000);
    return c.json({
      provider: "9router",
      state: "ok",
      reachable: true,
      configured: !!s.model,
      model: s.model,
      modelCount: models.length,
    } satisfies RouterStatus);
  } catch (err) {
    const d = await diagnoseRouter(err, s);
    return c.json({
      provider: "9router",
      state: d.state,
      reachable: false,
      configured: !!s.model,
      model: s.model,
      modelCount: 0,
      error: d.message,
      hint: d.hint,
    } satisfies RouterStatus);
  }
});

app.get("/api/bridge", (c) => c.json({ ...BRIDGE, nodePath: toPosix(process.execPath) }));

// ---------- projects (web UI) ----------

function normalizeSelections(raw: unknown, project: Project): Selections {
  const r = isRecord(raw) ? raw : {};
  const src = isRecord(r.choices) ? r.choices : {};
  const choices: Record<string, string[]> = {};
  for (const dim of project.idea?.dimensions ?? []) {
    const ids = strList(src[dim.id], 30, 80).filter((id) => dim.options.some((o) => o.id === id));
    if (ids.length) choices[dim.id] = dim.multi ? ids : ids.slice(-1);
  }
  const directionId = str(r.directionId, 80);
  return {
    directionId: project.idea?.directions.some((d) => d.id === directionId) ? directionId : null,
    choices,
    notes: str(r.notes, 4000),
  };
}

app.get("/api/projects", (c) => c.json(listProjects().map(summarize)));

app.post("/api/projects", async (c) => {
  const body = await readBody(c);
  const prompt = str(body.prompt, 4000);
  if (!prompt) throw new HttpError(400, "Tulis dulu idenya.");
  return c.json(createProject(prompt, sourceOf(c)), 201);
});

app.get("/api/projects/:id", (c) => c.json(getProject(c.req.param("id"))));

app.patch("/api/projects/:id", async (c) => {
  const body = await readBody(c);
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    if (body.name !== undefined) p.name = str(body.name, 80) || p.name;
    if (body.prompt !== undefined) p.prompt = str(body.prompt, 4000) || p.prompt;
    if (body.stage !== undefined) p.stage = pick(body.stage, ["idea", "topology", "design", "tasks", "prd", "website"] as const, p.stage);
    if (body.idea !== undefined && body.idea !== null) p.idea = ideaAgent.normalizeExploration(body.idea, p.prompt);
    if (body.selections !== undefined) p.selections = normalizeSelections(body.selections, p);
    if (body.brief !== undefined && body.brief !== null) p.brief = ideaAgent.normalizeBrief(body.brief, p.brief?.name ?? p.name);
    return p;
  });
  return c.json(project);
});

app.delete("/api/projects/:id", (c) => {
  deleteProject(c.req.param("id"));
  website.removeWebsiteData(c.req.param("id"));
  references.removeReferenceData(c.req.param("id"));
  design.removeDesignData(c.req.param("id"));
  return c.json({ ok: true });
});

app.get("/api/projects/:id/events", (c) => {
  const id = c.req.param("id");
  getProject(id);
  return streamSSE(c, async (s) => {
    const onEvent = (event: ProjectEvent) => {
      if (event.id === id) void s.writeSSE({ event: "project", data: JSON.stringify(event) });
    };
    bus.on("project", onEvent);
    const onDesign = (event: { id: string; updatedAt: string }) => {
      if (event.id === id) void s.writeSSE({ event: "design", data: JSON.stringify(event) });
    };
    bus.on("design", onDesign);
    const ping = setInterval(() => void s.writeSSE({ event: "ping", data: "{}" }), 20_000);
    await s.writeSSE({ event: "hello", data: JSON.stringify({ id }) });
    await new Promise<void>((resolve) => s.onAbort(resolve));
    clearInterval(ping);
    bus.off("project", onEvent);
    bus.off("design", onDesign);
  });
});

// ---------- the three agents ----------

app.post("/api/projects/:id/agents/idea/explore", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "idea", async (run) => {
    const idea = await ideaAgent.explore(getProject(id), str(body.feedback, 2000), run);
    return mutateProject(id, source, (p) => {
      p.idea = idea;
      p.name = idea.title || p.name;
      p.selections = { directionId: null, choices: {}, notes: p.selections.notes };
      pushActivity(p, "agent-1", `mengembangkan ide menjadi ${idea.directions.length} arah dan ${idea.dimensions.length} kelompok pilihan`);
      return p;
    });
  });
});

app.post("/api/projects/:id/agents/idea/more", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  const dimensionId = str(body.dimensionId, 80);
  const dimension = getProject(id).idea?.dimensions.find((d) => d.id === dimensionId);
  if (!dimension) throw new HttpError(404, "Kelompok pilihan tidak ditemukan.");
  return agentStream(c, "idea", async (run) => {
    const options = await ideaAgent.moreOptions(getProject(id), dimension, str(body.hint, 300), run);
    return mutateProject(id, source, (p) => {
      const dim = p.idea?.dimensions.find((d) => d.id === dimensionId);
      if (dim) dim.options.push(...options);
      return { project: p, added: options.map((o) => o.id) };
    });
  });
});

app.post("/api/projects/:id/agents/idea/brief", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  if (!getProject(id).idea) throw new HttpError(400, "Kembangkan idenya dulu dengan Agent 1.");
  return agentStream(c, "idea", async (run) => {
    const brief = await ideaAgent.synthesizeBrief(getProject(id), run);
    return mutateProject(id, source, (p) => {
      p.brief = brief;
      p.name = brief.name || p.name;
      pushActivity(p, "agent-1", "menyusun brief proyek");
      return p;
    });
  });
});

// ---------- import: assess the imported documents, then start where the user chose ----------

app.post("/api/projects/:id/agents/import/assess", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  if (!getProject(id).references.some((r) => r.kind === "text")) {
    throw new HttpError(400, "Tambahkan dokumen teks dulu (PRD, brief, atau catatan). Gambar saja belum bisa dinilai.");
  }
  return agentStream(c, "idea", async (run) => {
    const result = await assessAgent.assess(getProject(id), run);
    return mutateProject(id, source, (p) => {
      p.assessment = { ...result, at: new Date().toISOString(), chosen: null };
      const present = result.checklist.filter((i) => i.present).length;
      pushActivity(p, "agent-1", `menilai dokumen acuan (${present} dari ${result.checklist.length} butir ada)`);
      return p;
    });
  });
});

/** { start: "idea" | "topology" | "path" }: Ide needs no AI; Topologi gets a brief; the choice of path also a topology. */
app.post("/api/projects/:id/agents/import/start", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  const start = (await readBody(c)).start;
  if (start !== "idea" && start !== "topology" && start !== "path") {
    throw new HttpError(400, "Titik mulai harus idea, topology, atau path.");
  }
  const project = getProject(id);
  if (!project.assessment) throw new HttpError(409, "Nilai dokumen acuannya dulu sebelum memilih titik mulai.");
  if (start !== "idea" && (project.brief || project.topology)) {
    throw new HttpError(409, "Proyek ini sudah punya brief atau topologi. Lanjutkan dari sana supaya hasil kerjamu tidak tertimpa.");
  }
  return agentStream(c, "idea", async (run) => {
    if (start !== "idea") {
      const brief = await assessAgent.briefFromDocuments(getProject(id), run);
      mutateProject(id, source, (p) => {
        p.brief = brief;
        p.name = brief.name || p.name;
        pushActivity(p, "agent-1", "menyusun brief proyek dari dokumen acuan");
      });
    }
    const topology = start === "path" ? await topologyAgent.generate(getProject(id), run) : null;
    return mutateProject(id, source, (p) => {
      if (topology) {
        p.topology = topology;
        pushActivity(p, "agent-2", `memetakan ${topology.nodes.length} node fitur dari dokumen acuan`);
      }
      p.stage = start === "path" ? "topology" : "idea";
      if (p.assessment) p.assessment.chosen = start;
      return p;
    });
  });
});

app.post("/api/projects/:id/agents/topology/generate", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  if (!getProject(id).brief) throw new HttpError(400, "Brief proyek belum ada. Selesaikan tahap Ide dulu.");
  return agentStream(c, "topology", async (run) => {
    const topology = await topologyAgent.generate(getProject(id), run);
    return mutateProject(id, source, (p) => {
      p.topology = topology;
      p.stage = "topology";
      pushActivity(p, "agent-2", `memetakan ${topology.nodes.length} node fitur`);
      return p;
    });
  });
});

app.post("/api/projects/:id/agents/topology/grow", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  if (!getProject(id).topology) throw new HttpError(400, "Topologi belum ada.");
  const nodeId = str(body.nodeId, 80) || null;
  return agentStream(c, "topology", async (run) => {
    const { topology, added } = await topologyAgent.grow(getProject(id), nodeId, run);
    return mutateProject(id, source, (p) => {
      p.topology = topology;
      pushActivity(p, "agent-2", `menambah ${added.length} node fitur`);
      return { project: p, added: added.map((n) => n.id) };
    });
  });
});

app.post("/api/projects/:id/agents/tasks/generate", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  const project = getProject(id);
  if (!project.brief || !project.topology) throw new HttpError(400, "Butuh brief dan topologi fitur sebelum membagi task.");
  return agentStream(c, "tasks", async (run) => {
    // With a BWADesain design, the tasks that build the interface point at its screens.
    const plan = await tasksAgent.generatePlan(getProject(id), run, design.designScreens(id));
    const { provider, handover } = getSettings();
    const saved = mutateProject(id, source, (p) => {
      p.phases = plan.phases;
      p.tasks = plan.tasks;
      p.stage = "tasks";
      pushActivity(p, "agent-3", `membagi pekerjaan menjadi ${plan.tasks.length} task dalam ${plan.phases.length} fase`);
      if (provider === "mcp") {
        pushActivity(p, "agent-3", `menyerahkan proyek ke asisten AI · ${HANDOVER_LABEL[handover]}`);
      }
      return p;
    });
    if (provider === "mcp") {
      run.onStatus("Menyerahkan proyek ke asisten AI…");
      queueHandover(id, handoverMarkdown(saved, handover), (worker) => {
        try {
          mutateProject(id, `agent:${worker}`, (p) => {
            pushActivity(p, worker, `siap mengerjakan proyek ini · ${HANDOVER_LABEL[handover]}`);
          });
        } catch {
          /* project deleted in the meantime */
        }
      });
    }
    return saved;
  });
});

app.post("/api/projects/:id/agents/prd/generate", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  const project = getProject(id);
  if (!project.brief || !project.topology) throw new HttpError(400, "Butuh brief dan topologi fitur sebelum menulis PRD.");
  return agentStream(c, "tasks", async (run) => {
    const { markdown, model } = await writePrd(getProject(id), run);
    return mutateProject(id, source, (p) => {
      const now = new Date().toISOString();
      p.prd = { markdown, generatedAt: now, updatedAt: now, edited: false, model };
      p.stage = "prd";
      const words = markdown.split(/\s+/).filter(Boolean).length;
      pushActivity(p, "agent-3", `menulis PRD (${words.toLocaleString("id-ID")} kata)`);
      return p;
    });
  });
});

// ---------- the website builder: the user's assistant writes the site through the website_* tools ----------

app.post("/api/projects/:id/agents/website/build", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "website", (run) =>
    website.runBuild(id, { wishes: str(body.wishes, 2000), rebuild: body.rebuild === true }, run, source),
  );
});

/** Jadikan website from BWADesain: BWA writes the pages from the design, then the assistant adds behaviour. */
app.post("/api/projects/:id/agents/website/from-design", (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "website", (run) => toWebsite.runDesignToWebsite(id, run, source));
});

/** Kirim sekarang ({ request, element }) or Kirim semua ({ queue: true }). */
app.post("/api/projects/:id/agents/website/revise", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  // Checked before streaming starts, so an empty request is a plain 400 instead of a failed run.
  const pick = website.pickRevisions(id, await readBody(c));
  return agentStream(c, "website", (run) => website.runRevise(id, pick, run, source));
});

app.post("/api/projects/:id/website/revisions", async (c) =>
  c.json(website.addRevision(c.req.param("id"), await readBody(c), sourceOf(c))),
);

app.post("/api/projects/:id/website/assets", async (c) =>
  c.json(website.userAddAsset(c.req.param("id"), await readBody(c), sourceOf(c))),
);

app.delete("/api/projects/:id/website/revisions/:revisionId", (c) =>
  c.json(website.removeRevision(c.req.param("id"), c.req.param("revisionId"), sourceOf(c))),
);

// ---------- reference documents (imported PRDs, briefs and pictures) ----------

// ---------- BWADesain: the design, held here so the canvas and the AI share one document ----------

/** { kind: "website" | "app" | "solo" }: makes the design (or returns the one there is). */
app.post("/api/projects/:id/design", async (c) => c.json(design.createDesign(c.req.param("id"), (await readBody(c)).kind, sourceOf(c))));
app.get("/api/projects/:id/design", (c) => c.json(design.designView(c.req.param("id"))));
/** { commands: [...] }: from the canvas or the palette; one request is one Ctrl+Z step. */
app.post("/api/projects/:id/design/commands", async (c) => c.json(design.userCommands(c.req.param("id"), (await readBody(c)).commands)));

// ---------- BWADesain with AI: the user's assistant designs through the design_* tools ----------

/** Step 1 of making a design with AI, { wishes }: the design system, for the user to approve. */
app.post("/api/projects/:id/agents/design/system", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "design", (run) => designAi.runSystem(id, str(body.wishes, 2000), run, source));
});
app.post("/api/projects/:id/design/system/approve", (c) => c.json(designAi.approveSystem(c.req.param("id"), sourceOf(c))));

/** Step 2a: the screens the AI proposes, for the user to tick. */
app.post("/api/projects/:id/agents/design/proposal", (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "design", (run) => designAi.runProposal(id, run, source));
});

/** Step 2b, { screens: [{ name, purpose }] }: the ticked screens. */
app.post("/api/projects/:id/agents/design/screens", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "design", (run) => designAi.runScreens(id, body.screens, run, source));
});

/** Kirim sekarang ({ request, selection: [ids] }) or Kirim semua ({ queue: true }). */
app.post("/api/projects/:id/agents/design/revise", async (c) => {
  const id = c.req.param("id");
  const source = sourceOf(c);
  // Checked before streaming starts, so an empty request is a plain 400 instead of a failed run.
  const pick = designAi.pickRevisions(id, await readBody(c));
  return agentStream(c, "design", (run) => designAi.runRevise(id, pick, run, source));
});
app.post("/api/projects/:id/design/revisions", async (c) => c.json(designAi.addRevision(c.req.param("id"), await readBody(c), sourceOf(c))));
app.delete("/api/projects/:id/design/revisions/:revisionId", (c) =>
  c.json(designAi.removeRevision(c.req.param("id"), c.req.param("revisionId"), sourceOf(c))),
);

/** Tinjau dengan AI, { findings }: the canvas's own audit findings, then the AI's review. */
app.post("/api/projects/:id/agents/design/review", async (c) => {
  const id = c.req.param("id");
  const body = await readBody(c);
  const source = sourceOf(c);
  getProject(id);
  return agentStream(c, "design", (run) => designAi.runReview(id, body.findings, run, source));
});
app.post("/api/projects/:id/design/undo", (c) => c.json(design.undoDesign(c.req.param("id"))));
app.post("/api/projects/:id/design/redo", (c) => c.json(design.undoDesign(c.req.param("id"), true)));
app.post("/api/projects/:id/design/versions", async (c) =>
  c.json(design.saveDesignVersion(c.req.param("id"), (await readBody(c)).label, sourceOf(c))),
);
app.post("/api/projects/:id/design/versions/:n/restore", (c) =>
  c.json(design.restoreDesign(c.req.param("id"), Number(c.req.param("n")), sourceOf(c))),
);
/** A file to save: ASCII for old clients, and the real name (any language) for the rest, as the website zip does. */
const download = (name: string, body: Uint8Array | string, type: string) =>
  new Response(body as unknown as BodyInit, {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });

app.get("/api/projects/:id/design/export.bwadesain", (c) => {
  const { name, bytes } = design.exportDesign(c.req.param("id"));
  return download(name, bytes, "application/zip");
});

/** Ekspor PNG (scale 1 or 2), SVG and PDF: drawn by the desktop app; elsewhere a 503 that says so. */
app.get("/api/projects/:id/design/export/png", async (c) => {
  const { name, bytes } = await designExport.exportPng(c.req.param("id"), str(c.req.query("screen"), 40), Number(c.req.query("scale")) || 1);
  return download(name, bytes, "image/png");
});
app.get("/api/projects/:id/design/export/svg", async (c) => {
  const { name, text } = await designExport.exportSvg(c.req.param("id"), str(c.req.query("screen"), 40));
  return download(name, text, "image/svg+xml; charset=utf-8");
});
app.get("/api/projects/:id/design/export/pdf", async (c) => {
  const { name, bytes } = await designExport.exportPdf(c.req.param("id"));
  return download(name, bytes, "application/pdf");
});
/** { name, data }: a picture for the canvas, as base64; answers the src an image node uses (gambar/<name>). */
app.post("/api/projects/:id/design/images", async (c) => c.json(design.addDesignImage(c.req.param("id"), await readBody(c))));
app.get("/api/projects/:id/design/gambar/:name", (c) => {
  const { bytes, type } = design.readDesignImage(c.req.param("id"), c.req.param("name"));
  return new Response(bytes as unknown as BodyInit, { headers: { "Content-Type": type, "Cache-Control": "no-cache" } });
});

/** { name, data }: a .bwadesain as base64 becomes a new design-only project. */
app.post("/api/designs", async (c) => c.json(design.startDesign(await readBody(c), sourceOf(c))));
app.post("/api/designs/import", async (c) => c.json(design.importDesign(await readBody(c), sourceOf(c))));

app.get("/api/projects/:id/references", (c) => c.json(references.listReferences(c.req.param("id"))));

/** One file per request, as base64 in JSON: { name, data, conflict? }. */
app.post("/api/projects/:id/references", async (c) =>
  c.json(await references.addReference(c.req.param("id"), await readBody(c), sourceOf(c))),
);

app.delete("/api/projects/:id/references/:refId", (c) =>
  c.json(references.removeReference(c.req.param("id"), c.req.param("refId"), sourceOf(c))),
);

/** A picture's description: { caption }. */
app.patch("/api/projects/:id/references/:refId", async (c) =>
  c.json(references.setCaption(c.req.param("id"), c.req.param("refId"), (await readBody(c)).caption, sourceOf(c))),
);

// ---------- topology & tasks edits (web UI) ----------

app.put("/api/projects/:id/topology", async (c) => {
  const body = await readBody(c);
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    p.topology = topologyAgent.normalizeTopology(body, { fallbackName: p.brief?.name ?? p.name });
    return p;
  });
  return c.json({ updatedAt: project.updatedAt, topology: project.topology });
});

app.put("/api/projects/:id/prd", async (c) => {
  const body = await readBody(c);
  const markdown = typeof body.markdown === "string" ? body.markdown.slice(0, 400_000) : "";
  if (!markdown.trim()) throw new HttpError(400, "Isi PRD kosong.");
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    const now = new Date().toISOString();
    p.prd = p.prd
      ? { ...p.prd, markdown, updatedAt: now, edited: true }
      : { markdown, generatedAt: now, updatedAt: now, edited: true, model: "manual" };
    return p;
  });
  return c.json({ prd: project.prd, updatedAt: project.updatedAt });
});

app.post("/api/projects/:id/tasks", async (c) => {
  const body = await readBody(c);
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    ops.createTask(p, body, "user");
    return p;
  });
  return c.json(project, 201);
});

app.patch("/api/projects/:id/tasks/:taskId", async (c) => {
  const body = await readBody(c);
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    ops.editTask(p, ops.findTask(p, c.req.param("taskId")), body, "user");
    return p;
  });
  return c.json(project);
});

app.delete("/api/projects/:id/tasks/:taskId", (c) => {
  const project = mutateProject(c.req.param("id"), sourceOf(c), (p) => {
    ops.deleteTask(p, ops.findTask(p, c.req.param("taskId")), "user");
    return p;
  });
  return c.json(project);
});

app.get("/api/projects/:id/export/agents-md", (c) => {
  const project = getProject(c.req.param("id"));
  return c.body(agentsMd(project, BRIDGE), 200, {
    "Content-Type": "text/markdown; charset=utf-8",
    "Content-Disposition": 'attachment; filename="AGENTS.md"',
  });
});

app.get("/api/projects/:id/export/prd.md", (c) => {
  const project = getProject(c.req.param("id"));
  if (!project.prd) throw new HttpError(404, "Proyek ini belum punya PRD.");
  return c.body(project.prd.markdown, 200, {
    "Content-Type": "text/markdown; charset=utf-8",
    "Content-Disposition": `attachment; filename="${prdFileName(project)}"`,
  });
});

app.get("/api/projects/:id/export/json", (c) => {
  const project = getProject(c.req.param("id"));
  return c.body(JSON.stringify(project, null, 2), 200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Disposition": `attachment; filename="bwa-${project.id}.json"`,
  });
});

// ---------- website (web UI) ----------

app.get("/api/projects/:id/website", (c) => c.json(website.websiteView(c.req.param("id"))));

app.post("/api/projects/:id/website", (c) => c.json(website.createWebsite(c.req.param("id"), sourceOf(c))));

app.post("/api/projects/:id/website/undo", (c) => c.json(website.undoWebsite(c.req.param("id"), sourceOf(c))));

/**
 * Buka folder: shows the website folder in Explorer (Finder, a file manager). The desktop app passes Electron's
 * shell.openPath to startServer; the web version asks the system directly. Only this project's folder is opened.
 */
let openFolder: (folder: string) => Promise<unknown> = async (folder) => {
  const command = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [folder], { detached: true, stdio: "ignore" });
  child.on("error", (err) => console.warn(`[buka folder] ${err.message}`));
  child.unref();
};

app.post("/api/projects/:id/website/open-folder", async (c) => {
  await openFolder(website.websiteFolder(c.req.param("id")));
  return c.json({ ok: true });
});

/** Ekspor. The name comes twice: plain ASCII for old browsers, and UTF-8 so "Kafe Senja" or accented names stay whole. */
app.get("/api/projects/:id/website/export.zip", (c) => {
  const { name, bytes } = website.exportWebsite(c.req.param("id"));
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return c.body(bytes as Uint8Array<ArrayBuffer>, 200, {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "no-store",
  });
});

/**
 * Settings > Lanjutan > Pilih folder: Windows' own folder dialog. Only the desktop app has one, which it passes to
 * startServer; the web version types the path instead.
 */
let pickFolder: (() => Promise<string | null>) | null = null;

app.post("/api/system/pick-folder", async (c) => {
  if (!pickFolder) throw new HttpError(403, "Jendela pilih folder hanya ada di aplikasi desktop. Ketik jalurnya di kolom.");
  return c.json({ folder: await pickFolder() });
});

app.post("/api/projects/:id/website/edit-text", async (c) =>
  c.json(website.userEditText(c.req.param("id"), await readBody(c), sourceOf(c))),
);

app.post("/api/projects/:id/website/versions/:n/restore", (c) => {
  const n = Number(c.req.param("n"));
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Nomor versi tidak valid.");
  return c.json(website.restoreWebsite(c.req.param("id"), n, sourceOf(c)));
});

// ---------- agent bridge: used by the MCP server, the CLI, or any HTTP client ----------

const agentName = (value: unknown) => str(value, 60).replace(/[^\w.@:+ -]/g, "") || "agent";

function compactTask(t: Task) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    assignee: t.assignee,
    phaseId: t.phaseId,
    type: t.type,
    priority: t.priority,
    estimate: t.estimate,
    dependsOn: t.dependsOn,
  };
}

function nothingNextMessage(project: Project): string {
  if (project.tasks.length === 0) {
    return "Proyek ini belum punya task. Minta pengguna menjalankan Agent 3 (Bagi jadi task) di BWA.";
  }
  const open = project.tasks.filter((t) => t.status !== "done");
  if (open.length === 0) return `Semua task selesai (${progressLine(project)}). Tidak ada lagi yang perlu dikerjakan.`;
  return [
    "Belum ada task yang siap diambil. Sisa task:",
    ...ops
      .orderedTasks(project)
      .filter((t) => t.status !== "done")
      .map((t) => {
        const waiting = ops.unmetDependencies(project, t).map((d) => d.id);
        const why =
          t.status === "in_progress"
            ? `sedang dikerjakan ${t.assignee ?? ""}`.trim()
            : t.status === "blocked"
              ? "terhambat"
              : `menunggu ${waiting.join(", ")}`;
        return `- ${t.id} ${t.title} (${why})`;
      }),
  ].join("\n");
}

const afterClaim = (project: Project, t: Task) =>
  `\n\n---\nWhen the acceptance criteria are met, call complete_task with project_id "${project.id}", task_id "${t.id}", a summary and the changed files.`;

app.get("/api/agent/projects", (c) => {
  const projects = listProjects().map(summarize);
  const markdown = projects.length
    ? projects
        .map((p) => {
          const total = Object.values(p.taskCounts).reduce((a, b) => a + b, 0);
          return `- ${p.id} · ${p.name} · tahap: ${p.stage} · task: ${p.taskCounts.done}/${total} selesai`;
        })
        .join("\n")
    : "Belum ada proyek di BWA. Buat dulu dari UI.";
  return c.json({ projects, markdown });
});

app.get("/api/agent/projects/:id/context", (c) =>
  c.json({ markdown: contextMarkdown(getProject(c.req.param("id")), design.designScreens(c.req.param("id"))) }),
);

app.get("/api/agent/projects/:id/prd", (c) => {
  const project = getProject(c.req.param("id"));
  return c.json({
    markdown: project.prd?.markdown ?? "Proyek ini belum punya PRD. Pengguna bisa menulisnya dari BWA (pilih jalur PRD).",
  });
});

app.get("/api/agent/projects/:id/tasks", (c) => {
  const project = getProject(c.req.param("id"));
  const status = c.req.query("status") ?? "all";
  const tasks = ops
    .orderedTasks(project)
    .filter((t) => status === "all" || t.status === status || (status === "open" && t.status !== "done"));
  return c.json({ tasks: tasks.map(compactTask), markdown: taskListMarkdown(project, tasks) });
});

app.get("/api/agent/projects/:id/tasks/next", (c) => {
  const project = getProject(c.req.param("id"));
  const task = ops.nextTask(project, agentName(c.req.query("agent")));
  return c.json({ task, markdown: task ? taskMarkdown(project, task) : nothingNextMessage(project) });
});

app.post("/api/agent/projects/:id/tasks/next", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const id = c.req.param("id");
  const peek = ops.nextTask(getProject(id), agent);
  if (!peek) return c.json({ task: null, warnings: [], markdown: nothingNextMessage(getProject(id)) });
  const result = mutateProject(id, `agent:${agent}`, (p) => {
    const task = ops.findTask(p, peek.id);
    const warnings = ops.claimTask(p, task, agent);
    return { task, warnings, markdown: taskMarkdown(p, task) + afterClaim(p, task) };
  });
  return c.json(result);
});

app.post("/api/agent/projects/:id/tasks", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.createTask(p, body, agent);
    return { task, markdown: `Task ${task.id} dibuat.\n\n${taskMarkdown(p, task)}` };
  });
  return c.json(result, 201);
});

app.get("/api/agent/projects/:id/tasks/:taskId", (c) => {
  const project = getProject(c.req.param("id"));
  const task = ops.findTask(project, c.req.param("taskId"));
  return c.json({ task, markdown: taskMarkdown(project, task) });
});

app.post("/api/agent/projects/:id/tasks/:taskId/claim", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.findTask(p, c.req.param("taskId"));
    const warnings = ops.claimTask(p, task, agent, body.force === true);
    return { task, warnings, markdown: taskMarkdown(p, task) + afterClaim(p, task) };
  });
  return c.json(result);
});

app.post("/api/agent/projects/:id/tasks/:taskId/note", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.findTask(p, c.req.param("taskId"));
    ops.addNote(p, task, agent, str(body.text ?? body.note, 2000));
    return { task, markdown: `Catatan disimpan di ${task.id}.` };
  });
  return c.json(result);
});

app.post("/api/agent/projects/:id/tasks/:taskId/complete", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.findTask(p, c.req.param("taskId"));
    ops.completeTask(p, task, agent, str(body.summary, 4000), strList(body.files, 60, 300));
    const next = ops.nextTask(p, agent);
    return {
      task,
      progress: progressLine(p),
      next: next ? { id: next.id, title: next.title } : null,
      markdown: [
        `✓ ${task.id} ditandai selesai di BWA.`,
        `Progres: ${progressLine(p)}`,
        next ? `Task berikutnya yang siap: ${next.id} · ${next.title}. Panggil get_next_task dengan claim=true untuk lanjut.` : nothingNextMessage(p),
      ].join("\n"),
    };
  });
  return c.json(result);
});

app.post("/api/agent/projects/:id/tasks/:taskId/block", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.findTask(p, c.req.param("taskId"));
    ops.blockTask(p, task, agent, str(body.reason, 2000));
    return { task, markdown: `${task.id} ditandai terhambat. Pengguna akan melihat alasannya di BWA.` };
  });
  return c.json(result);
});

app.post("/api/agent/projects/:id/tasks/:taskId/release", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const result = mutateProject(c.req.param("id"), `agent:${agent}`, (p) => {
    const task = ops.findTask(p, c.req.param("taskId"));
    ops.releaseTask(p, task, agent, str(body.note, 1000));
    return { task, markdown: `${task.id} dikembalikan ke antrean.` };
  });
  return c.json(result);
});

// ---------- website files: the only folder an agent may touch, through website_* tools ----------
// The path travels in the query or the body, never in the URL path, so "../" reaches the checks in
// server/website/files.ts exactly as the agent sent it instead of being tidied away by URL parsing first.

app.get("/api/agent/projects/:id/website/files", (c) => {
  const id = c.req.param("id");
  const rel = c.req.query("path");
  if (rel === undefined) {
    const files = website.agentList(id);
    return c.json({ files, markdown: website.filesMarkdown(files) });
  }
  const file = website.agentRead(id, rel);
  return c.json({ file, markdown: website.readMarkdown(file) });
});

app.put("/api/agent/projects/:id/website/files", async (c) => {
  const body = await readBody(c);
  const content = typeof body.content === "string" ? body.content : "";
  const file = website.agentWrite(c.req.param("id"), agentName(body.agent), body.path, content);
  return c.json({ file, markdown: `✓ ${file.path} disimpan (${website.sizeLabel(file.size)}).` });
});

app.delete("/api/agent/projects/:id/website/files", async (c) => {
  const body = await readBody(c);
  const rel = website.agentDelete(c.req.param("id"), agentName(body.agent), body.path);
  return c.json({ ok: true, markdown: `✓ ${rel} dihapus.` });
});

/** Openverse photos under the licenses the user chose. A used-up limit is a 429 that tells the AI to use CSS instead. */
app.get("/api/agent/projects/:id/website/photos", async (c) => {
  const query = str(c.req.query("q"), 200);
  if (!query) throw new HttpError(400, "Tulis kata kunci pencarian foto.");
  const count = Math.min(20, Math.max(1, Number(c.req.query("count")) || 8));
  const photos = await website.agentSearchPhotos(c.req.param("id"), query, count);
  return c.json({ photos, markdown: website.photosMarkdown(query, photos) });
});

app.post("/api/agent/projects/:id/website/photos/use", async (c) => {
  const body = await readBody(c);
  const file = await website.agentUsePhoto(c.req.param("id"), agentName(body.agent), str(body.photo_id, 100), str(body.name, 60));
  return c.json({ file, markdown: website.usedPhotoMarkdown(file) });
});

/** get_reference_doc: one part of an imported document's text (?part=1 by default). */
/** design_run_command: the AI's commands, applied as one; the user's Ctrl+Z history starts over. */
app.post("/api/agent/projects/:id/design/commands", async (c) =>
  c.json({ ok: true, markdown: designAgent.agentRunCommands(c.req.param("id"), (await readBody(c)).commands) }),
);

/** design_inspect: the design overview, or one layer (?layer=) and everything inside it. */
app.get("/api/agent/projects/:id/design/inspect", (c) =>
  c.json({ markdown: designAgent.agentInspect(c.req.param("id"), str(c.req.query("layer"), 40)) }),
);

/** design_write_screen: { tree, replace?, page? }: a whole screen as a JSON tree, as one AI step. */
app.post("/api/agent/projects/:id/design/write-screen", async (c) =>
  c.json({ markdown: designAgent.agentWriteScreen(c.req.param("id"), await readBody(c)) }),
);

/** design_screenshot: a screen photographed in a hidden window (desktop app only). */
app.get("/api/agent/projects/:id/design/screenshot", async (c) =>
  c.json(await designAgent.agentScreenshot(c.req.param("id"), str(c.req.query("screen"), 40))),
);

/** get_design_screen: a screen for the coding agent that builds it (by id or name), or the list of screens. */
app.get("/api/agent/projects/:id/design/screen", async (c) =>
  c.json(await designAgent.agentDesignScreen(c.req.param("id"), str(c.req.query("screen"), 120))),
);

/** design_guide: design references from the ui-ux-pro-max data. */
app.get("/api/agent/projects/:id/design/guide", (c) =>
  c.json({ markdown: designAgent.agentGuide(c.req.param("id"), str(c.req.query("topic"), 40), str(c.req.query("q"), 200)) }),
);

/** design_audit: BWA's own checks, for one screen (?screen=) or the whole design. */
app.get("/api/agent/projects/:id/design/audit", async (c) =>
  c.json({ markdown: await designAgent.agentAudit(c.req.param("id"), str(c.req.query("screen"), 40)) }),
);

app.get("/api/agent/projects/:id/references/:refId/text", (c) => {
  const part = Number(c.req.query("part") ?? 1);
  return c.json({ markdown: references.referencePart(c.req.param("id"), c.req.param("refId"), part) });
});

/** get_reference_image: an imported picture as base64 with its description (data is null when it is too big). */
app.get("/api/agent/projects/:id/references/:refId/image", (c) =>
  c.json(references.referenceImage(c.req.param("id"), c.req.param("refId"))),
);

/** website_design_guide: design references from the ui-ux-pro-max data, searched by BWA. */
app.get("/api/agent/projects/:id/website/design", (c) => {
  const markdown = website.agentDesignGuide(c.req.param("id"), str(c.req.query("topic"), 40), str(c.req.query("q"), 200));
  return c.json({ markdown });
});

/** website_use_font: a free-licensed font downloaded into fonts/, so the site still works offline. */
app.post("/api/agent/projects/:id/website/fonts", async (c) => {
  const body = await readBody(c);
  const weights = (Array.isArray(body.weights) ? body.weights : []).map(Number).filter((w) => Number.isInteger(w) && w >= 100 && w <= 900);
  const markdown = await website.agentUseFont(c.req.param("id"), agentName(body.agent), str(body.family, 80), weights, body.italic === true);
  return c.json({ markdown });
});

// ---------- MCP brain: a standby agent answers the prompts of Agent 1, 2 and 3 ----------

app.post("/api/agent/brain/wait", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const waitSec = Math.min(MAX_WAIT_SEC, Math.max(1, Number(body.waitSec) || 40));
  const job = await waitForJob(agent, waitSec, c.req.raw.signal);
  const offMcp = getSettings().provider !== "mcp";
  const note = offMcp
    ? "\n\nNote: BWA is currently set to use 9router, so no jobs will arrive until the user switches the brain to MCP in Settings."
    : "";
  return c.json({
    job,
    markdown: job
      ? job.markdown
      : `No brain job yet. Call wait_for_brain_job again right away and keep looping until the user tells you to stop.${note}`,
  });
});

app.post("/api/agent/brain/jobs/:jobId/result", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  const output = typeof body.output === "string" ? body.output.slice(0, 400_000) : "";
  submitJob(agent, c.req.param("jobId"), output);
  return c.json({
    ok: true,
    markdown: `✓ Answer for job ${c.req.param("jobId")} delivered to BWA. Call wait_for_brain_job again for the next job.`,
  });
});

app.post("/api/agent/brain/jobs/:jobId/fail", async (c) => {
  const body = await readBody(c);
  const agent = agentName(body.agent);
  failJob(agent, c.req.param("jobId"), str(body.reason, 1000));
  return c.json({ ok: true, markdown: `Job ${c.req.param("jobId")} marked as failed. The user sees your reason in BWA.` });
});

app.all("/api/*",(c) => c.json({ error: `Endpoint ${c.req.method} ${c.req.path} tidak ada.` }, 404));

// ---------- built web UI (npm run build) ----------

const DIST_DIR = process.env.BWA_DIST_DIR || path.join(ROOT_DIR, "dist");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
};

app.get("*", (c) => {
  const indexFile = path.join(DIST_DIR, "index.html");
  if (!fs.existsSync(indexFile)) {
    return c.text(
      "UI belum di-build.\n- Mode pengembangan: jalankan `npm run dev`, lalu buka http://localhost:5173\n- Mode produksi: jalankan `npm run build` lalu `npm start`.",
      404,
    );
  }
  const urlPath = decodeURIComponent(new URL(c.req.url).pathname);
  const file = path.normalize(path.join(DIST_DIR, urlPath));
  if (file.startsWith(DIST_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return new Response(fs.readFileSync(file), {
      headers: {
        "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Cache-Control": urlPath.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      },
    });
  }
  return c.html(fs.readFileSync(indexFile, "utf8"));
});

export interface RunningServer {
  url: string;
  close: () => Promise<void>;
}

/** Starts listening; rejects with the socket error (e.g. EADDRINUSE) so the caller decides what to do. */
export function startServer(
  opts: {
    port?: number;
    host?: string;
    openPath?: (folder: string) => Promise<unknown>;
    /** Electron's folder dialog; null when the user cancels */
    pickFolder?: () => Promise<string | null>;
    /** Electron's hidden window, to photograph a design screen for design_screenshot */
    capture?: CaptureFn;
  } = {},
): Promise<RunningServer> {
  if (opts.openPath) openFolder = opts.openPath;
  if (opts.pickFolder) pickFolder = opts.pickFolder;
  if (opts.capture) setCapture(opts.capture);
  const port = opts.port ?? PORT;
  const hostname = opts.host ?? HOST;
  return new Promise((resolve, reject) => {
    const server = serve({ fetch: app.fetch, port, hostname }, async () => {
      server.off("error", reject);
      // The website preview runs beside the API on a port of its own. Without it BWA still works, minus the preview.
      const preview = await startPreview().catch((err: Error) => {
        console.warn(`[pratinjau] gagal menyala: ${err.message}`);
        return null;
      });
      const s = getSettings();
      console.log(
        [
          "",
          `  BWA API     ${BRIDGE.apiUrl}${DESKTOP ? "  (desktop)" : ""}`,
          s.provider === "mcp"
            ? "  Otak AI       agent MCP (jalankan /mcp__bwa__jadi_otak di Claude Code)"
            : `  9router       ${normalizeBaseUrl(s.baseUrl)} · model ${s.model || "(belum dipilih, atur di Pengaturan)"}`,
          `  MCP bridge    ${BRIDGE.command} ${BRIDGE.mcpServerPath}`,
          fs.existsSync(path.join(DIST_DIR, "index.html")) ? `  UI            ${BRIDGE.apiUrl}` : "  UI (dev)      http://localhost:5173",
          "",
        ].join("\n"),
      );
      resolve({
        url: `http://${hostname === "0.0.0.0" ? "127.0.0.1" : hostname}:${port}`,
        close: async () => {
          await preview?.close();
          await new Promise<void>((done) => server.close(() => done()));
        },
      });
    });
    server.once("error", reject);
  });
}
