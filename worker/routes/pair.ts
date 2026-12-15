import { z } from "zod";
import type { Env } from "../types";
import { verifyTurnstileToken } from "../lib/turnstile";
import {
  buildCookie,
  jsonResponse,
  randomId,
  randomPairCode,
  requireCsrfHeader
} from "../lib/security";

const CreateRoomSchema = z.object({
  hostLabel: z.string().max(28).default("Studio screen"),
  turnstileToken: z.string().min(1).max(2048).default("1x00000000000000000000AA"),
  ttlMs: z.number().int().min(100).max(300_000).optional()
});

const JoinRoomSchema = z.object({
  code: z.string().min(4).max(8),
  guestLabel: z.string().max(28).default("Handheld controller"),
  guestSecret: z.string().max(128).optional()
});

export async function handlePairRoute(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const isSecure = url.protocol === "https:";

  // WebSocket upgrade (GET /pair/ws?room=...&role=...&secret=...)
  if (request.method === "GET" && path === "/pair/ws") {
    const roomId = url.searchParams.get("room");
    if (!roomId) return new Response("Missing room id", { status: 400 });
    const id = env.PAIR_ROOM.idFromName(roomId);
    const stub = env.PAIR_ROOM.get(id);
    const forwardUrl = new URL(request.url);
    forwardUrl.pathname = "/ws";
    return stub.fetch(new Request(forwardUrl.toString(), request));
  }

  if (!requireCsrfHeader(request)) {
    return jsonResponse({ error: "Missing CSRF header" }, 403);
  }

  // POST /pair/rooms
  if (request.method === "POST" && path === "/pair/rooms") {
    const parsed = CreateRoomSchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) return jsonResponse({ error: "Invalid pairing room request" }, 400);

    const tsOk = await verifyTurnstileToken(parsed.data.turnstileToken, env, {
      remoteIp: request.headers.get("cf-connecting-ip"),
      expectedAction: "pair_create",
      requestHostname: url.hostname
    });
    if (!tsOk) return jsonResponse({ error: "Turnstile check failed" }, 403);

    const roomId = randomId(12);
    const code = randomPairCode();
    const id = env.PAIR_ROOM.idFromName(roomId);
    const stub = env.PAIR_ROOM.get(id);

    const initRes = await stub.fetch("https://pair.invalid/init", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code,
        hostLabel: parsed.data.hostLabel,
        ttlMs: parsed.data.ttlMs
      })
    });
    const initData = (await initRes.json()) as {
      code: string;
      hostSecret: string;
      expiresAt: number;
    };

    // Map short 6-char code -> roomId in KV (expires in 5 minutes)
    await env.CONFIG.put(`paircode:${code}`, roomId, { expirationTtl: 300 });

    const pairCookie = buildCookie("dl_pair", `${roomId}:${initData.hostSecret}`, {
      maxAge: 1800,
      httpOnly: true,
      sameSite: "Strict",
      secure: isSecure
    });

    return jsonResponse(
      {
        roomId,
        code,
        hostSecret: initData.hostSecret,
        expiresAt: initData.expiresAt
      },
      201,
      { "set-cookie": pairCookie }
    );
  }

  // POST /pair/join
  if (request.method === "POST" && path === "/pair/join") {
    const parsed = JoinRoomSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return jsonResponse({ error: "Invalid join request" }, 400);

    const code = parsed.data.code.trim().toUpperCase();
    const roomId = await env.CONFIG.get(`paircode:${code}`);
    if (!roomId) {
      return jsonResponse({ error: "Pairing code not found or expired" }, 404);
    }

    const id = env.PAIR_ROOM.idFromName(roomId);
    const stub = env.PAIR_ROOM.get(id);
    const joinRes = await stub.fetch("https://pair.invalid/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        guestLabel: parsed.data.guestLabel,
        guestSecret: parsed.data.guestSecret
      })
    });

    if (!joinRes.ok) {
      const errBody = await joinRes.text();
      return new Response(errBody, {
        status: joinRes.status,
        headers: { "content-type": "application/json; charset=utf-8" }
      });
    }

    const joined = (await joinRes.json()) as { guestSecret: string; hostLabel: string };
    const pairCookie = buildCookie("dl_pair", `${roomId}:${joined.guestSecret}`, {
      maxAge: 1800,
      httpOnly: true,
      sameSite: "Strict",
      secure: isSecure
    });

    return jsonResponse(
      {
        roomId,
        guestSecret: joined.guestSecret,
        hostLabel: joined.hostLabel
      },
      200,
      { "set-cookie": pairCookie }
    );
  }

  return jsonResponse({ error: "Not found" }, 404);
}
