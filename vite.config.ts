import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { EDITIONS, toEdition } from "./src/lib/editions.ts";

const apiPort = process.env.PORT || "3900";

// BWA_EDITION=umum builds the edition without the school's name, logo and picture. Unset builds the school edition.
const edition = toEdition(process.env.BWA_EDITION);
const brand = EDITIONS[edition];

/** Fills the %BWA_*% placeholders in index.html, so the title and tab icon are right before any script runs. */
const editionHtml = (): Plugin => ({
  name: "bwa-edition-html",
  transformIndexHtml: (html) =>
    html.replaceAll("%BWA_EDITION%", edition).replaceAll("%BWA_TITLE%", brand.title).replaceAll("%BWA_ICON%", brand.logo),
});

export default defineConfig({
  plugins: [react(), tailwindcss(), editionHtml()],
  // Only this edition's brand files are served and copied into dist/.
  publicDir: `editions/${edition}`,
  // Only the chosen edition's text goes into the bundle (read by src/lib/brand.ts).
  define: { __BWA_BRAND__: JSON.stringify(brand) },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
    },
    // Build outputs and project data are not source. Watching them on Windows also locks
    // freshly created folders, which breaks the desktop installer build.
    watch: { ignored: ["**/release/**", "**/dist-electron/**", "**/dist/**", "**/data/**"] },
  },
});
