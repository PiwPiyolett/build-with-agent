// Shared data model used by the server, the web UI, and (as JSON) the agent bridge.

export type Stage = "idea" | "topology" | "design" | "tasks" | "prd" | "website";

// ---------- Agent 1: idea exploration ----------

export interface IdeaOption {
  id: string;
  label: string;
  detail?: string;
  custom?: boolean;
}

export interface IdeaDimension {
  id: string;
  label: string;
  question: string;
  multi: boolean;
  options: IdeaOption[];
}

export interface IdeaDirection {
  id: string;
  title: string;
  pitch: string;
  why?: string;
  custom?: boolean;
}

export interface IdeaExploration {
  title: string;
  tagline: string;
  summary: string;
  problem: string;
  directions: IdeaDirection[];
  dimensions: IdeaDimension[];
}

export interface Selections {
  directionId: string | null;
  /** dimensionId -> selected option ids */
  choices: Record<string, string[]>;
  notes: string;
}

export interface Brief {
  name: string;
  oneLiner: string;
  problem: string;
  solution: string;
  targetUsers: string[];
  platforms: string[];
  coreValue: string;
  keyCapabilities: string[];
  monetization: string;
  techStack: string[];
  mvpScope: string;
  constraints: string[];
}

// ---------- Agent 2: feature topology ----------

export type NodeKind = "product" | "module" | "feature" | "integration";
export type Priority = "must" | "should" | "could";

export interface TopoNode {
  id: string;
  label: string;
  kind: NodeKind;
  description: string;
  parentId: string | null;
  priority: Priority;
  /** 1 (trivial) .. 5 (very complex) */
  complexity: number;
  x?: number;
  y?: number;
}

