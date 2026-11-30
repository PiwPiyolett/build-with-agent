/**
 * Every tool a website job may use. The bridge's instructions, its jadi_otak prompt, its tool list and the /bwa skill's
 * allowed-tools name them too (those are not TypeScript); scripts/website-design-test.mjs checks they all agree.
 * Kept here, apart from the agents, so the brain queue can read it without importing them.
 */
export const WEBSITE_TOOLS = [
  "website_list_files",
  "website_read_file",
  "website_write_file",
  "website_delete_file",
  "website_search_photos",
  "website_use_photo",
  "website_design_guide",
  "website_use_font",
] as const;
