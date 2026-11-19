// The MCP brain: instead of calling 9router, the agents queue their prompt here and a standby
// MCP client (Claude Code, Codex, …) answers it with its own model. The client long-polls
// wait_for_brain_job through the bridge, thinks, and posts the answer with submit_brain_result.
// Once Agent 3 has split the tasks, the same poll delivers a handover: the session leaves brain
// mode and becomes the project's coding agent.
// Everything lives in memory: a restart drops queued jobs and the waiting run fails with a clear message.

import { randomBytes } from "node:crypto";
import { agentLabel } from "../shared/setupGuide.ts";
import type { AgentKey, BrainWorker } from "../shared/types.ts";
import { REFERENCE_TOOLS } from "../shared/referenceTools.ts";
import { DESIGN_TOOLS } from "../shared/designTools.ts";
import { WEBSITE_TOOLS } from "../shared/websiteTools.ts";
import { LlmError, type ChatOptions, type ChatResult } from "./llm.ts";
import { HttpError } from "./util.ts";

/** A worker that polled within this window counts as standby: the time between two polls. Tests shorten it. */
const ONLINE_MS = Number(process.env.BWA_BRAIN_ONLINE_MS) || 90_000;
/** How long a queued job waits when no agent is standby at all, before the run fails with instructions. */
const NO_WORKER_GRACE_MS = 45_000;
/** A handover nobody picked up is stale after this; it must not surprise a brain session opened much later. */
const HANDOVER_TTL_MS = 10 * 60_000;
/**
 * Upper bound for one long-poll. Each empty answer costs the user a model turn, so longer is cheaper, but it must stay
 * inside what clients allow: Claude Code moves an MCP call to the background after two minutes, and Codex gives up after
 * its tool_timeout_sec, which BWA raises when it connects Codex. Clients connected by hand keep a shorter wait of their own.
 */
export const MAX_WAIT_SEC = 110;

const ROLE: Record<AgentKey, string> = {
  idea: "Agent 1 · Idea Developer",
  topology: "Agent 2 · Feature Architect",
  tasks: "Agent 3 · Task planner and PRD writer",
};

interface Job {
  id: string;
  agent: AgentKey;
  system: string;
  user: string;
  /** set for website jobs, which may use the website_* tools of this project */
  website?: { projectId: string };
  /** set for design jobs, which may use the design_* tools of this project */
  design?: { projectId: string };
  /** set when INPUT lists reference documents, which may be read with the reference tools */
  references?: { projectId: string };
  claimedBy: string | null;
  onClaim: (worker: string) => void;
  settle: (result: { text: string; by: string } | LlmError) => void;
}

interface Handover {
  projectId: string;
  /** the session that answered Agent 3, i.e. the one sitting in this project's repository */
  preferred: string | null;
  markdown: string;
  expiresAt: number;
  onDelivered: (worker: string) => void;
}

/** What one wait_for_brain_job call returns: a job to answer, or the end of brain mode. */
export interface BrainDelivery {
  kind: "job" | "handover";
  id: string;
  markdown: string;
}

interface Waiter {
  worker: string;
  give: (delivery: BrainDelivery | null) => void;
}

const pending: Job[] = [];
const claimed = new Map<string, Job>();
const handovers: Handover[] = [];
const waiters: Waiter[] = [];
const lastSeen = new Map<string, number>();
const lastAnswered = new Map<AgentKey, string>();

const touch = (worker: string) => lastSeen.set(worker, Date.now());

export function standbyWorkers(): BrainWorker[] {
  const now = Date.now();
  const busy = new Map<string, number>();
  for (const job of claimed.values()) if (job.claimedBy) busy.set(job.claimedBy, (busy.get(job.claimedBy) ?? 0) + 1);
  // A worker blocked in a long poll has said nothing for a while, but it is still there.
  const waiting = new Set(waiters.map((w) => w.worker));
  return [...lastSeen.entries()]
    .filter(([name, at]) => busy.has(name) || waiting.has(name) || now - at < ONLINE_MS)
    .sort((a, b) => b[1] - a[1])
    .map(([name, at]) => ({ name, lastSeen: new Date(at).toISOString(), busy: busy.get(name) ?? 0 }));
}

export const pendingCount = () => pending.length;

/**
 * What a job may touch. Most jobs are answered from the text alone. A website job writes files, but only through
 * BWA's website_* tools, which reach nothing but that project's website folder.
 */
