#!/usr/bin/env node
/**
 * Idempotently provisions Emberloom's Cloudflare resources (D1, R2, KV)
 * for production, preview, and staging, writes non-secret resource IDs into
 * wrangler.jsonc, and applies remote D1 migrations.
 *
 * Authentication: uses CLOUDFLARE_API_TOKEN (+ optional CLOUDFLARE_ACCOUNT_ID)
 * or an active `wrangler login` session. Never prints tokens or secrets.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const WRANGLER_PATH = resolve(ROOT, "wrangler.jsonc");
const WRANGLER_JS = resolve(ROOT, "node_modules/wrangler/bin/wrangler.js");

function runWrangler(args, { allowFail = false } = {}) {
  try {
    return execFileSync(process.execPath, [WRANGLER_JS, ...args], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_HIDE_BANNER: "true" }
    });
  } catch (err) {
    if (allowFail) {
      return `${err.stdout ?? ""}\n${err.stderr ?? ""}`;
    }
    const stderr = (err.stderr ?? "").toString().trim();
    throw new Error(`wrangler ${args.join(" ")} failed: ${stderr || err.message}`, { cause: err });
  }
}

function ensureD1(name) {
  const listRaw = runWrangler(["d1", "list", "--json"]);
  const dbs = JSON.parse(listRaw);
  const existing = dbs.find((d) => d.name === name);
  if (existing?.uuid) {
    console.log(`D1 exists: ${name} (${existing.uuid})`);
    return existing.uuid;
  }
  const out = runWrangler(["d1", "create", name]);
  const m = out.match(/"database_id"\s*:\s*"([0-9a-f-]{36})"/i);
  if (!m) {
    const refreshed = JSON.parse(runWrangler(["d1", "list", "--json"]));
    const created = refreshed.find((d) => d.name === name);
    if (!created?.uuid) throw new Error(`Could not resolve database_id for D1 ${name}`);
    console.log(`D1 created: ${name} (${created.uuid})`);
    return created.uuid;
  }
  console.log(`D1 created: ${name} (${m[1]})`);
  return m[1];
}

function ensureR2(name) {
  const out = runWrangler(["r2", "bucket", "create", name], { allowFail: true });
  if (/already exists/i.test(out)) {
    console.log(`R2 exists: ${name}`);
  } else if (/Created bucket/i.test(out)) {
    console.log(`R2 created: ${name}`);
  } else {
    throw new Error(`Could not provision R2 bucket ${name}: ${out.trim()}`);
  }
}

function ensureKv(title, envName) {
  const listRaw = runWrangler(["kv", "namespace", "list"]);
  const list = JSON.parse(listRaw);
  const existing = list.find((ns) => ns.title === title);
  if (existing?.id) {
    console.log(`KV exists: ${title} (${existing.id})`);
    return existing.id;
  }
  const args = ["kv", "namespace", "create", "CONFIG"];
  if (envName) args.push("--env", envName);
  const out = runWrangler(args);
  const m = out.match(/"id"\s*:\s*"([0-9a-f]{32})"/i);
  if (!m) {
    const refreshed = JSON.parse(runWrangler(["kv", "namespace", "list"]));
    const created = refreshed.find((ns) => ns.title === title);
    if (!created?.id) throw new Error(`Could not resolve KV namespace id for ${title}`);
    console.log(`KV created: ${title} (${created.id})`);
    return created.id;
  }
  console.log(`KV created: ${title} (${m[1]})`);
  return m[1];
}

function main() {
  const whoami = runWrangler(["whoami"], { allowFail: true });
  if (/You are not authenticated/i.test(whoami)) {
    console.error(
      "Cloudflare CLI is not authenticated. Set CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID) or run `npx wrangler login` first."
    );
    process.exit(1);
  }

  const config = JSON.parse(readFileSync(WRANGLER_PATH, "utf8"));

  const targets = [
    { label: "production", envName: null, cfg: config, kvTitle: "emberloom-CONFIG" },
    {
      label: "preview",
      envName: "preview",
      cfg: config.env.preview,
      kvTitle: "emberloom-preview-CONFIG"
    },
    {
      label: "staging",
      envName: "staging",
      cfg: config.env.staging,
      kvTitle: "emberloom-staging-CONFIG"
    }
  ];

  for (const t of targets) {
    const d1 = t.cfg.d1_databases[0];
    d1.database_id = ensureD1(d1.database_name);
    ensureR2(t.cfg.r2_buckets[0].bucket_name);
    const kv = t.cfg.kv_namespaces[0];
    kv.id = ensureKv(t.kvTitle, t.envName);
  }

  writeFileSync(WRANGLER_PATH, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  console.log("Updated wrangler.jsonc with provisioned D1 and KV IDs.");

  for (const envName of ["preview", "staging", null]) {
    const args = ["d1", "migrations", "apply", "DB", "--remote"];
    if (envName) args.push("--env", envName);
    runWrangler(args);
    console.log(`Applied remote D1 migrations (${envName ?? "production"}).`);
  }

  console.log("\nProvisioning complete. Next steps:");
  console.log("1. Set Worker secrets without printing them:");
  console.log("   npx wrangler secret put TURNSTILE_SECRET_KEY");
  console.log("   npx wrangler secret put SUB_SALT");
  console.log("2. Configure GitHub Actions secrets & vars on maximusmaximus/emberloom:");
  console.log("   gh secret set CLOUDFLARE_API_TOKEN --repo maximusmaximus/emberloom");
  console.log("   gh secret set CLOUDFLARE_ACCOUNT_ID --repo maximusmaximus/emberloom");
  console.log(
    "   gh variable set PREVIEW_URL --body https://emberloom-preview.<subdomain>.workers.dev --repo maximusmaximus/emberloom"
  );
  console.log(
    "   gh variable set STAGING_URL --body https://emberloom-staging.<subdomain>.workers.dev --repo maximusmaximus/emberloom"
  );
  console.log(
    "   gh variable set PRODUCTION_URL --body https://emberloom.<subdomain>.workers.dev --repo maximusmaximus/emberloom"
  );
  console.log(
    "   gh variable set GOOGLE_CLIENT_ID --body <oauth-client-id> --repo maximusmaximus/emberloom"
  );
  console.log(
    "   gh variable set TURNSTILE_SITE_KEY --body <site-key> --repo maximusmaximus/emberloom"
  );
  console.log(
    "   gh variable set TURNSTILE_HOSTNAMES --body <prod-hostname> --repo maximusmaximus/emberloom"
  );
}

main();
