// BWADesain's AI jobs: making the design system, proposing screens, making the ticked screens, revising, and reviewing.
// Like the website builder: a version first (so one step undoes the whole job), then the job through the user's own
// assistant (which works with the design_* tools), then how it ended. The canvas follows along live: every change the
// AI makes is announced (store.ts), and the job's status lines reach the screen while it works.
import type { DesignJobKind, DesignJobState, DesignRevision, DesignScreenPlan, DesignSelection, Project } from "../../shared/types.ts";
import { designReviewJob, designReviseJob, designScreensJob, designSystemJob, normalizeScreenList, screenListJob, type AuditNote, type DesignJob } from "../agents/design.ts";
import { chat, LlmError } from "../llm.ts";
import { referencesFor } from "../references/context.ts";
import { getSettings } from "../settings.ts";
import { getProject, mutateProject, pushActivity } from "../store.ts";
import { HttpError, newId, nowIso } from "../util.ts";
import { describeDesign } from "../../shared/design/describe.ts";
import { designView, saveDesignVersion } from "./store.ts";

/** A design job may take a while: a design system or several screens is many tool calls. */
const DESIGN_JOB_SEC = 20 * 60;

export interface JobRun {
  signal: AbortSignal;
  onStatus: (message: string) => void;
}

const active = new Map<string, { kind: DesignJobKind; report: (message: string) => void }>();

/** Status lines from the design tools while a job runs ("Menulis layar Beranda…"). */
export function reportDesign(id: string, message: string) {
  active.get(id)?.report(message);
}
export const designJobRunning = (id: string) => active.has(id);

function requireDesign(project: Project) {
  if (!project.design) throw new HttpError(404, "Proyek ini belum punya desain.");
  return project.design;
}
function requireIdle(id: string) {
  if (active.has(id)) throw new HttpError(409, "AI masih mengerjakan desain ini. Tunggu sampai selesai.");
}
/** 9router only answers with text, so it cannot use the design tools. Only an assistant connected over MCP can. */
function requireBrain() {
  if (getSettings().provider !== "mcp") {
    throw new LlmError("Mendesain dengan AI butuh asisten AI (Claude atau Codex) yang terhubung ke BWA.", "design_needs_mcp", "Buka Pengaturan, lalu pilih asisten AI sebagai otak BWA.");
  }
}

const LABEL: Record<DesignJobKind, string> = {
  system: "membuat sistem desain",
  proposal: "mengusulkan layar",
  screens: "membuat layar",
  revise: "merevisi desain",
  review: "meninjau desain",
};

/**
 * One AI job: a version first when it may change the design, then the job, then how it ended (lastJob). A failed job
 * leaves the design as it is; lastJob.beforeVersion lets the screen offer to undo what it did.
 */
async function runJob(id: string, kind: DesignJobKind, job: DesignJob, run: JobRun, source: string, opts: { tools: boolean; onDone?: (p: Project, text: string) => void }): Promise<Project> {
  requireBrain();
  requireIdle(id);
  requireDesign(getProject(id));
  const saved = opts.tools ? saveDesignVersion(id, `Sebelum AI ${LABEL[kind]}`, source).design : undefined;
  const before = saved?.versions.at(-1)?.n;
  const stepsBefore = saved ? { system: saved.system ?? null, proposal: saved.proposal ?? null } : undefined;
  active.set(id, { kind, report: run.onStatus });
  const ended = (p: Project, result: Pick<DesignJobState, "status" | "summary" | "error">) => {
    if (p.design) p.design.lastJob = { kind, at: nowIso(), beforeVersion: before, stepsBefore, ...result };
  };
  try {
    const answer = await chat({
      agent: "tasks",
      system: job.system,
      user: job.user,
      timeoutSec: DESIGN_JOB_SEC,
      signal: run.signal,
      onStatus: run.onStatus,
      ...(opts.tools ? { design: { projectId: id } } : {}),
      ...(job.references ? { references: { projectId: id } } : {}),
    });
    const text = answer.text.trim();
    const by = answer.model.replace(/^mcp:/, "");
    return mutateProject(id, source, (p) => {
      opts.onDone?.(p, text);
      ended(p, { status: "done", summary: kind === "proposal" ? undefined : text.slice(0, kind === "review" ? 2000 : 600) });
      pushActivity(p, by, `${LABEL[kind]}${kind === "proposal" ? "" : `: ${text.slice(0, 200)}`}`);
      return p;
    });
  } catch (err) {
    mutateProject(id, source, (p) => ended(p, { status: "failed", error: (err as Error).message }));
    throw err;
  } finally {
    active.delete(id);
  }
}

const summaryOf = (id: string) => describeDesign(designView(id).doc);
const referencesOf = async (id: string, run: JobRun) => (await referencesFor(getProject(id), "tasks", run, { images: true })).text;

/** Step 1: the design system (variables and components), for the user to approve. */
export async function runSystem(id: string, wishes: string, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const job = designSystemJob(getProject(id), { summary: summaryOf(id), wishes, references: await referencesOf(id, run) });
  return runJob(id, "system", job, run, source, {
    tools: true,
    onDone: (p) => {
      if (p.design) {
        p.design.system = "draft";
        p.design.proposal = null;
      }
    },
  });
}

