import { DurableObject } from "cloudflare:workers";
import type { Env } from "../types";
import { jsonResponse, randomId } from "../lib/security";

interface RoomMeta {
  code: string;
  hostLabel: string;
  hostSecret: string;
  guestLabel?: string;
  guestSecret?: string;
  createdAt: number;
  expiresAt: number;
  joinedAt?: number;
  lastActivityAt: number;
  lastPacket?: string;
}

const CODE_TTL_MS = 5 * 60 * 1000;
const IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_MSG_BYTES = 4096;

/**
 * Hibernating-WebSocket Durable Object coordinating a two-peer phone-to-desktop pairing room.
 */
export class PairRoom extends DurableObject<Env> {
  private msgWindowStart = 0;
  private msgCount = 0;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/init") {
      const body = (await request.json()) as { code: string; hostLabel: string; ttlMs?: number };
      const now = Date.now();
      const ttl = typeof body.ttlMs === "number" && body.ttlMs > 0 ? body.ttlMs : CODE_TTL_MS;
      const meta: RoomMeta = {
        code: body.code,
        hostLabel: (body.hostLabel || "Studio screen").slice(0, 28),
        hostSecret: randomId(16),
        createdAt: now,
        expiresAt: now + ttl,
        lastActivityAt: now
      };
      await this.ctx.storage.put("meta", meta);
      await this.ctx.storage.setAlarm(meta.expiresAt);
      return jsonResponse({
        code: meta.code,
        hostSecret: meta.hostSecret,
        expiresAt: meta.expiresAt
      });
    }

    if (request.method === "POST" && url.pathname === "/join") {
      const meta = await this.ctx.storage.get<RoomMeta>("meta");
      if (!meta) return jsonResponse({ error: "Pairing code expired or closed" }, 410);

      const now = Date.now();
      if (!meta.joinedAt && now > meta.expiresAt) {
        await this.ctx.storage.deleteAll();
        return jsonResponse({ error: "Pairing code expired" }, 410);
      }

      const body = (await request.json()) as { guestLabel?: string; guestSecret?: string };

      // Allow same guest to reconnect within 90 seconds using guestSecret
      if (meta.guestSecret) {
        const withinReconnect = now - meta.lastActivityAt <= 90_000;
        if (body.guestSecret && body.guestSecret === meta.guestSecret && withinReconnect) {
          meta.lastActivityAt = now;
          await this.ctx.storage.put("meta", meta);
          return jsonResponse({ guestSecret: meta.guestSecret, hostLabel: meta.hostLabel });
        }
        // Strictly reject a third peer
        return jsonResponse({ error: "Pairing room already has two peers" }, 409);
      }

      meta.guestLabel = (body.guestLabel || "Handheld controller").slice(0, 28);
      meta.guestSecret = randomId(16);
      meta.joinedAt = now;
      meta.lastActivityAt = now;
      await this.ctx.storage.put("meta", meta);
      await this.ctx.storage.setAlarm(now + IDLE_TTL_MS);

      return jsonResponse({
        guestSecret: meta.guestSecret,
        hostLabel: meta.hostLabel
      });
    }

    if (url.pathname === "/ws" && request.headers.get("Upgrade") === "websocket") {
      const meta = await this.ctx.storage.get<RoomMeta>("meta");
      if (!meta) return new Response("Room not found", { status: 404 });

      const role = url.searchParams.get("role");
      const secret = url.searchParams.get("secret");
      if (role !== "host" && role !== "guest") {
        return new Response("Invalid role", { status: 400 });
      }
      if (role === "host" && secret !== meta.hostSecret) {
        return new Response("Unauthorized host", { status: 403 });
      }
      if (role === "guest" && secret !== meta.guestSecret) {
        return new Response("Unauthorized guest", { status: 403 });
      }

      const existing = this.ctx.getWebSockets(role);
      for (const oldSock of existing) {
        oldSock.close(1000, "Replaced by reconnect");
      }

      const pair = new WebSocketPair();
      const [client, server] = [pair[0], pair[1]];
      this.ctx.acceptWebSocket(server, [role]);

      // Notify peers & replay last packet on reconnect
      const otherRole = role === "host" ? "guest" : "host";
      const label = role === "host" ? meta.hostLabel : (meta.guestLabel ?? "Paired controller");
      for (const peer of this.ctx.getWebSockets(otherRole)) {
        peer.send(JSON.stringify({ type: "peer_joined", role, label }));
      }
      if (role === "host" && meta.guestLabel && this.ctx.getWebSockets("guest").length > 0) {
        server.send(JSON.stringify({ type: "peer_joined", role: "guest", label: meta.guestLabel }));
      }
      if (role === "guest") {
        server.send(JSON.stringify({ type: "peer_joined", role: "host", label: meta.hostLabel }));
      }
      if (meta.lastPacket) {
        server.send(meta.lastPacket);
      }

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const text = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (text.length > MAX_MSG_BYTES) {
      ws.close(1009, "Message too large");
      return;
    }

    // 60 messages/sec rate limit per room
    const now = Date.now();
    if (now - this.msgWindowStart >= 1000) {
      this.msgWindowStart = now;
      this.msgCount = 0;
    }
    this.msgCount++;
    if (this.msgCount > 65) return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === "ping") {
      ws.send(JSON.stringify({ type: "pong", t: parsed.t }));
      return;
    }

    const tags = this.ctx.getTags(ws);
    const senderRole = tags[0] === "host" ? "host" : "guest";
    const targetRole = senderRole === "host" ? "guest" : "host";

    if (parsed.type === "bye") {
      for (const sock of this.ctx.getWebSockets()) {
        try {
          sock.send(JSON.stringify({ type: "bye" }));
          sock.close(1000, "Unpaired");
        } catch {
          // ignore
        }
      }
      await this.ctx.storage.deleteAll();
      return;
    }

    const meta = await this.ctx.storage.get<RoomMeta>("meta");
    if (meta) {
      meta.lastActivityAt = now;
      if (parsed.type === "ctrl") {
        meta.lastPacket = text;
      }
      await this.ctx.storage.put("meta", meta);
      await this.ctx.storage.setAlarm(now + IDLE_TTL_MS);
    }

    for (const peer of this.ctx.getWebSockets(targetRole)) {
      peer.send(text);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const tags = this.ctx.getTags(ws);
    if (tags[0] === "host") {
      // Host closing destroys the room per spec
      for (const peer of this.ctx.getWebSockets("guest")) {
        try {
          peer.send(JSON.stringify({ type: "bye" }));
          peer.close(1000, "Host left");
        } catch {
          // ignore
        }
      }
      await this.ctx.storage.deleteAll();
    }
  }

  async alarm(): Promise<void> {
    for (const sock of this.ctx.getWebSockets()) {
      try {
        sock.send(JSON.stringify({ type: "bye" }));
        sock.close(1000, "Room expired");
      } catch {
        // ignore
      }
    }
    await this.ctx.storage.deleteAll();
  }
}
