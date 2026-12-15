import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const outDir = resolve(root, "dist-pages");
mkdirSync(outDir, { recursive: true });

const liveAppUrl = (process.env.LIVE_APP_URL || "https://emberloom.workers.dev").replace(/\/$/, "");

const html = readFileSync(resolve(root, "pages-src/index.html"), "utf8").replaceAll(
  "__LIVE_APP_URL__",
  liveAppUrl
);
writeFileSync(resolve(outDir, "index.html"), html, "utf8");

const favicon = resolve(root, "public/favicon.svg");
if (existsSync(favicon)) {
  copyFileSync(favicon, resolve(outDir, "favicon.svg"));
}

const ogImg = resolve(root, "pages-src/og-pages.png");
if (existsSync(ogImg)) {
  copyFileSync(ogImg, resolve(outDir, "og-pages.png"));
}

console.log(`Built GitHub Pages view into dist-pages/ (live app link: ${liveAppUrl}).`);
