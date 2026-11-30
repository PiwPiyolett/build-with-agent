// Renders the app and tray icons into build/ (used by the desktop window, tray and installer).
// BWA_EDITION=umum draws the general edition's icons. build/ is committed with the SMK Telkom icons, which the
// release workflow uses as they are, so scripts/dist-umum.mjs puts those back after building.
import { Resvg } from "@resvg/resvg-js";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "build");
fs.mkdirSync(dir, { recursive: true });

const edition = process.env.BWA_EDITION || "telkom";
if (edition !== "telkom" && edition !== "umum") throw new Error(`BWA_EDITION="${edition}" tidak dikenal. Pakai "telkom" atau "umum".`);
const brandDir = path.join(root, "editions", edition, "brand");

let appIcon;
let trayIcon;

if (edition === "telkom") {
  // The Telkom Schools logo on a white rounded tile. The logo has a white background of its own, so it blends into the tile.
  const logo = `data:image/png;base64,${fs.readFileSync(path.join(brandDir, "logo.png")).toString("base64")}`;

  appIcon = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512">
  <rect x="24" y="24" width="464" height="464" rx="104" fill="#FFFFFF"/>
  <image x="44" y="44" width="424" height="424" xlink:href="${logo}"/>
  <rect x="24" y="24" width="464" height="464" rx="104" fill="none" stroke="#E3E3E6" stroke-width="4"/>
</svg>`;

  // Tray icons are drawn at 16 and 32 px, so the logo fills the tile edge to edge to stay recognisable.
  trayIcon = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 64 64">
  <rect x="1" y="1" width="62" height="62" rx="14" fill="#FFFFFF"/>
  <image x="-10" y="-11" width="84" height="84" xlink:href="${logo}"/>
</svg>`;
} else {
  // The puzzle logo on a near-black tile with a soft indigo glow from below, like the picture it was drawn from.
  // logo.svg is placed as a nested <svg>, so its own viewBox (with its padding) does the scaling.
  const logo = fs.readFileSync(path.join(brandDir, "logo.svg"), "utf8").trim();
  const placed = (x, y, size) => logo.replace("<svg ", `<svg x="${x}" y="${y}" width="${size}" height="${size}" `);

  appIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="glow" cx="256" cy="520" r="300" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#4F46E5" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#4F46E5" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="24" y="24" width="464" height="464" rx="104" fill="#0F1020"/>
  <rect x="24" y="24" width="464" height="464" rx="104" fill="url(#glow)"/>
  ${placed(46, 46, 420)}
</svg>`;

  // At 16 and 32 px the pieces fill more of the tile, and the glow is left out.
  trayIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="1" y="1" width="62" height="62" rx="14" fill="#0F1020"/>
  ${placed(-8, -8, 80)}
</svg>`;
}

const render = (svg, size) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();

fs.writeFileSync(path.join(dir, "icon.png"), render(appIcon, 512));
fs.writeFileSync(path.join(dir, "tray.png"), render(trayIcon, 16));
fs.writeFileSync(path.join(dir, "tray@2x.png"), render(trayIcon, 32));
console.log(`icons (${edition}) written to build/`);
