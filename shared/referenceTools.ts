/**
 * The tools any brain job that lists reference documents may use, to read the user's imported PRDs, briefs and
 * pictures. The bridge's instructions, its jadi_otak prompt, its tool list, BRAIN_STARTER and both skills name them
 * too (those are not TypeScript); scripts/import-test.mjs checks they all agree.
 */
export const REFERENCE_TOOLS = ["get_reference_doc", "get_reference_image"] as const;
