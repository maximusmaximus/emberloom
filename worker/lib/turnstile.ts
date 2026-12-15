import type { Env } from "../types";

const CLOUDFLARE_TEST_PASS_TOKENS = new Set([
  "1x00000000000000000000AA",
  "XXXX.DUMMY.TOKEN.XXXX",
  "test-pass-token"
]);

const CLOUDFLARE_TEST_FAIL_TOKENS = new Set(["2x00000000000000000000AB", "test-fail-token"]);
const LOCAL_ONLY_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

export interface TurnstileVerifyOptions {
  remoteIp?: string | null;
  expectedAction?: string;
  requestHostname?: string;
}

interface SiteverifyPayload {
  success?: boolean;
  action?: string;
  hostname?: string;
}

function resolveAllowedHostnames(env: Env, requestHostname?: string): Set<string> {
  const configured = (env.TURNSTILE_HOSTNAMES ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.length > 0 && !LOCAL_ONLY_HOSTNAMES.has(h));
  if (configured.length > 0) {
    return new Set(configured);
  }
  const fallback = requestHostname?.trim().toLowerCase();
  if (fallback && !LOCAL_ONLY_HOSTNAMES.has(fallback)) {
    return new Set([fallback]);
  }
  return new Set();
}

/**
 * Validates a Cloudflare Turnstile token server-side with canonical siteverify.
 * Fails closed on network, timeout, action, or hostname mismatch.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  env: Env,
  options?: string | null | TurnstileVerifyOptions
): Promise<boolean> {
  const opts: TurnstileVerifyOptions =
    typeof options === "string" || options == null ? { remoteIp: options } : options;

  if (typeof token !== "string") return false;
  const trimmed = token.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return false;
  if (CLOUDFLARE_TEST_FAIL_TOKENS.has(trimmed)) return false;

  if (env.TURNSTILE_TEST_MODE === "true") {
    return CLOUDFLARE_TEST_PASS_TOKENS.has(trimmed) || trimmed.length >= 12;
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    return false;
  }

  const allowedHostnames = resolveAllowedHostnames(env, opts.requestHostname);
  if (allowedHostnames.size === 0) {
    return false;
  }

  const form = new URLSearchParams();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", trimmed);
  if (opts.remoteIp) form.set("remoteip", opts.remoteIp);

  let body: SiteverifyPayload;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: form
    });
    if (!res.ok) return false;
    body = (await res.json()) as SiteverifyPayload;
  } catch {
    return false;
  }

  if (body.success !== true) return false;
  if (opts.expectedAction && body.action !== opts.expectedAction) return false;

  const returnedHost = typeof body.hostname === "string" ? body.hostname.trim().toLowerCase() : "";
  if (!returnedHost || !allowedHostnames.has(returnedHost)) {
    return false;
  }

  return true;
}
