// Running one BWADesain AI job from the screen: its status lines while it works (the canvas fills in live meanwhile),
// a way to stop it, and how it ended. Unlike the other stages there is no full-screen overlay: the user watches the
// canvas change instead.
import { useCallback, useRef, useState } from "react";
import type { Project } from "../../shared/types";
import { AgentError, runAgent } from "../lib/api";

export interface DesignAiRun {
  label: string;
  status: string;
  startedAt: number;
}

export function useDesignAi(projectId: string, onProject: (p: Project) => void) {
  const [running, setRunning] = useState<DesignAiRun | null>(null);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const controller = useRef<AbortController | null>(null);

  /** Starts a job (one at a time); resolves true when it finished. */
  const start = useCallback(
    async (label: string, path: string, body: unknown = {}) => {
      if (controller.current) return false;
      const ctrl = new AbortController();
      controller.current = ctrl;
      setError(null);
      setRunning({ label, status: "Mengirim permintaan ke asisten AI…", startedAt: Date.now() });
      try {
        const project = await runAgent<Project>(
          `/projects/${projectId}${path}`,
          body,
          (event) => {
            if (event.type === "status") setRunning((r) => r && { ...r, status: event.message });
          },
          ctrl.signal,
        );
        onProject(project);
        return true;
      } catch (err) {
        if (!ctrl.signal.aborted) {
          const e = err as AgentError;
          setError({ message: e.message, hint: e.hint });
        }
        return false;
      } finally {
        controller.current = null;
        setRunning(null);
      }
    },
    [projectId, onProject],
  );

  const cancel = useCallback(() => controller.current?.abort(), []);
  const clearError = useCallback(() => setError(null), []);
  return { running, error, start, cancel, clearError };
}
