// Builds the Windows installer of the general edition (no school name, logo or picture):
// release/BWA-Umum-Setup-<version>.exe. Run with `npm run desktop:dist:umum`.
//
// Both editions share one app id and data folder on purpose: they register the same MCP server ("bwa") and the
// same /bwa command, and only one BWA may run at a time, so installing one edition replaces the other and keeps
// the user's projects.
import { spawnSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const node = process.execPath;

function step(label, args, edition) {
  console.log(`\n> ${label}`);
  const env = { ...process.env };
  if (edition) env.BWA_EDITION = edition;
  else delete env.BWA_EDITION;
  const result = spawnSync(node, args, { cwd: root, env, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} gagal (kode ${result.status})`);
}

try {
  step("ikon edisi umum", ["scripts/make-icons.mjs"], "umum");
  step("vite build edisi umum", ["node_modules/vite/bin/vite.js", "build"], "umum");
  step("bundel desktop", ["scripts/build-desktop.mjs"], "umum");
  step(
    "pemasang Windows",
    ["node_modules/electron-builder/cli.js", "--win", "nsis", "--publish", "never", "-c.nsis.artifactName=BWA-Umum-Setup-${version}.${ext}"],
    "umum",
  );
} finally {
  // build/ holds the committed SMK Telkom icons that the release workflow packs; put them back either way.
  step("kembalikan ikon SMK Telkom", ["scripts/make-icons.mjs"], null);
}
