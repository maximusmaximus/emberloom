import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const extraArgs = process.argv.slice(2);
const vitestBin = resolve(process.cwd(), "node_modules/vitest/vitest.mjs");

const run = (args) => {
  const res = spawnSync(process.execPath, [vitestBin, ...args], { stdio: "inherit" });
  if (res.error) {
    console.error(res.error);
    process.exit(1);
  }
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
};

run(["run", ...extraArgs]);
run(["run", "--config", "vitest.worker.config.ts"]);
