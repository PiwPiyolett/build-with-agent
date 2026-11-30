// What the agent overlay says while a job waits, and whether it offers to connect an assistant. Logic only, so the
// rule can be tested without a browser; the overlay itself lives in src/components/AgentRun.tsx.

export interface AgentWaitInput {
  /** the brain is the user's assistant over MCP (not 9router) */
  mcp: boolean;
  /** an assistant is standby or busy with a job right now */
  standby: boolean;
  /** the run stopped with an error */
  failed: boolean;
  /** this step has waited a while with nothing received */
  waitedLong: boolean;
  /** the model has started sending its answer */
  received: boolean;
}

export interface AgentWaitView {
  title: string;
  /** a sentence under the cable, or nothing */
  note: string | null;
  /** show a "Hubungkan asisten AI" button */
  offerConnect: boolean;
}

export function agentWaitView(input: AgentWaitInput): AgentWaitView {
  // Nobody is there to answer: say so at once instead of pretending an agent is working.
  const noAssistant = input.mcp && !input.standby;
  if (input.failed) return { title: "Agent berhenti", note: null, offerConnect: noAssistant };
  if (noAssistant) {
    return {
      title: "Menunggu asisten AI",
      note: "Asisten AI belum terhubung. Buka percakapan baru di Claude atau Codex dan ketik /bwa (Claude) atau $bwa (Codex), atau klik Hubungkan asisten AI. Permintaanmu tetap menunggu sebentar.",
      offerConnect: true,
    };
  }
  const note =
    input.waitedLong && !input.received
      ? input.mcp
        ? "Asisten AI mengirim jawaban sekaligus setelah selesai berpikir. Biasanya 1 sampai 3 menit. Kamu bisa melihat prosesnya di percakapan Claude atau Codex."
        : "Beberapa provider baru mengirim jawaban setelah selesai menulis. Biasanya 30 sampai 90 detik."
      : null;
  return { title: "Agent sedang bekerja", note, offerConnect: false };
}
