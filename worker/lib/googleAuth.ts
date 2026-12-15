import type { Env } from "../types";
import { base64UrlDecode, sha256Hex } from "./security";

export interface VerifiedGoogleClaims {
  sub: string;
  name?: string;
  email?: string;
  aud: string;
  iss: string;
  exp: number;
  nonce?: string;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
}

let cachedJwks: { keys: JwkKey[]; fetchedAt: number } | null = null;

async function fetchGoogleJwks(): Promise<JwkKey[]> {
  const now = Date.now();
  if (cachedJwks && now - cachedJwks.fetchedAt < 3_600_000) {
    return cachedJwks.keys;
  }
  const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!res.ok) {
    throw new Error("Could not fetch Google signing keys");
  }
  const body = (await res.json()) as { keys: JwkKey[] };
  cachedJwks = { keys: body.keys ?? [], fetchedAt: now };
  return cachedJwks.keys;
}

/**
 * Verifies a Google ID token server-side: signature, issuer, audience, expiry and Worker-issued nonce.
 */
export async function verifyGoogleToken(
  idToken: string,
  expectedNonce: string,
  env: Env
): Promise<VerifiedGoogleClaims> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed ID token");
  }

  const [headerB64, payloadB64, sigB64] = parts as [string, string, string];
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(
    new TextDecoder().decode(base64UrlDecode(payloadB64))
  ) as VerifiedGoogleClaims;

  // Validate issuer
  if (payload.iss !== "https://accounts.google.com" && payload.iss !== "accounts.google.com") {
    throw new Error("Invalid token issuer");
  }

  // Validate audience
  const expectedAud = env.GOOGLE_CLIENT_ID;
  if (!expectedAud || payload.aud !== expectedAud) {
    throw new Error("Token audience mismatch");
  }

  // Validate expiration
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("ID token expired");
  }

  // Validate nonce
  if (!expectedNonce || payload.nonce !== expectedNonce) {
    throw new Error("Token nonce mismatch");
  }

  if (!payload.sub) {
    throw new Error("Token missing subject");
  }

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlDecode(sigB64);

  if (header.alg === "HS256" && env.GOOGLE_TEST_SECRET) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(env.GOOGLE_TEST_SECRET),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigCopy = new Uint8Array(signature.byteLength);
    sigCopy.set(signature);
    const ok = await crypto.subtle.verify("HMAC", key, sigCopy, signingInput);
    if (!ok) throw new Error("Invalid test token signature");
    return payload;
  }

  if (header.alg !== "RS256") {
    throw new Error("Unsupported JWT signing algorithm");
  }

  const jwks = await fetchGoogleJwks();
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error("Unknown Google signing key id");
  }

  const rsaKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const sigCopy = new Uint8Array(signature.byteLength);
  sigCopy.set(signature);
  const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", rsaKey, sigCopy, signingInput);
  if (!verified) {
    throw new Error("Invalid Google ID token signature");
  }

  return payload;
}

export async function hashGoogleSub(sub: string, salt: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(`${salt}:${sub}`));
}
