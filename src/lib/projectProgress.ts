import type { ProjectSummary } from "../../shared/types";

export type ProgressStepState = "done" | "current" | "todo";

export interface ProjectProgress {
  /** Share of tasks done, rounded down so 100 only ever means all of them. Null while there are no tasks. */
  percent: number | null;
  /** The road a project travels. Exactly one step is current, and it is the last one once the project is finished. */
  steps: { label: string; state: ProgressStepState }[];
}

type ProgressInput = Pick<ProjectSummary, "stage" | "taskStrip"> & Partial<Pick<ProjectSummary, "website" | "hasTopology" | "design">>;

export function projectProgress({ stage, taskStrip, website, hasTopology = true, design = "none" }: ProgressInput): ProjectProgress {
  const total = taskStrip.length;
  const done = taskStrip.filter((status) => status === "done").length;
  const percent = total > 0 ? Math.floor((done / total) * 100) : null;
  const road = (labels: string[], reached: number): ProjectProgress => ({
    percent,
    steps: labels.map((label, i) => ({ label, state: i < reached ? "done" : i === reached ? "current" : "todo" })),
  });

  // A design on its own (Mulai dari desain, or an opened .bwadesain): the design is the whole project.
  if (design === "solo") return road(["Desain"], 0);
  // BWADesain is an optional step just before what it feeds, Task or Website. The PRD path never has one.
  const desain = design !== "none" && stage !== "prd" ? ["Desain"] : [];

  // The Website path ends once the site has a front page. The quick path skipped Topologi, so it is not shown.
  if (stage === "website" || (stage === "design" && design === "website")) {
    const labels = ["Ide", ...(hasTopology ? ["Peta fitur"] : []), ...desain, "Website", "Selesai"];
    const reached = stage === "design" ? labels.indexOf("Desain") : website === "built" ? labels.length - 1 : labels.length - 2;
    return road(labels, reached);
  }

  // A PRD is the end of its path. Tasks are the end of theirs only once every one of them is done.
  const finished = stage === "prd" || (stage === "tasks" && total > 0 && done === total);
  const labels = ["Ide", "Peta fitur", ...desain, stage === "prd" ? "PRD" : "Task", "Selesai"];
  const reached = finished ? labels.length - 1 : stage === "idea" ? 0 : stage === "topology" ? 1 : stage === "design" ? labels.indexOf("Desain") : labels.length - 2;
  return road(labels, reached);
}
