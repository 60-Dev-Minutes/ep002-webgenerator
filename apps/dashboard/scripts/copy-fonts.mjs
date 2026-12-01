// Copies the renderer's bundled OFL webfonts into public/fonts so the dashboard (concept mockups, previews) uses the same files.
import { cpSync, mkdirSync, readdirSync } from "node:fs";
const src = new URL("../../../packages/renderer/fonts/", import.meta.url);
const dst = new URL("../public/fonts/", import.meta.url);
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src)) if (f.endsWith(".woff2") || f.endsWith(".txt")) cpSync(new URL(f, src), new URL(f, dst));
console.log("fonts copied");
