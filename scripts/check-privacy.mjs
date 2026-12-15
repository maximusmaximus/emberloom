import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const ignoreDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  "dist-pages",
  "coverage",
  ".wrangler",
  ".lighthouseci",
  "playwright-report",
  "test-results"
]);

const rules = [
  ["email address", /[A-Za-z0-9._%+-]+@(?!users\.noreply\.github\.com)[A-Za-z0-9-]+\.[A-Za-z]{2,}/],
  ["wallet address", /\b0x[a-fA-F0-9]{40}\b/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [
    "token-like string",
    /\b(gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,})\b/
  ],
  [
    "private network address",
    /\b(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/
  ],
  ["local path", /(\/home\/[a-z0-9_-]+\/|\/Users\/[A-Za-z0-9_-]+\/|C:\\Users\\)/],
  ["internal host name", /\b[a-z0-9-]+\.(local|lan|internal|ts\.net)\b/]
];

const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (ignoreDirs.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (/\.(md|html|css|mjs|js|ts|tsx|json|jsonc|ya?ml|svg|sql|txt)$/.test(entry)) {
      files.push(full);
    }
  }
}

walk(root);

const failures = [];
for (const file of files) {
  const rel = relative(root, file).replace(/\\/g, "/");
  if (rel === "scripts/check-privacy.mjs") continue;
  const text = readFileSync(file, "utf8");
  for (const [name, re] of rules) {
    const match = text.match(re);
    if (match) {
      failures.push(`${rel}: possible ${name}: ${match[0]}`);
    }
  }
}

if (failures.length > 0) {
  console.error("Privacy scan failed:\n - " + failures.join("\n - "));
  process.exit(1);
}

console.log(`Privacy scan passed (${files.length} files scanned).`);
