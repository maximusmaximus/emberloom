import { z } from "zod";
import type { Env, SessionRecord } from "../types";
import { ensureSchema, getSession } from "../lib/db";
import { hashGoogleSub, verifyGoogleToken } from "../lib/googleAuth";
import { verifyTurnstileToken } from "../lib/turnstile";
import {
  buildCookie,
  checkRateLimit,
  jsonResponse,
  randomId,
  requireCsrfHeader,
  sha256Hex
} from "../lib/security";
import { preRenderAndCacheOg, purgeOgCache } from "./og";

const MAX_BLOB_BYTES = 10 * 1024 * 1024; // 10 MB

const GoogleAuthSchema = z.object({
  idToken: z.string().min(10).max(8192),
  nonce: z.string().min(8).max(128)
});

const CreationSchema = z.object({
  id: z.string().min(1).max(120),
  kind: z.enum(["sprite", "puppet", "score", "run", "postcard"]),
  title: z.string().max(100).default("Untitled"),
  version: z.number().int().min(1).max(100000).default(1),
  contentHash: z.string().min(1).max(128),
  recipe: z.record(z.string(), z.unknown()),
  palette: z.array(z.string()).max(16).optional(),
  license: z.string().max(64).optional(),
  updatedAt: z.number().optional()
});

const CreateShareSchema = z.object({
  creationId: z.string().min(1).max(120),
  visibility: z.enum(["unlisted", "private"]).default("unlisted"),
  turnstileToken: z.string().min(1).max(2048),
  title: z.string().min(1).max(80),
  moduleKind: z.enum(["sprite", "puppet", "score", "run", "postcard"]).default("sprite"),
  palette: z.array(z.string()).max(12).default([]),
  stillDataUrl: z.string().max(150_000).optional()
});

const ReportSchema = z.object({
  shareId: z.string().min(1).max(64),
  reason: z.string().min(3).max(500)
});

const MetricsBatchSchema = z.object({
  v: z.literal(1),
  events: z
    .array(
      z.object({
        v: z.literal(1),
        group: z.enum(["vitals", "loading", "module", "sensor", "pairing", "rendering", "error"]),
        name: z.string().min(1).max(48),
        value: z.number().finite().optional(),
        tag: z.string().max(32).optional(),
        deviceClass: z.enum(["phone", "tablet", "desktop"]),
        viewportBucket: z.enum(["compact", "medium", "expanded", "large"]),
        release: z.string().max(32)
      })
    )
    .min(1)
    .max(25)
});

export async function handleHealthz(env: Env): Promise<Response> {
  return jsonResponse({
    status: "ok",
    app: env.APP_NAME || "Emberloom",
    release: env.RELEASE_ID || "0.1.1",
    time: new Date().toISOString()
  });
}

