import type { Command } from "../../shared/design/commands";
import type {
  AgentConnection,
  DesignKind,
  DesignView,
  AgentEvent,
  BrainWorker,
  PrdDoc,
  Project,
  ProjectSummary,
  PublicSettings,
  ReferenceDoc,
  RouterStatus,
  Topology,
  WebsiteElement,
  WebsiteFile,
  WebsiteVersion,
  WebsiteView,
} from "../../shared/types";

/** Identifies this browser tab, so live updates caused by our own requests can be ignored. */
export const CLIENT_ID = `ui_${Math.random().toString(36).slice(2, 10)}`;

export class ApiError extends Error {
  status: number;
  hint?: string;
  /** the whole JSON answer, for fields some refusals carry (e.g. code "name-taken" with the reference that has it) */
  data?: Record<string, unknown>;
  constructor(message: string, status: number, hint?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.hint = hint;
    this.data = data;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", "x-bwa-client": CLIENT_ID },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError("Server BWA tidak merespons.", 0, serverDownHint());
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 200) };
  }
  if (!res.ok) throw new ApiError(data?.error || `HTTP ${res.status}`, res.status, data?.hint, data ?? undefined);
  return data as T;
}

export interface RouterModel {
  id: string;
  ownedBy?: string;
  maxOutput?: number;
  thinking?: boolean;
}

export interface ConnectionTest {
  ok: boolean;
  models?: RouterModel[];
  latencyMs?: number;
  baseUrl?: string;
  error?: string;
  hint?: string;
}

export interface ModelTest {
  ok: boolean;
  model: string;
  reply?: string;
  latencyMs?: number;
  error?: string;
  hint?: string;
}

export interface BridgeInfo {
  apiUrl: string;
  mcpServerPath: string;
  cliPath: string;
  command: string;
  commandEnv: Record<string, string>;
  nodePath: string;
}

/** Set once at startup from /api/health: the desktop app or the web version, and the computer it runs on. */
export const runtime = { desktop: false, platform: "win32", arch: "x64" };

export async function detectRuntime() {
  try {
    const res = await fetch("/api/health");
    const data = (await res.json()) as { desktop?: boolean; platform?: string; arch?: string };
    runtime.desktop = data.desktop === true;
    if (data.platform) runtime.platform = data.platform;
    if (data.arch) runtime.arch = data.arch;
  } catch {
    /* keep web defaults */
  }
  return runtime;
}

export const serverDownHint = () =>
  runtime.desktop ? "Tutup lalu buka lagi aplikasi BWA." : "Pastikan `npm run dev` masih berjalan di terminal.";

export interface SettingsPatch {
  provider?: PublicSettings["provider"];
  handover?: PublicSettings["handover"];
  baseUrl?: string;
  apiKey?: string | null;
  model?: string;
  agentModels?: Partial<PublicSettings["agentModels"]>;
  temperature?: number;
  maxTokens?: number;
  timeoutSec?: number;
  /** where new website folders go; "" = Documents\BWA */
  websiteRoot?: string;
}