function toolRule(job: Job): string[] {
  const readRefs = job.references
    ? [
        `- INPUT lists the user's reference documents. When you need more of one than INPUT gives, read it with ` +
          `${REFERENCE_TOOLS.join(" or ")}, with project_id "${job.references.projectId}".`,
      ]
    : [];
  if (job.design) {
    return [
      `- This is a design job: work in the project's BWADesain design with BWA's design_* tools (${DESIGN_TOOLS.join(", ")}), with project_id "${job.design.projectId}".`,
      ...readRefs,
      "- Use no other tools for this job: not your own file tools, not commands. When the work is done, submit a short summary as `output`.",
    ];
  }
  if (!job.website) {
    return [
      "- Produce exactly what SYSTEM asks for (usually one JSON object: no markdown fences, no commentary).",
      ...readRefs,
      job.references
        ? "- Apart from those, do not read or edit files, run commands, or call other tools for this job."
        : "- Everything you need is below. Do not read or edit files, run commands, or call other tools for this job.",
    ];
  }
  return [
    `- This is a website job: write the files with BWA's website_* tools (${WEBSITE_TOOLS.join(", ")}), with project_id "${job.website.projectId}".`,
    ...readRefs,
    "- Use no other tools for this job: not your own file tools, not commands. When the site is done, submit a short summary as `output`.",
  ];
}

function claim(job: Job, worker: string): BrainDelivery {
  job.claimedBy = worker;
  claimed.set(job.id, job);
  job.onClaim(worker);
  const markdown = [
    `# BWA brain job ${job.id} · ${job.website ? "Pembuat Website" : job.design ? "Perancang Desain" : ROLE[job.agent]}`,
    "You are the AI model behind BWA for this job. Read SYSTEM and INPUT below, then call `submit_brain_result` " +
      `with job_id "${job.id}" and your complete answer as \`output\`.`,
    ...toolRule(job),
    "- If you truly cannot answer, call `fail_brain_job` with the reason instead.",
    "- After submitting, call `wait_for_brain_job` again for the next job.",
    "",
    "## SYSTEM",
    job.system,
    "",
    "## INPUT",
    job.user,
  ].join("\n");
  return { kind: "job", id: job.id, markdown };
}

/** May `worker` take this handover? Its preferred session gets it, unless that session is gone. */
function eligible(h: Handover, worker: string): boolean {
  if (!h.preferred || h.preferred === worker) return true;
  return !standbyWorkers().some((w) => w.name === h.preferred);
}

function deliverHandover(h: Handover, worker: string): BrainDelivery {
  const i = handovers.indexOf(h);
  if (i >= 0) handovers.splice(i, 1);
  // The session leaves brain mode now: stop counting it as standby, so new jobs fail fast instead of waiting for it.
  lastSeen.delete(worker);
  h.onDelivered(worker);
  return { kind: "handover", id: `handover-${h.projectId}`, markdown: h.markdown };
}

function nextHandover(worker: string): Handover | undefined {
  const now = Date.now();
  for (let i = handovers.length - 1; i >= 0; i--) if (handovers[i].expiresAt < now) handovers.splice(i, 1);
  return handovers.find((h) => eligible(h, worker));
}

/** Long-poll: resolves with the next job (already claimed by `worker`) or handover, or null after `waitSec`. */
export function waitForJob(worker: string, waitSec: number, signal?: AbortSignal): Promise<BrainDelivery | null> {
  touch(worker);
  // Answer queued jobs before leaving brain mode, so a handover never strands work.
  const next = pending.shift();
  if (next) return Promise.resolve(claim(next, worker));
  const handover = nextHandover(worker);
  if (handover) return Promise.resolve(deliverHandover(handover, worker));

  return new Promise((resolve) => {
    const waiter: Waiter = {
      worker,
      give: (delivery) => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        const i = waiters.indexOf(waiter);
        if (i >= 0) waiters.splice(i, 1);
        if (delivery?.kind !== "handover") touch(worker);
        resolve(delivery);
      },
    };
    const timer = setTimeout(() => waiter.give(null), Math.min(waitSec, MAX_WAIT_SEC) * 1000);
    // The bridge gave up on this request: never hand anything to a caller that is gone.
    const onAbort = () => waiter.give(null);
    signal?.addEventListener("abort", onAbort, { once: true });
    waiters.push(waiter);
  });
}

function findClaimed(worker: string, jobId: string): Job {
  touch(worker);
  const job = claimed.get(jobId);
  if (!job) {
    throw new HttpError(
      404,
      `Job ${jobId} sudah tidak menunggu jawaban.`,
      "Job itu sudah dijawab, dibatalkan pengguna, atau kedaluwarsa. Panggil wait_for_brain_job untuk job berikutnya.",
    );
  }
  return job;
}

