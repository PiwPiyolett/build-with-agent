/**
 * Every tool a design job may use. Like the website tools, the bridge's instructions, its jadi_otak prompt, its tool
 * list and the /bwa skill's allowed-tools name them too; scripts/design-test.mjs checks they all agree.
 */
export const DESIGN_TOOLS = [
  "design_inspect",
  "design_write_screen",
  "design_run_command",
  "design_screenshot",
  "design_guide",
  "design_audit",
] as const;
