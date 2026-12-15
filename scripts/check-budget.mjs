import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const root = process.cwd();
const config = JSON.parse(readFileSync(resolve(root, "budgets.json"), "utf8"));
const distDir = resolve(root, "dist/client");

if (!existsSync(distDir)) {
  console.error("dist/client does not exist. Run npm run build first.");
  process.exit(1);
}

const failures = [];
const report = [];

const check = (label, actual, limit) => {
  const ok = actual <= limit;
  report.push(`${ok ? "PASS" : "FAIL"} ${label}: ${actual} B / ${limit} B`);
  if (!ok) failures.push(`${label} exceeded budget (${actual} B > ${limit} B)`);
};

// 1. Initial HTML + inline logo budget
const indexHtmlPath = join(distDir, "index.html");
const indexHtml = readFileSync(indexHtmlPath, "utf8");
const logoMatch = indexHtml.match(/<!-- LOGO-START -->([\s\S]*?)<!-- LOGO-END -->/);
if (!logoMatch) {
  failures.push(
    "Inline loading logo markers (<!-- LOGO-START --> ... <!-- LOGO-END -->) missing from index.html"
  );
} else {
  const logoBytes = Buffer.byteLength(logoMatch[1].trim(), "utf8");
  check("Inline logo (raw)", logoBytes, config.budgets.inlineLogoRawBytes);
}

// 2. Entry HTML + entry CSS compressed
const cssHrefMatches = [...indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)];
let entryCssBuf = Buffer.alloc(0);
for (const m of cssHrefMatches) {
  const p = join(distDir, m[1].replace(/^\//, ""));
  if (existsSync(p)) {
    entryCssBuf = Buffer.concat([entryCssBuf, readFileSync(p)]);
  }
}
const htmlPlusCssGzip = gzipSync(
  Buffer.concat([Buffer.from(indexHtml, "utf8"), entryCssBuf])
).length;
check(
  "Initial HTML + critical CSS (gzip)",
  htmlPlusCssGzip,
  config.budgets.initialHtmlAndCriticalCssGzipBytes
);

// 3. Initial JS (only entry script + modulepreload chunks in index.html)
const entryScripts = new Set();
for (const m of indexHtml.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+)"/g)) {
  entryScripts.add(m[1]);
}
for (const m of indexHtml.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)) {
  entryScripts.add(m[1]);
}
let initialJsGzip = 0;
for (const src of entryScripts) {
  const p = join(distDir, src.replace(/^\//, ""));
  if (existsSync(p)) {
    initialJsGzip += gzipSync(readFileSync(p)).length;
  }
}
check("Initial JS shell (gzip)", initialJsGzip, config.budgets.initialJsGzipBytes);

// 4. Per-module chunks
const assetsDir = join(distDir, "assets");
const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir) : [];

const sumMatchingGzip = (prefix) => {
  let total = 0;
  for (const f of assetFiles) {
    if (f.endsWith(".js") && f.startsWith(prefix)) {
      total += gzipSync(readFileSync(join(assetsDir, f))).length;
    }
  }
  return total;
};

const checkModuleChunk = (label, prefix, limit) => {
  const bytes = sumMatchingGzip(prefix);
  if (bytes === 0) {
    failures.push(`${label} chunk matching "${prefix}*.js" not found in dist/client/assets`);
  }
  check(label, bytes, limit);
};

checkModuleChunk("Atelier chunk (gzip)", "AtelierView-", config.budgets.modulesGzipBytes.atelier);
checkModuleChunk("Puppet chunk (gzip)", "PuppetView-", config.budgets.modulesGzipBytes.puppet);
checkModuleChunk("Score chunk (gzip)", "ScoreView-", config.budgets.modulesGzipBytes.score);
checkModuleChunk(
  "Skyline + 3D chunk (gzip)",
  "SkylineView-",
  config.budgets.modulesGzipBytes.skyline
);
checkModuleChunk("Vault chunk (gzip)", "VaultView-", config.budgets.modulesGzipBytes.vault);

// 5. Fonts total
const fontsDir = join(distDir, "fonts");
let fontsBytes = 0;
if (existsSync(fontsDir)) {
  for (const f of readdirSync(fontsDir)) {
    fontsBytes += statSync(join(fontsDir, f)).size;
  }
}
check("Fonts total (raw)", fontsBytes, config.budgets.fontsTotalBytes);

// 6. No third-party scripts on first paint
if (/accounts\.google\.com|challenges\.cloudflare\.com/i.test(indexHtml)) {
  failures.push("Third-party script detected in index.html first paint");
}

console.log(report.join("\n"));
if (failures.length > 0) {
  console.error("\nBudget check failed:\n - " + failures.join("\n - "));
  process.exit(1);
}
console.log("\nAll performance budgets passed.");