/** Cross-dependency: `source` must exist before `target` can work. */
export interface TopoLink {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export interface Topology {
  nodes: TopoNode[];
  links: TopoLink[];
  direction: "LR" | "TB";
  /** true once the user has dragged nodes; auto layout then only runs on request */
  manualLayout: boolean;
}

// ---------- Agent 3: tasks ----------

export type TaskStatus = "todo" | "in_progress" | "blocked" | "done";
export type TaskPriority = "high" | "medium" | "low";

export type TaskLogKind =
  | "create"
  | "claim"
  | "note"
  | "complete"
  | "block"
  | "release"
  | "reopen"
  | "edit";

export interface TaskLogEntry {
  at: string;
  by: string;
  kind: TaskLogKind;
  text?: string;
}

export interface TaskCompletion {
  summary: string;
  files: string[];
  by: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  phaseId: string | null;
  featureIds: string[];
  type: string;
  priority: TaskPriority;
  estimate: string;
  dependsOn: string[];
  acceptance: string[];
  agentHint: string;
  /** the BWADesain screens this task builds (Agent 3 links them when the project has a design) */
  screens?: { id: string; name: string }[];
  status: TaskStatus;
  assignee: string | null;
  claimedAt: string | null;
  completedAt: string | null;
  completion: TaskCompletion | null;
  log: TaskLogEntry[];
  order: number;
}

export interface Phase {
  id: string;
  name: string;
  goal: string;
}

export interface ActivityEntry {
  at: string;
  by: string;
  text: string;
  taskId?: string;
}

// ---------- Agent 3, PRD mode: a shareable Product Requirements Document ----------

export interface PrdDoc {
  markdown: string;
  generatedAt: string;
  updatedAt: string;
  /** true once the user edited the generated text */
  edited: boolean;
  model: string;
}

// ---------- Website path: a static site the user's AI writes into one folder ----------

/** A copy of the website taken before a change. Restoring it brings the folder back to how it was then. */
export interface WebsiteVersion {
  /** counts up and is never reused, so a number always means the same copy */
  n: number;
  at: string;
  /** what was about to change, e.g. "Sebelum perubahan oleh claude-code" */
  label: string;
  fileCount: number;
}

/** An element picked in the preview, as the AI gets it with a revision request. */
export interface WebsiteElement {
  file: string;
  /** data-bwa-i in the source; null when the page's JavaScript made the element */
  index: number | null;
  selector: string;
  tag: string;
  /** the element's HTML without BWA's markers, cut at about 1200 characters */
  html: string;
  text: string;
}

/** One change the user asked for, sent now or waiting in the list. */
export interface WebsiteRevision {
  id: string;
  request: string;
  /** the element it is about, or null for the whole site */
  element: WebsiteElement | null;
  createdAt: string;
}

/** Who to credit for a downloaded Openverse photo. BWA writes it into the footer of every page that shows the photo. */
export interface PhotoCredit {
  /** where the photo was saved, e.g. gambar/kopi.jpg */
  file: string;
  title: string;
  creator: string;
  creatorUrl: string;
  /** e.g. "CC BY-SA 2.0" */
  license: string;
  licenseUrl: string;
  /** the photo's page where it is hosted */
  sourceUrl: string;
}

/** A file in the website folder that BWA manages. */
export interface WebsiteFile {
  /** relative to the website folder, with forward slashes */
  path: string;
  size: number;
  /** text = the AI reads and writes it; image and font = only added through BWA's picture tools */
  kind: "text" | "image" | "font";
}

/** What the Website screen loads: the state, the files, and where the preview is. */
export interface WebsiteView {
  website: WebsiteState | null;
  files: WebsiteFile[];
  /** the folder was moved or deleted outside BWA */
  folderMissing: boolean;
  /** http://p-<id>.localhost:<port>/, or null while the preview server is not running */
  previewUrl: string | null;
  /** an AI job working on this website right now. Kept in memory only, so a restart never leaves a site locked. */
  job: { kind: WebsiteJobKind; since: string } | null;
}

/** build = Bangun website or Bangun ulang; revise = one request or the whole list */
export type WebsiteJobKind = "build" | "revise";

/** How the last AI job ended, for the summary on the Website screen and the offer to undo a failed one. */
export interface WebsiteJobResult {
  kind: WebsiteJobKind;
  status: "done" | "failed";
  /** the assistant's own summary, when it finished */
  summary?: string;
  error?: string;
  at: string;
  /** the copy taken just before the job: restoring it undoes everything the job did */
  beforeVersion: number;
}

export interface WebsiteState {
  /** the one folder BWA's file tools may touch, e.g. C:\Users\…\Documents\BWA\Toko Kue Bu Sari */
  folder: string;
  createdAt: string;
  /** oldest first; at most 20 */
  versions: WebsiteVersion[];
  /** when a file was last changed through BWA. A change after a quiet gap is a new step in the history. */
  lastChangeAt: string | null;
  /** who made that change ("pengguna" or the agent's name). A change by someone else is always a new step. */
  lastChangeBy: string | null;
  lastJob: WebsiteJobResult | null;
  /** requests waiting in the list ("Tambah ke daftar"), oldest first */
  revisions: WebsiteRevision[];
  /** Openverse photos saved in the folder, with who to credit */
  credits: PhotoCredit[];
}

// ---------- reference documents (imported PRDs, briefs and pictures) ----------

/** A document or picture the user imported as a reference. Its files live in DATA_DIR/references/<project id>/. */
export interface ReferenceDoc {
  id: string;
  /** the file name as the user knows it, e.g. "PRD Toko Kue.docx" */
  name: string;
  kind: "text" | "image";
  /** for pictures: image/png, image/jpeg or image/webp */
  mime?: string;
  /** bytes of the original file */
  size: number;
  addedAt: string;
  /** length of the text read from it; 0 for a picture */
  chars: number;
  /** a one-time summary for a very long document, made for the agents (null until made) */
  summary: string | null;
  /** for pictures: the user's short description, for assistants that cannot see pictures */
  caption: string;
}

// ---------- BWADesain ----------

/** Which path the design belongs to: inside the website folder, the app path's folder, or a design on its own. */
export type DesignKind = "website" | "app" | "solo";

export interface DesignVersion {
  n: number;
  at: string;
  label: string;
}

export interface DesignState {
  /** the desain folder itself (desain.json and gambar/), e.g. C:\Users\…\Documents\BWA\Kasir\desain */
  folder: string;
  kind: DesignKind;
  createdAt: string;
  /** copies in BWA's data folder, oldest first; at most 20 */
  versions: DesignVersion[];
  /** how the last AI job ended (the screen shows its summary, or offers to undo it) */
  lastJob?: DesignJobState | null;
  /** requests waiting in the list ("Tambah ke daftar"), sent together with "Kirim semua" */
  revisions?: DesignRevision[];
  /** making a design with AI, step 1: "draft" once the AI made the design system, "approved" once the user agreed */
  system?: "draft" | "approved" | null;
  /** step 2: the screens the AI proposed, for the user to tick (null when there is no proposal waiting) */
  proposal?: DesignScreenPlan[] | null;
}

export type DesignJobKind = "system" | "proposal" | "screens" | "revise" | "review";
export interface DesignJobState {
  kind: DesignJobKind;
  at: string;
  status: "done" | "failed";
  /** the AI's summary (for a review: its findings) */
  summary?: string;
  error?: string;
  /** the version saved just before the job, so it can be undone in one step */
  beforeVersion?: number;
  /** where the assistant's two steps stood before the job; Batalkan puts them back with the design */
  stepsBefore?: { system: DesignState["system"]; proposal: DesignScreenPlan[] | null };
  /** set once Batalkan restored beforeVersion: the job's work is gone, so nothing offers to undo it again */
  undone?: boolean;
}
export interface DesignScreenPlan {
  name: string;
  purpose: string;
}
/** A layer the user had selected when writing a request to the AI. */
export interface DesignSelection {
  id: string;
  name: string;
  type: string;
  /** the screen it is on */
  screen: string;
}
export interface DesignRevision {
  id: string;
  request: string;
  selection: DesignSelection[];
  createdAt: string;
}

/** What the design screen gets from BWA: the design, its document, and what Ctrl+Z and Ctrl+Y would do. */
export interface DesignView {
  design: DesignState;
  doc: import("./design/model.ts").DesignDocument;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string;
  redoLabel: string;
}

/** The six things a PRD or brief should say, checked by the import assessor. */
export type ChecklistKey = "problem" | "users" | "features" | "screens" | "tech" | "constraints";

export interface ChecklistItem {
  key: ChecklistKey;
  /** true when the documents say enough about it */
  present: boolean;
  /** what the documents say, or what is missing, in a few words */
  note: string;
}

/** Where an imported project starts: Ide, Topologi (brief made from the documents), or the choice of path (brief and topology made). */
export type StartPoint = "idea" | "topology" | "path";

export interface ImportAssessment {
  /** always the six keys, in the order of ChecklistKey */
  checklist: ChecklistItem[];
  /** the assessor's proposal, never further than its own checklist allows */
  start: StartPoint;
  reason: string;
  at: string;
  /** the start point the user picked, once they picked one */
  chosen: StartPoint | null;
}

export interface Project {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
  stage: Stage;
  idea: IdeaExploration | null;
  selections: Selections;
  brief: Brief | null;
  topology: Topology | null;
  phases: Phase[];
  tasks: Task[];
  prd: PrdDoc | null;
  website: WebsiteState | null;
  /** imported reference documents and pictures, oldest first; at most 20 */
  references: ReferenceDoc[];
  /** how complete the imported documents are and where to start; null until they are assessed */
  assessment: ImportAssessment | null;
  /** the BWADesain design of this project; null until one is made */
  design: DesignState | null;
  activity: ActivityEntry[];
}

export type TaskCounts = Record<TaskStatus, number>;

export interface ProjectSummary {
  id: string;
  name: string;
  prompt: string;
  stage: Stage;
  createdAt: string;
  updatedAt: string;
  taskCounts: TaskCounts;
  /** task statuses in plan order, for the LED strip */
  taskStrip: TaskStatus[];
  /** none = no website yet; empty = its folder has no index.html; built = it has a front page */
  website: "none" | "empty" | "built";
  /** false on the quick path (Ide straight to Website), so Riwayat leaves the Topologi step out */
  hasTopology: boolean;
  /** the kind of BWADesain design the project has, for its Desain step on Riwayat */
  design: DesignKind | "none";
}

// ---------- AI brain settings (9router or an MCP agent) ----------

export type AgentKey = "idea" | "topology" | "tasks";

/** "9router" = OpenAI-compatible HTTP; "mcp" = a standby MCP client (Claude Code, Codex) answers queued jobs */
export type BrainProvider = "9router" | "mcp";

/** mcp mode: once Agent 3 has split the tasks, the brain session reports and waits, or starts coding right away */
export type HandoverMode = "wait" | "auto";

export interface PublicSettings {
  /** false in the public build: MCP agents are the only brain and 9router stays out of the UI */
  routerEnabled: boolean;
  provider: BrainProvider;
  handover: HandoverMode;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyPreview: string;
  model: string;
  agentModels: Record<AgentKey, string>;
  temperature: number;
  maxTokens: number;
  timeoutSec: number;
  /** where new website folders go; "" = websiteRootDefault */
  websiteRoot: string;
  /** Documents\BWA on this computer */
  websiteRootDefault: string;
}

/** "Sambungkan otomatis": whether BWA is registered as an MCP server in a coding agent on this machine. */
export interface AgentConnection {
  agent: "claude" | "codex";
  /** the agent (CLI or config folder) was found on this machine */
  found: boolean;
  /** Claude only: the desktop app is installed, even if its copy of Claude Code is not there yet */
  appFound?: boolean;
  /** how the agent is installed: inside the desktop app, or as a terminal program */
  via?: "app" | "cli";
  /**
   * true or false when the agent can tell; null when it cannot be known from outside.
   * The Claude desktop app keeps its own login, so `claude auth status` says logged out even when it is signed in.
   */
  signedIn?: boolean | null;
  /** outdated = registered, but pointing at another BWA install or bridge path */
  state: "connected" | "outdated" | "disconnected";
  /** where BWA looked: the claude executable, or Codex's config.toml */
  detail: string;
  /** Claude Code only: the /bwa command is installed and current */
  skill?: boolean;
  /** what "Sambungkan" will change, shown before the user agrees */
  changes: string[];
  message?: string;
}

/** An MCP client that recently long-polled for brain jobs. */
export interface BrainWorker {
  name: string;
  lastSeen: string;
  /** jobs it claimed and has not answered yet */
  busy: number;
}

export interface RouterStatus {
  provider: BrainProvider;
  /**
   * 9router: ok = /v1 answers; off = not running; stalled = running but /v1 hangs; auth = key rejected.
   * mcp: ok = at least one agent is standby; off = none.
   */
  state: "ok" | "off" | "stalled" | "auth" | "error";
  reachable: boolean;
  configured: boolean;
  /** 9router model id, or the standby agent names in mcp mode */
  model: string;
  modelCount: number;
  /** mcp mode only */
  workers?: BrainWorker[];
  /** mcp mode only: jobs waiting for an agent */
  pending?: number;
  error?: string;
  hint?: string;
}

// ---------- streaming agent events (NDJSON) ----------

export type AgentEvent =
  | { type: "status"; message: string }
  | { type: "progress"; chars: number; reasoningChars: number }
  | { type: "done"; result: unknown }
  | { type: "error"; message: string; hint?: string };