export const api = {
  settings: () => request<PublicSettings>("GET", "/settings"),
  saveSettings: (patch: SettingsPatch) => request<PublicSettings>("PUT", "/settings", patch),
  testConnection: (draft: { baseUrl?: string; apiKey?: string | null }) =>
    request<ConnectionTest>("POST", "/settings/test", draft),
  testModel: (model: string) => request<ModelTest>("POST", "/settings/test-model", { model }),
  testBrain: () => request<ModelTest>("POST", "/settings/test-brain", {}),
  brainStatus: () => request<{ workers: BrainWorker[]; pending: number }>("GET", "/brain/status"),
  connections: () => request<Record<AgentConnection["agent"], AgentConnection>>("GET", "/connect"),
  connectAgent: (agent: AgentConnection["agent"]) => request<AgentConnection>("POST", `/connect/${agent}`),
  disconnectAgent: (agent: AgentConnection["agent"]) => request<AgentConnection>("DELETE", `/connect/${agent}`),
  routerStatus: () => request<RouterStatus>("GET", "/llm/status"),
  bridge: () => request<BridgeInfo>("GET", "/bridge"),
  start9router: () => request<{ ok: true }>("POST", "/system/start-9router"),
  /** Desktop only: Windows' own folder dialog; folder is null when the user cancels. */
  pickFolder: () => request<{ folder: string | null }>("POST", "/system/pick-folder"),

  projects: () => request<ProjectSummary[]>("GET", "/projects"),
  createProject: (prompt: string) => request<Project>("POST", "/projects", { prompt }),
  project: (id: string) => request<Project>("GET", `/projects/${id}`),
  patchProject: (id: string, patch: Record<string, unknown>) => request<Project>("PATCH", `/projects/${id}`, patch),
  deleteProject: (id: string) => request<{ ok: true }>("DELETE", `/projects/${id}`),
  saveTopology: (id: string, topology: Topology) =>
    request<{ updatedAt: string; topology: Topology }>("PUT", `/projects/${id}/topology`, topology),
  createTask: (id: string, body: Record<string, unknown>) => request<Project>("POST", `/projects/${id}/tasks`, body),
  patchTask: (id: string, taskId: string, body: Record<string, unknown>) =>
    request<Project>("PATCH", `/projects/${id}/tasks/${taskId}`, body),
  deleteTask: (id: string, taskId: string) => request<Project>("DELETE", `/projects/${id}/tasks/${taskId}`),
  savePrd: (id: string, markdown: string) =>
    request<{ prd: PrdDoc; updatedAt: string }>("PUT", `/projects/${id}/prd`, { markdown }),

  website: (id: string) => request<WebsiteView>("GET", `/projects/${id}/website`),
  /** Makes the website folder the first time and moves the project to the Website stage. */
  openWebsitePath: (id: string) => request<WebsiteView>("POST", `/projects/${id}/website`),
  undoWebsite: (id: string) => request<WebsiteView & { undone: WebsiteVersion }>("POST", `/projects/${id}/website/undo`),
  restoreWebsiteVersion: (id: string, n: number) =>
    request<WebsiteView & { saved: WebsiteVersion }>("POST", `/projects/${id}/website/versions/${n}/restore`),
  editWebsiteText: (id: string, body: { file: string; index: number; before: string; text: string }) =>
    request<WebsiteView>("POST", `/projects/${id}/website/edit-text`, body),
  openWebsiteFolder: (id: string) => request<{ ok: true }>("POST", `/projects/${id}/website/open-folder`),
  /** Tambah ke daftar: waits for Kirim semua */
  addWebsiteRevision: (id: string, body: { request: string; element: WebsiteElement | null }) =>
    request<WebsiteView>("POST", `/projects/${id}/website/revisions`, body),
  removeWebsiteRevision: (id: string, revisionId: string) =>
    request<WebsiteView>("DELETE", `/projects/${id}/website/revisions/${revisionId}`),
  /** A picture dropped on the Website screen, as base64: BWA's API only takes JSON. */
  uploadWebsiteAsset: (id: string, body: { name: string; data: string }) =>
    request<WebsiteView & { file: WebsiteFile }>("POST", `/projects/${id}/website/assets`, body),

  // ---------- BWADesain ----------
  design: (id: string) => request<DesignView>("GET", `/projects/${id}/design`),
  createDesign: (id: string, kind: DesignKind) => request<DesignView>("POST", `/projects/${id}/design`, { kind }),
  /** Mulai dari desain: a new project that is only a design */
  startDesign: (name: string) => request<Project>("POST", "/designs", { name }),
  /** Buka .bwadesain: the file as base64, opened as a new design project */
  importDesign: (body: { name: string; data: string }) => request<Project>("POST", "/designs/import", body),
  /** one request is one Ctrl+Z step */
  designCommands: (id: string, commands: Command[]) => request<DesignView>("POST", `/projects/${id}/design/commands`, { commands }),
  designUndo: (id: string) => request<DesignView>("POST", `/projects/${id}/design/undo`),
  designRedo: (id: string) => request<DesignView>("POST", `/projects/${id}/design/redo`),
  addDesignImage: (id: string, body: { name: string; data: string }) => request<{ src: string }>("POST", `/projects/${id}/design/images`, body),
  restoreDesign: (id: string, n: number) => request<DesignView>("POST", `/projects/${id}/design/versions/${n}/restore`),
  approveDesignSystem: (id: string) => request<Project>("POST", `/projects/${id}/design/system/approve`),
  addDesignRevision: (id: string, body: { request: string; selection: string[] }) => request<Project>("POST", `/projects/${id}/design/revisions`, body),
  removeDesignRevision: (id: string, revisionId: string) => request<Project>("DELETE", `/projects/${id}/design/revisions/${revisionId}`),

  // ---------- reference documents (imported PRDs, briefs and pictures) ----------
  /** One file as base64. A taken name is refused (409, data.code "name-taken") unless conflict says what to do. */
  addReference: (id: string, body: { name: string; data: string; conflict?: "replace" | "keep" }) =>
    request<ReferenceDoc>("POST", `/projects/${id}/references`, body),
  setReferenceCaption: (id: string, refId: string, caption: string) =>
    request<ReferenceDoc>("PATCH", `/projects/${id}/references/${refId}`, { caption }),
  removeReference: (id: string, refId: string) => request<{ ok: true }>("DELETE", `/projects/${id}/references/${refId}`),
};

/** Ekspor: the website as a zip, with the file name the server gives it ("Kafe Senja.zip"). */
export async function exportWebsite(id: string): Promise<{ name: string; blob: Blob }> {
  let res: Response;
  try {
    res = await fetch(`/api/projects/${id}/website/export.zip`, { headers: { "x-bwa-client": CLIENT_ID } });
  } catch {
    throw new ApiError("Server BWA tidak merespons.", 0, serverDownHint());
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || `HTTP ${res.status}`, res.status, data.hint);
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const name = encoded ? decodeURIComponent(encoded) : "website.zip";
  return { name, blob: await res.blob() };
}

export class AgentError extends Error {
  hint?: string;
  constructor(message: string, hint?: string) {
    super(message);
    this.hint = hint;
  }
}

/** POSTs to a streaming agent endpoint and resolves with the final result. */
export async function runAgent<T>(
  path: string,
  body: unknown,
  onEvent: (event: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-bwa-client": CLIENT_ID },
      body: JSON.stringify(body ?? {}),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new AgentError("Server BWA tidak merespons.", serverDownHint());
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new AgentError(data.error || `HTTP ${res.status}`, data.hint);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const event = JSON.parse(line) as AgentEvent;
      if (event.type === "done") return event.result as T;
      if (event.type === "error") throw new AgentError(event.message, event.hint);
      onEvent(event);
    }
  }
  throw new AgentError("Koneksi ke agent terputus sebelum selesai.", "Coba jalankan lagi.");
}
