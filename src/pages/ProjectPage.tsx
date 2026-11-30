import { lazy, Suspense, useMemo, useState } from "react";
import { ChevronLeft, Paperclip } from "lucide-react";
import type { Project, Stage } from "../../shared/types";
import { AgentRunOverlay, useAgentRun } from "../components/AgentRun";
import { Glow } from "../components/Glow";
import { ReferencesPanel } from "../components/ReferencesPanel";
import { Capsule, TopBar, type CapsuleItem } from "../components/TopBar";
import { projectHref } from "../lib/router";
import { useProject } from "../lib/useProject";
import { IdeaStage } from "./IdeaStage";
import { PrdStage } from "./PrdStage";
import { TasksStage } from "./TasksStage";
import { TopologyStage } from "./TopologyStage";
import { WebsiteStage } from "./WebsiteStage";

/** Loaded on its own: it brings Lucide's whole icon set for icon layers, which no other screen needs. */
const DesignStage = lazy(() => import("../design/DesignStage"));

export function ProjectPage({ id, stage }: { id: string; stage: Stage | null }) {
  const { project, setProject, error, remote } = useProject(id);
  const runner = useAgentRun();
  const [refsOpen, setRefsOpen] = useState(false);

  if (!project) {
    return (
      <div className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-[118px] sm:px-6">
        <TopBar />
        {error ? (
          <div>
            <p className="text-[15px] text-ink">{error}</p>
            <a href="#/riwayat" className="btn btn-secondary mt-4">
              Kembali ke Riwayat
            </a>
          </div>
        ) : (
          <p className="text-steel">Memuat proyek…</p>
        )}
      </div>
    );
  }

  const available: Record<Stage, boolean> = {
    idea: true,
    topology: !!project.topology,
    design: !!project.design,
    tasks: project.tasks.length > 0,
    prd: !!project.prd,
    website: !!project.website,
  };
  const wanted = stage ?? project.stage;
  const shown: Stage = available[wanted] ? wanted : available[project.stage] ? project.stage : "idea";

  // BWADesain takes the whole window, like Figma: its own top bar instead of BWA's floating one.
  if (shown === "design") {
    return (
      <Suspense fallback={<div className="design-shell items-center justify-center text-steel">Memuat BWADesain…</div>}>
        <DesignStage project={project} setProject={setProject} />
      </Suspense>
    );
  }

  return (
    <div className="flex flex-1 flex-col pt-[78px]">
      {/* Topology, Tasks and Website stay still: people read and arrange many boxes, or watch their site, there. */}
      {(shown === "idea" || shown === "prd") && <Glow soft />}
      <ProjectBar project={project} stage={shown} available={available} onOpenReferences={() => setRefsOpen(true)} />
      <div className="page-fade flex flex-1 flex-col">
        {shown === "idea" && <IdeaStage project={project} setProject={setProject} runner={runner} />}
        {shown === "topology" && <TopologyStage project={project} setProject={setProject} runner={runner} remote={remote} />}
        {shown === "tasks" && <TasksStage project={project} setProject={setProject} runner={runner} />}
        {shown === "prd" && <PrdStage project={project} setProject={setProject} runner={runner} />}
        {shown === "website" && <WebsiteStage project={project} setProject={setProject} runner={runner} />}
      </div>
      <AgentRunOverlay runner={runner} />
      {refsOpen && <ReferencesPanel project={project} setProject={setProject} onClose={() => setRefsOpen(false)} />}
    </div>
  );
}

const or = (
  <span className="capsule-or" aria-hidden>
    atau
  </span>
);

/** Inside a project the floating bar shows its way back, its name, and its steps instead of the three main pages. */
function ProjectBar({
  project,
  stage,
  available,
  onOpenReferences,
}: {
  project: Project;
  stage: Stage;
  available: Record<Stage, boolean>;
  onOpenReferences: () => void;
}) {
  const name = project.brief?.name || project.idea?.title || project.name;
  const step = (n: number, label: string) => (
    <>
      <span className="capsule-step">{n}</span>
      {label}
    </>
  );
  const items = useMemo<CapsuleItem[]>(() => {
    // Desain is a step only for projects that have a design (an optional step before building), so the others keep
    // their three numbered steps.
    const design = available.design;
    return [
      { key: "idea", label: step(1, "Ide"), href: projectHref(project.id, "idea") },
      { key: "topology", label: step(2, "Peta fitur"), href: projectHref(project.id, "topology"), enabled: available.topology },
      ...(design ? [{ key: "design" as Stage, label: step(3, "Desain"), href: projectHref(project.id, "design") }] : []),
      { key: "tasks", label: step(design ? 4 : 3, "Task"), href: projectHref(project.id, "tasks"), enabled: available.tasks },
      // The last step forks: build with an assistant, write a PRD to share, or make a website.
      { key: "prd", label: "PRD", href: projectHref(project.id, "prd"), enabled: available.prd, before: or },
      { key: "website", label: "Website", href: projectHref(project.id, "website"), enabled: available.website, before: or },
    ];
  }, [project.id, available.topology, available.design, available.tasks, available.prd, available.website]);
  return (
    <TopBar
      left={
        // max-w-full keeps the pair inside its grid column: the long name truncates instead of sliding under the steps.
        <div className="flex min-w-0 max-w-full items-center gap-1.5">
          <a href="#/riwayat" className="topbar-pill glass min-w-0 max-w-full gap-1 pl-2.5 pr-[18px]" aria-label={`Kembali ke Riwayat. Proyek ini: ${name}`} title={name}>
            <ChevronLeft size={18} className="shrink-0" />
            <span className="truncate text-[14px] font-semibold tracking-[-0.005em]">{name}</span>
          </a>
          {/* Every agent reads the references, so they are reachable from every stage. */}
          <button
            type="button"
            className="topbar-pill glass shrink-0 gap-1.5 px-3"
            onClick={onOpenReferences}
            aria-label={`Dokumen acuan: ${project.references.length}`}
            title="Dokumen acuan"
          >
            <Paperclip size={16} />
            <span className="hidden text-[13.5px] font-semibold min-[1100px]:inline">Acuan</span>
            {project.references.length > 0 && <span className="text-[13px] font-semibold">{project.references.length}</span>}
          </button>
        </div>
      }
      center={<Capsule items={items} active={stage} label="Tahap proyek" current="step" compact />}
    />
  );
}