export function submitJob(worker: string, jobId: string, output: string) {
  if (!output.trim()) throw new HttpError(400, "Output kosong.", "Kirim jawaban lengkap sesuai instruksi SYSTEM pada job.");
  const job = findClaimed(worker, jobId);
  // Website and design jobs say nothing about which session sits in the project's repository, so they leave the handover alone.
  if (!job.website && !job.design) lastAnswered.set(job.agent, worker);
  job.settle({ text: output, by: worker });
}

export function failJob(worker: string, jobId: string, reason: string) {
  findClaimed(worker, jobId).settle(
    new LlmError(`${agentLabel(worker)} tidak bisa menjawab: ${reason || "tanpa alasan"}`, "brain_failed", "Coba jalankan lagi."),
  );
}

/**
 * Ends brain mode for the session that answered Agent 3: its next wait_for_brain_job (or the one it is
 * blocked in right now) returns `markdown`. One handover per project; a newer one replaces the older.
 */
export function queueHandover(projectId: string, markdown: string, onDelivered: (worker: string) => void) {
  for (let i = handovers.length - 1; i >= 0; i--) if (handovers[i].projectId === projectId) handovers.splice(i, 1);
  const h: Handover = {
    projectId,
    preferred: lastAnswered.get("tasks") ?? null,
    markdown,
    expiresAt: Date.now() + HANDOVER_TTL_MS,
    onDelivered,
  };
  const waiter = waiters.find((w) => eligible(h, w.worker));
  if (waiter) waiter.give(deliverHandover(h, waiter.worker));
  else handovers.push(h);
}

export const CONNECT_HINT =
  'Klik "Hubungkan asisten AI" lalu ikuti langkahnya. Kalau sudah pernah, cukup buka percakapan baru dan ketik /bwa (Claude) atau $bwa (Codex).';

/** chat() for provider "mcp": queues the prompt and resolves when a standby agent answers it. */
export function chatViaBrain(opts: ChatOptions, timeoutSec: number): Promise<ChatResult> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(new LlmError("Dibatalkan.", "aborted"));

    let settled = false;
    let thinking: ReturnType<typeof setTimeout> | undefined;
    let lonelySince: number | null = null;

    const job: Job = {
      id: `b${randomBytes(3).toString("hex")}`,
      agent: opts.agent,
      system: opts.system,
      user: opts.user,
      website: opts.website,
      design: opts.design,
      references: opts.references,
      claimedBy: null,
      onClaim: (worker) => {
        opts.onStatus?.(`${agentLabel(worker)} sedang mengerjakan permintaanmu…`);
        // Time spent queued behind other jobs does not count: the limit applies to answering.
        thinking = setTimeout(
          () =>
            job.settle(
              new LlmError(
                `${agentLabel(worker)} belum mengirim jawaban setelah ${timeoutSec} detik.`,
                "brain_timeout",
                "Pastikan percakapannya masih terbuka, lalu coba lagi. Kalau sering terjadi, naikkan Timeout di Pengaturan.",
              ),
            ),
          timeoutSec * 1000,
        );
      },
      settle: (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(thinking);
        clearInterval(watch);
        opts.signal?.removeEventListener("abort", onAbort);
        const i = pending.indexOf(job);
        if (i >= 0) pending.splice(i, 1);
        claimed.delete(job.id);
        if (result instanceof LlmError) reject(result);
        else resolve({ text: result.text, finishReason: "stop", model: `mcp:${result.by}` });
      },
    };

    // While unclaimed, fail only when no agent has been standby for the whole grace period.
    const watch = setInterval(() => {
      if (job.claimedBy) return;
      if (standbyWorkers().length > 0) {
        lonelySince = null;
        return;
      }
      lonelySince ??= Date.now();
      if (Date.now() - lonelySince >= NO_WORKER_GRACE_MS) {
        job.settle(new LlmError("Asisten AI belum terhubung.", "no_worker", CONNECT_HINT));
      }
    }, 2_000);
    const onAbort = () => job.settle(new LlmError("Dibatalkan.", "aborted"));
    opts.signal?.addEventListener("abort", onAbort, { once: true });

    const standby = standbyWorkers();
    opts.onStatus?.(
      standby.length
        ? `Permintaan dikirim ke ${standby.map((w) => agentLabel(w.name)).join(", ")}.`
        : "Menunggu asisten AI. Buka percakapan baru dan ketik /bwa (Claude) atau $bwa (Codex).",
    );

    const waiter = waiters.shift();
    if (waiter) waiter.give(claim(job, waiter.worker));
    else pending.push(job);
  });
}
