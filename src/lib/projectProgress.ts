import type { ProjectSummary } from "../../shared/types";

export type ProgressStepState = "done" | "current" | "todo";

export interface ProjectProgress {
  /** Share of tasks done, rounded down so 100 only ever means all of them. Null while there are no tasks. */
  percent: number | null;
  /** The road a project travels. Exactly one step is current, and it is the last one once the project is finished. */
  steps: { label: string; state: ProgressStepState }[];
}

type ProgressInput = Pick<ProjectSummary, "stage" | "taskStrip"> & Partial<Pick<ProjectSummary, "website" | "hasTopology">>;

export function projectProgress({ stage, taskStrip, website, hasTopology = true }: ProgressInput): ProjectProgress {
  const total = taskStrip.length;
  const done = taskStrip.filter((status) => status === "done").length;
  const percent = total > 0 ? Math.floor((done / total) * 100) : null;

  // The Website path ends once the site has a front page. The quick path skipped Topologi, so it is not shown.
  if (stage === "website") {
    const labels = hasTopology ? ["Ide", "Topologi", "Website", "Selesai"] : ["Ide", "Website", "Selesai"];
    const reached = website === "built" ? labels.length - 1 : labels.length - 2;
    return { percent, steps: labels.map((label, i) => ({ label, state: i < reached ? "done" : i === reached ? "current" : "todo" })) };
  }

  // A PRD is the end of its path. Tasks are the end of theirs only once every one of them is done.
  const finished = stage === "prd" || (stage === "tasks" && total > 0 && done === total);
  const reached = finished ? 3 : stage === "idea" ? 0 : stage === "topology" ? 1 : 2;

  return {
    percent,
    steps: ["Ide", "Topologi", stage === "prd" ? "PRD" : "Task", "Selesai"].map((label, i) => ({
      label,
      state: i < reached ? "done" : i === reached ? "current" : "todo",
    })),
  };
}
