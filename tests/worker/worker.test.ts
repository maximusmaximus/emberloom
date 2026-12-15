import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const CSRF = { "X-Emberloom-CSRF": "1" };

function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signTestJwt(
  payload: Record<string, unknown>,
  secret = "emberloom-unit-test-hmac-key"
): Promise<string> {
  const enc = new TextEncoder();
  const headerB64 = base64Url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payloadB64 = base64Url(enc.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${headerB64}.${payloadB64}`));
  return `${headerB64}.${payloadB64}.${base64Url(new Uint8Array(sig))}`;
}

async function signInSessionCookie(): Promise<string> {
  const nonceRes = await SELF.fetch("https://emberloom.test/api/auth/nonce", {
    method: "POST",
    headers: CSRF
  });
  expect(nonceRes.status).toBe(200);
  const { nonce } = (await nonceRes.json()) as { nonce: string };

  const token = await signTestJwt({
    iss: "https://accounts.google.com",
    aud: "test-google-client-id.apps.googleusercontent.com",
    sub: "google-user-12345",
    name: "Dusk Tester",
    exp: Math.floor(Date.now() / 1000) + 3600,
    nonce
  });

  const authRes = await SELF.fetch("https://emberloom.test/api/auth/google", {
    method: "POST",
    headers: { "content-type": "application/json", ...CSRF },
    body: JSON.stringify({ idToken: token, nonce })
  });
  expect(authRes.status).toBe(200);
  const setCookie = authRes.headers.get("set-cookie") ?? "";
  expect(setCookie).toContain("dl_session=");
  expect(setCookie).toContain("HttpOnly");
  expect(setCookie).toContain("SameSite=Lax");
  return setCookie.split(";")[0]!;
}

describe("Cloudflare Worker runtime tests (workerd)", () => {
  it("returns 200 on /healthz with release id and strict security headers", async () => {
    const res = await SELF.fetch("https://emberloom.test/healthz");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("content-security-policy")).toContain(
      "frame-src 'self' https://accounts.google.com https://challenges.cloudflare.com"
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("permissions-policy")).toContain("geolocation=()");
    const body = (await res.json()) as { status: string; release: string };
    expect(body.status).toBe("ok");
    expect(body.release).toBe("0.1.1-test");
  });

  it("rejects expired, wrong-audience, wrong-nonce, and bad-signature Google ID tokens", async () => {
    const getNonce = async () => {
      const r = await SELF.fetch("https://emberloom.test/api/auth/nonce", {
        method: "POST",
        headers: CSRF
      });
      return ((await r.json()) as { nonce: string }).nonce;
    };

    // Expired
    const n1 = await getNonce();
    const expired = await signTestJwt({
      iss: "https://accounts.google.com",
      aud: "test-google-client-id.apps.googleusercontent.com",
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) - 60,
      nonce: n1
    });
    const r1 = await SELF.fetch("https://emberloom.test/api/auth/google", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ idToken: expired, nonce: n1 })
    });
    expect(r1.status).toBe(401);

    // Wrong audience
    const n2 = await getNonce();
    const wrongAud = await signTestJwt({
      iss: "https://accounts.google.com",
      aud: "wrong-client-id",
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) + 600,
      nonce: n2
    });
    const r2 = await SELF.fetch("https://emberloom.test/api/auth/google", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ idToken: wrongAud, nonce: n2 })
    });
    expect(r2.status).toBe(401);

    // Wrong nonce
    const n3 = await getNonce();
    const wrongNonce = await signTestJwt({
      iss: "https://accounts.google.com",
      aud: "test-google-client-id.apps.googleusercontent.com",
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) + 600,
      nonce: "different-nonce"
    });
    const r3 = await SELF.fetch("https://emberloom.test/api/auth/google", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ idToken: wrongNonce, nonce: n3 })
    });
    expect(r3.status).toBe(401);

    // Wrong signature
    const n4 = await getNonce();
    const wrongSig = await signTestJwt(
      {
        iss: "https://accounts.google.com",
        aud: "test-google-client-id.apps.googleusercontent.com",
        sub: "u1",
        exp: Math.floor(Date.now() / 1000) + 600,
        nonce: n4
      },
      "wrong-secret-key"
    );
    const r4 = await SELF.fetch("https://emberloom.test/api/auth/google", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ idToken: wrongSig, nonce: n4 })
    });
    expect(r4.status).toBe(401);
  });

  it("renders a real 1200x630 PNG OG image inside Workers WASM runtime and serves share pages with OG tags", async () => {
    const samplePage = await SELF.fetch("https://emberloom.test/s/sample");
    expect(samplePage.status).toBe(200);
    const html = await samplePage.text();
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');

    const ogRes = await SELF.fetch("https://emberloom.test/og/sample.png");
    expect(ogRes.status).toBe(200);
    expect(ogRes.headers.get("content-type")).toBe("image/png");
    expect(ogRes.headers.get("cache-control")).toContain("max-age");
    const bytes = new Uint8Array(await ogRes.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(bytes.byteLength).toBeLessThan(300_000);
    // Verify PNG signature & exact 1200x630 IHDR dimensions
    expect(Array.from(bytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(16, false)).toBe(1200);
    expect(view.getUint32(20, false)).toBe(630);
  });

  it("creates, views, and revokes shares while enforcing Turnstile and account ownership", async () => {
    const cookie = await signInSessionCookie();

    // Turnstile failure rejected
    const badTs = await SELF.fetch("https://emberloom.test/api/shares", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, ...CSRF },
      body: JSON.stringify({
        creationId: "c-share-1",
        visibility: "unlisted",
        turnstileToken: "test-fail-token",
        title: "Blocked Share",
        moduleKind: "sprite",
        palette: ["#120d1d", "#f6c453"]
      })
    });
    expect(badTs.status).toBe(403);

    // Valid share succeeds
    const okRes = await SELF.fetch("https://emberloom.test/api/shares", {
      method: "POST",
      headers: { "content-type": "application/json", cookie, ...CSRF },
      body: JSON.stringify({
        creationId: "c-share-1",
        visibility: "unlisted",
        turnstileToken: "1x00000000000000000000AA",
        title: "Lantern Hero",
        moduleKind: "sprite",
        palette: ["#120d1d", "#f07b42", "#f6c453"]
      })
    });
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()) as { id: string; url: string; ogUrl: string };
    expect(created.id.length).toBeGreaterThanOrEqual(12);

    const sharePage = await SELF.fetch(`https://emberloom.test${created.url}`);
    expect(sharePage.status).toBe(200);
    expect(await sharePage.text()).toContain("Lantern Hero");

    const ogImg = await SELF.fetch(`https://emberloom.test${created.ogUrl}`);
    expect(ogImg.status).toBe(200);
    expect(ogImg.headers.get("x-og-cache")).toBe("HIT");

    // Revoke share
    const delRes = await SELF.fetch(`https://emberloom.test/api/shares/${created.id}`, {
      method: "DELETE",
      headers: { cookie, ...CSRF }
    });
    expect(delRes.status).toBe(200);

    const afterRevoke = await SELF.fetch(`https://emberloom.test${created.url}`);
    expect(afterRevoke.status).toBe(404);
  });

  it("enforces two-peer PairRoom lifecycle and rejects a third peer", async () => {
    const createRes = await SELF.fetch("https://emberloom.test/pair/rooms", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({
        hostLabel: "Desktop Studio",
        turnstileToken: "1x00000000000000000000AA"
      })
    });
    expect(createRes.status).toBe(201);
    const room = (await createRes.json()) as { roomId: string; code: string; hostSecret: string };
    expect(room.code).toHaveLength(6);

    // First guest joins
    const join1 = await SELF.fetch("https://emberloom.test/pair/join", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ code: room.code, guestLabel: "Phone One" })
    });
    expect(join1.status).toBe(200);

    // Third peer MUST be rejected with 409 Conflict
    const join2 = await SELF.fetch("https://emberloom.test/pair/join", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ code: room.code, guestLabel: "Intruder" })
    });
    expect(join2.status).toBe(409);

    // Expired room rejected with 410
    const shortRes = await SELF.fetch("https://emberloom.test/pair/rooms", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({
        hostLabel: "Short Room",
        turnstileToken: "1x00000000000000000000AA",
        ttlMs: 100
      })
    });
    const shortRoom = (await shortRes.json()) as { code: string };
    await new Promise((r) => setTimeout(r, 150));
    const expiredJoin = await SELF.fetch("https://emberloom.test/pair/join", {
      method: "POST",
      headers: { "content-type": "application/json", ...CSRF },
      body: JSON.stringify({ code: shortRoom.code, guestLabel: "Late Phone" })
    });
    expect(expiredJoin.status).toBe(410);
  });

  it("validates cookieless telemetry beacon payloads on POST /m", async () => {
    const ok = await SELF.fetch("https://emberloom.test/m", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        v: 1,
        events: [
          {
            v: 1,
            group: "vitals",
            name: "LCP",
            value: 920,
            deviceClass: "desktop",
            viewportBucket: "expanded",
            release: "0.1.1"
          }
        ]
      })
    });
    expect(ok.status).toBe(204);

    const bad = await SELF.fetch("https://emberloom.test/m", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ v: 99, events: [] })
    });
    expect(bad.status).toBe(400);
  });
});