export async function handleMetricsBeacon(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const ok = await checkRateLimit(env, `metrics:${ip}`, 120, 60);
  if (!ok) return new Response(null, { status: 429 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }

  const parsed = MetricsBatchSchema.safeParse(json);
  if (!parsed.success) {
    return jsonResponse({ error: "Invalid metrics payload" }, 400);
  }

  const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? "XX";

  if (env.METRICS) {
    for (const ev of parsed.data.events) {
      env.METRICS.writeDataPoint({
        blobs: [
          ev.group,
          ev.name,
          ev.tag ?? "",
          ev.deviceClass,
          ev.viewportBucket,
          country,
          ev.release
        ],
        doubles: [ev.value ?? 0, 1],
        indexes: [ev.group]
      });
    }
  }

  return new Response(null, { status: 204 });
}

export async function handleApiRoute(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const isSecure = url.protocol === "https:";

  if (!requireCsrfHeader(request)) {
    return jsonResponse({ error: "Missing CSRF protection header" }, 403);
  }

  // POST /api/auth/nonce
  if (request.method === "POST" && path === "/api/auth/nonce") {
    const nonce = randomId(16);
    await env.CONFIG.put(`nonce:${nonce}`, "1", { expirationTtl: 600 });
    return jsonResponse({ nonce });
  }

  // POST /api/auth/google
  if (request.method === "POST" && path === "/api/auth/google") {
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await checkRateLimit(env, `auth:${ip}`, 30, 300))) {
      return jsonResponse({ error: "Too many sign-in attempts" }, 429);
    }

    const body = GoogleAuthSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonResponse({ error: "Invalid auth payload" }, 400);

    const nonceValid = await env.CONFIG.get(`nonce:${body.data.nonce}`);
    if (!nonceValid) return jsonResponse({ error: "Expired or unknown sign-in nonce" }, 401);
    await env.CONFIG.delete(`nonce:${body.data.nonce}`);

    let claims;
    try {
      claims = await verifyGoogleToken(body.data.idToken, body.data.nonce, env);
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : "Token rejected" }, 401);
    }

    await ensureSchema(env.DB);
    const subHash = await hashGoogleSub(claims.sub, env.SUB_SALT || "emberloom-sub-salt-v1");
    let account = await env.DB.prepare(
      "SELECT id, display_name, quota_bytes FROM accounts WHERE google_sub_hash = ?"
    )
      .bind(subHash)
      .first<{ id: string; display_name: string | null; quota_bytes: number }>();

    if (!account) {
      const id = randomId(12);
      const displayName = (claims.name ?? "Dusk creator").slice(0, 48);
      await env.DB.prepare(
        "INSERT INTO accounts (id, google_sub_hash, display_name, created_at) VALUES (?, ?, ?, ?)"
      )
        .bind(id, subHash, displayName, Date.now())
        .run();
      account = { id, display_name: displayName, quota_bytes: 524_288_000 };
    }

    const sessionId = randomId(24);
    const now = Date.now();
    const ttlSeconds = 30 * 24 * 60 * 60;
    const session: SessionRecord = {
      accountId: account.id,
      displayName: account.display_name ?? "Dusk creator",
      createdAt: now,
      expiresAt: now + ttlSeconds * 1000
    };
    await env.CONFIG.put(`sess:${sessionId}`, JSON.stringify(session), {
      expirationTtl: ttlSeconds
    });

    const cookie = buildCookie("dl_session", sessionId, {
      maxAge: ttlSeconds,
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecure
    });

    return jsonResponse(
      {
        signedIn: true,
        accountId: account.id,
        displayName: session.displayName,
        quotaBytes: account.quota_bytes,
        googleClientId: env.GOOGLE_CLIENT_ID || "",
        turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
        turnstileTestMode: env.TURNSTILE_TEST_MODE === "true"
      },
      200,
      { "set-cookie": cookie }
    );
  }

  // POST /api/auth/signout
  if (request.method === "POST" && path === "/api/auth/signout") {
    const active = await getSession(request, env);
    if (active) {
      await env.CONFIG.delete(`sess:${active.sessionId}`);
    }
    const clear = buildCookie("dl_session", "", {
      maxAge: 0,
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecure
    });
    return jsonResponse({ signedIn: false }, 200, { "set-cookie": clear });
  }

  // GET /api/me
  if (request.method === "GET" && path === "/api/me") {
    const active = await getSession(request, env);
    if (!active) {
      return jsonResponse({
        signedIn: false,
        googleClientId: env.GOOGLE_CLIENT_ID || "",
        turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
        turnstileTestMode: env.TURNSTILE_TEST_MODE === "true"
      });
    }
    await ensureSchema(env.DB);
    const acct = await env.DB.prepare("SELECT quota_bytes FROM accounts WHERE id = ?")
      .bind(active.session.accountId)
      .first<{ quota_bytes: number }>();

    return jsonResponse({
      signedIn: true,
      accountId: active.session.accountId,
      displayName: active.session.displayName,
      quotaBytes: acct?.quota_bytes ?? 524_288_000,
      googleClientId: env.GOOGLE_CLIENT_ID || "",
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
      turnstileTestMode: env.TURNSTILE_TEST_MODE === "true"
    });
  }

  // POST /api/reports (anonymous moderation report allowed without sign-in)
  if (request.method === "POST" && path === "/api/reports") {
    const body = ReportSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return jsonResponse({ error: "Invalid report" }, 400);
    await ensureSchema(env.DB);
    await env.DB.prepare(
      "INSERT INTO reports (id, share_id, reason, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(randomId(10), body.data.shareId, body.data.reason, Date.now())
      .run();
    return jsonResponse({ reported: true }, 201);
  }

  // Authenticated routes below
  const active = await getSession(request, env);
  if (!active) {
    return jsonResponse({ error: "Sign in with Google to access cloud sync or sharing" }, 401);
  }
  const accountId = active.session.accountId;

  // PUT /api/creations/:id
  if (request.method === "PUT" && path.startsWith("/api/creations/")) {
    const id = decodeURIComponent(path.slice("/api/creations/".length));
    const parsed = CreationSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success || parsed.data.id !== id) {
      return jsonResponse({ error: "Invalid creation payload" }, 400);
    }
    await ensureSchema(env.DB);
    const now = Date.now();
    const recipeJson = JSON.stringify({
      ...parsed.data.recipe,
      palette: parsed.data.palette ?? [],
      license: parsed.data.license ?? "CC-BY-4.0"
    });
    await env.DB.prepare(
      `INSERT INTO creations (id, account_id, kind, title, version, content_hash, recipe_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         kind = excluded.kind,
         title = excluded.title,
         version = MAX(creations.version, excluded.version),
         content_hash = excluded.content_hash,
         recipe_json = excluded.recipe_json,
         updated_at = excluded.updated_at,
         deleted_at = NULL
       WHERE creations.account_id = excluded.account_id`
    )
      .bind(
        id,
        accountId,
        parsed.data.kind,
        parsed.data.title,
        parsed.data.version,
        parsed.data.contentHash,
        recipeJson,
        now
      )
      .run();
    return jsonResponse({ id, updatedAt: now });
  }

  // PUT /api/blobs/:hash
  if (request.method === "PUT" && path.startsWith("/api/blobs/")) {
    const hash = decodeURIComponent(path.slice("/api/blobs/".length));
    if (!/^[a-f0-9]{64}$/.test(hash)) {
      return jsonResponse({ error: "Invalid SHA-256 hash" }, 400);
    }
    const buf = new Uint8Array(await request.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_BLOB_BYTES) {
      return jsonResponse({ error: "Blob exceeds allowed size" }, 413);
    }
    const actual = await sha256Hex(buf);
    if (actual !== hash) {
      return jsonResponse({ error: "Blob hash mismatch" }, 400);
    }
    await env.BLOBS.put(`blobs/${accountId}/${hash}`, buf);
    return jsonResponse({ hash, size: buf.byteLength }, 201);
  }

  // GET /api/sync?since=
  if (request.method === "GET" && path === "/api/sync") {
    const since = Number(url.searchParams.get("since") ?? "0") || 0;
    await ensureSchema(env.DB);
    const { results } = await env.DB.prepare(
      `SELECT id, kind, title, version, content_hash, recipe_json, updated_at
       FROM creations
       WHERE account_id = ? AND updated_at > ? AND deleted_at IS NULL
       ORDER BY updated_at DESC LIMIT 200`
    )
      .bind(accountId, since)
      .all<{
        id: string;
        kind: string;
        title: string;
        version: number;
        content_hash: string;
        recipe_json: string;
        updated_at: number;
      }>();

    const creations = (results ?? []).map((r) => {
      const rec = JSON.parse(r.recipe_json) as Record<string, unknown>;
      return {
        id: r.id,
        kind: r.kind,
        title: r.title,
        version: r.version,
        schemaVersion: "1.0.0",
        contentHash: r.content_hash,
        createdAt: r.updated_at,
        updatedAt: r.updated_at,
        recipe: rec,
        palette: Array.isArray(rec.palette) ? rec.palette : [],
        license: typeof rec.license === "string" ? rec.license : "CC-BY-4.0"
      };
    });

    return jsonResponse({ creations, cursor: Date.now() });
  }

  // POST /api/shares
  if (request.method === "POST" && path === "/api/shares") {
    const parsed = CreateShareSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return jsonResponse({ error: "Invalid share request" }, 400);

    const tsValid = await verifyTurnstileToken(parsed.data.turnstileToken, env, {
      remoteIp: request.headers.get("cf-connecting-ip"),
      expectedAction: "share_create",
      requestHostname: url.hostname
    });
    if (!tsValid) {
      return jsonResponse({ error: "Turnstile verification failed" }, 403);
    }

    await ensureSchema(env.DB);
    const now = Date.now();
    const shareId = randomId(12); // 96 bits entropy
    const recipePayload = {
      palette: parsed.data.palette,
      stillDataUrl: parsed.data.stillDataUrl ?? null
    };
    const recipeJson = JSON.stringify(recipePayload);
    const contentHash = await sha256Hex(
      new TextEncoder().encode(`${parsed.data.title}:${recipeJson}`)
    );

    // Ensure creation record exists in D1 for this account
    await env.DB.prepare(
      `INSERT INTO creations (id, account_id, kind, title, version, content_hash, recipe_json, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         content_hash = excluded.content_hash,
         recipe_json = excluded.recipe_json,
         updated_at = excluded.updated_at`
    )
      .bind(
        parsed.data.creationId,
        accountId,
        parsed.data.moduleKind,
        parsed.data.title,
        contentHash,
        recipeJson,
        now
      )
      .run();

    await env.DB.prepare(
      "INSERT INTO shares (id, creation_id, visibility, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(shareId, parsed.data.creationId, parsed.data.visibility, now)
      .run();

    // Pre-render OG image on first share so crawlers never wait on a cold render
    await preRenderAndCacheOg(env, contentHash, {
      title: parsed.data.title,
      moduleKind: parsed.data.moduleKind,
      palette: parsed.data.palette,
      stillDataUrl: parsed.data.stillDataUrl
    });

    return jsonResponse(
      {
        id: shareId,
        url: `/s/${shareId}`,
        ogUrl: `/og/${shareId}.png`,
        visibility: parsed.data.visibility
      },
      201
    );
  }

  // DELETE /api/shares/:id
  if (request.method === "DELETE" && path.startsWith("/api/shares/")) {
    const shareId = decodeURIComponent(path.slice("/api/shares/".length));
    await ensureSchema(env.DB);
    const row = await env.DB.prepare(
      `SELECT s.id, c.content_hash, c.account_id
       FROM shares s JOIN creations c ON c.id = s.creation_id
       WHERE s.id = ?`
    )
      .bind(shareId)
      .first<{ id: string; content_hash: string; account_id: string }>();

    if (!row || row.account_id !== accountId) {
      return jsonResponse({ error: "Share not found" }, 404);
    }

    await env.DB.prepare("UPDATE shares SET revoked_at = ? WHERE id = ?")
      .bind(Date.now(), shareId)
      .run();
    await purgeOgCache(env, url.origin, shareId, row.content_hash);
    return jsonResponse({ unshared: true });
  }

  // POST /api/account/delete
  if (request.method === "POST" && path === "/api/account/delete") {
    await ensureSchema(env.DB);
    const listed = await env.BLOBS.list({ prefix: `blobs/${accountId}/` });
    for (const obj of listed.objects) {
      await env.BLOBS.delete(obj.key);
    }
    await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
    await env.CONFIG.delete(`sess:${active.sessionId}`);
    const clear = buildCookie("dl_session", "", {
      maxAge: 0,
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecure
    });
    return jsonResponse({ deleted: true }, 200, { "set-cookie": clear });
  }

  return jsonResponse({ error: "Not found" }, 404);
}