/** The user agrees with the design system; screens come next. */
export function approveSystem(id: string, source: string): Project {
  return mutateProject(id, source, (p) => {
    requireDesign(p).system = "approved";
    return p;
  });
}

/** Step 2a: the screens the AI proposes (no change to the design). */
export async function runProposal(id: string, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const job = screenListJob(getProject(id), { summary: summaryOf(id), references: await referencesOf(id, run) });
  // Read before the project is changed, so an unreadable list fails the job instead of leaving a broken proposal.
  let list: DesignScreenPlan[] = [];
  return runJob(id, "proposal", job, run, source, {
    tools: false,
    onDone: (p, text) => {
      list = normalizeScreenList(text);
      if (p.design) p.design.proposal = list;
    },
  });
}

/** Step 2b: the screens the user ticked. */
export async function runScreens(id: string, raw: unknown, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const screens = (Array.isArray(raw) ? raw : [])
    .map((s) => ({ name: typeof s?.name === "string" ? s.name.trim().slice(0, 60) : "", purpose: typeof s?.purpose === "string" ? s.purpose.trim().slice(0, 200) : "" }))
    .filter((s) => s.name)
    .slice(0, 20);
  if (!screens.length) throw new HttpError(400, "Centang paling sedikit satu layar untuk dibuat.");
  const job = designScreensJob(getProject(id), { summary: summaryOf(id), screens, references: await referencesOf(id, run) });
  return runJob(id, "screens", job, run, source, {
    tools: true,
    onDone: (p) => {
      if (p.design) p.design.proposal = null;
    },
  });
}

// ---------- requests from the command bar ----------

/** The layers the user had selected, checked against the design: only ones that exist, named as they are now. */
function readSelection(id: string, raw: unknown): DesignSelection[] {
  const doc = designView(id).doc;
  const ids = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string").slice(0, 10);
  return ids
    .filter((n) => doc.nodes[n] && doc.nodes[n].type !== "page")
    .map((n) => {
      let screen = doc.nodes[n];
      while (doc.nodes[screen.parent ?? ""] && doc.nodes[screen.parent!].type !== "page") screen = doc.nodes[screen.parent!];
      return { id: n, name: doc.nodes[n].name, type: doc.nodes[n].type, screen: screen.name };
    });
}
function readRequest(raw: unknown): string {
  const request = typeof raw === "string" ? raw.trim().slice(0, 2000) : "";
  if (!request) throw new HttpError(400, "Tulis dulu apa yang mau diubah.");
  return request;
}

/** Tambah ke daftar: { request, selection: [ids] }. */
export function addRevision(id: string, body: Record<string, unknown>, source: string): Project {
  const request = readRequest(body.request);
  const selection = readSelection(id, body.selection);
  return mutateProject(id, source, (p) => {
    const design = requireDesign(p);
    design.revisions = [...(design.revisions ?? []), { id: newId("r", 4), request, selection, createdAt: nowIso() }];
    return p;
  });
}

export function removeRevision(id: string, revisionId: string, source: string): Project {
  return mutateProject(id, source, (p) => {
    const design = requireDesign(p);
    design.revisions = (design.revisions ?? []).filter((r) => r.id !== revisionId);
    return p;
  });
}

export interface RevisionPick {
  revisions: DesignRevision[];
  fromList: boolean;
}

/** Kirim sekarang ({ request, selection }) or Kirim semua ({ queue: true }). Checked before the job's stream starts. */
export function pickRevisions(id: string, body: Record<string, unknown>): RevisionPick {
  const design = requireDesign(getProject(id));
  if (body.queue === true) {
    if (!design.revisions?.length) throw new HttpError(400, "Daftar permintaan masih kosong.");
    return { revisions: [...design.revisions], fromList: true };
  }
  return { revisions: [{ id: newId("r", 4), request: readRequest(body.request), selection: readSelection(id, body.selection), createdAt: nowIso() }], fromList: false };
}

export async function runRevise(id: string, pick: RevisionPick, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const sent = new Set(pick.revisions.map((r) => r.id));
  const job = designReviseJob(getProject(id), { summary: summaryOf(id), requests: pick.revisions, references: await referencesOf(id, run) });
  return runJob(id, "revise", job, run, source, {
    tools: true,
    onDone: (p) => {
      if (pick.fromList && p.design) p.design.revisions = (p.design.revisions ?? []).filter((r) => !sent.has(r.id));
    },
  });
}

/** Tinjau dengan AI: the canvas's own findings (it measured the sizes), then the AI's review. */
export async function runReview(id: string, raw: unknown, run: JobRun, source: string): Promise<Project> {
  requireBrain();
  const findings: AuditNote[] = (Array.isArray(raw) ? raw : []).slice(0, 60).map((f) => ({
    rule: String(f?.rule ?? "").slice(0, 20),
    nodeId: String(f?.nodeId ?? "").slice(0, 40),
    message: String(f?.message ?? "").slice(0, 300),
  }));
  const job = designReviewJob(getProject(id), { summary: summaryOf(id), findings });
  return runJob(id, "review", job, run, source, { tools: true });
}
