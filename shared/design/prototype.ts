// The prototype: which layer leads to which screen. Links are checked when they are made (the target must be a screen
// or frame placed straight on a page). A target deleted later only breaks that link: the document stays valid, the
// canvas shows the link as broken, and Play ignores it.
import type { DesignDocument, DesignNode } from "./model.ts";

/** A screen Play can show: a screen or frame placed straight on a page. */
export const isScreen = (doc: Pick<DesignDocument, "nodes">, id: string | undefined) => {
  const n = id ? doc.nodes[id] : undefined;
  return !!n && (n.type === "screen" || n.type === "frame") && doc.nodes[n.parent ?? ""]?.type === "page";
};

/** Checks a node's links and start screen against the document; the first problem in plain words, or null. */
export function interactionProblem(doc: Pick<DesignDocument, "nodes">, node: DesignNode): string | null {
  for (const [i, step] of (node.interactions ?? []).entries()) {
    if (step.trigger === "after-delay" && !isScreen(doc, node.id)) return `interactions[${i}]: pindah setelah jeda hanya untuk layar di halaman`;
    if (step.action !== "navigate") continue;
    const target = doc.nodes[step.target ?? ""];
    if (!target) return `interactions[${i}].target: layar "${String(step.target)}" tidak ada di desain ini`;
    if (!isScreen(doc, target.id)) return `interactions[${i}].target: "${target.name}" bukan layar; tujuannya harus layar atau bingkai yang langsung di halaman`;
  }
  if (node.flowStart !== undefined) {
    const start = doc.nodes[node.flowStart];
    if (!start) return `flowStart: layar "${node.flowStart}" tidak ada di desain ini`;
    if (!isScreen(doc, start.id) || start.parent !== node.id) return `flowStart: "${start.name}" bukan layar di halaman ini`;
  }
  return null;
}
