import type { Env } from "../types";

const CLOUDFLARE_TEST_PASS_TOKENS = new Set([
  "1x00000000000000000000AA",
  "XXXX.DUMMY.TOKEN.XXXX",
  "test-pass-token"
]);

const CLOUDFLARE_TEST_FAIL_TOKENS = new Set(["2x00000000000000000000AB", "test-fail-token"]);

/**
 * Validates a Cloudflare Turnstile token server-side with siteverify.
 */
export async function verifyTurnstileToken(
  token: string | undefined,
  env: Env,
  remoteIp?: string | null
): Promise<boolean> {
  if (!token || token.trim().length === 0) return false;
  if (CLOUDFLARE_TEST_FAIL_TOKENS.has(token)) return false;

  if (env.TURNSTILE_TEST_MODE === "true") {
    return CLOUDFLARE_TEST_PASS_TOKENS.has(token) || token.length >= 12;
  }

  if (!env.TURNSTILE_SECRET_KEY) {
    return false;
  }

  const form = new URLSearchParams();
  form.set("secret", env.TURNSTILE_SECRET_KEY);
  form.set("response", token);
  if (remoteIp) form.set("remoteip", remoteIp);

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form
  });
  if (!res.ok) return false;
  const body = (await res.json()) as { success?: boolean };
  return Boolean(body.success);
}
