import { recordMetric } from "./telemetry";

export interface ControllerPacket {
  v: 1;
  t: number;
  q: [number, number, number, number];
  b: number; // bitmask: 1=swing, 2=climb, 4=boost, 8=calibrate
  p?: [number, number]; // steerX, steerY
  f?: { blink?: number; mouth?: number; pitchHz?: number };
}

export interface PairRoomCreated {
  roomId: string;
  code: string;
  hostSecret: string;
  expiresAt: number;
}

export interface PairRoomJoined {
  roomId: string;
  guestSecret: string;
  hostLabel: string;
}

export interface PairSessionCallbacks {
  onStatus: (
    status: "connecting" | "waiting" | "paired" | "disconnected",
    peerLabel?: string
  ) => void;
  onPacket: (packet: ControllerPacket) => void;
  onLatency: (ms: number) => void;
  onError: (msg: string) => void;
}

export async function createPairRoom(
  hostLabel: string,
  turnstileToken = "test-pass-token"
): Promise<PairRoomCreated> {
  const res = await fetch("/pair/rooms", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "X-Emberloom-CSRF": "1" },
    body: JSON.stringify({ hostLabel: hostLabel.slice(0, 28) || "Studio screen", turnstileToken })
  });
  if (!res.ok) {
    throw new Error("Could not create pairing room");
  }
  recordMetric("pairing", "room_created");
  return (await res.json()) as PairRoomCreated;
}

export async function joinPairRoom(code: string, guestLabel: string): Promise<PairRoomJoined> {
  const res = await fetch("/pair/join", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "X-Emberloom-CSRF": "1" },
    body: JSON.stringify({
      code: code.trim().toUpperCase(),
      guestLabel: guestLabel.slice(0, 28) || "Handheld controller"
    })
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: "Join failed" }))) as { error?: string };
    throw new Error(err.error ?? "Could not join pairing room");
  }
  recordMetric("pairing", "room_joined");
  return (await res.json()) as PairRoomJoined;
}

export class PairChannel {
  private ws: WebSocket | null = null;
  private lastSendMs = 0;
  private readonly minIntervalMs = Math.floor(1000 / 60); // 60 Hz max rate limit
  private closed = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly callbacks: PairSessionCallbacks;

  constructor(callbacks: PairSessionCallbacks) {
    this.callbacks = callbacks;
  }

  connect(roomId: string, role: "host" | "guest", secret: string, label: string): void {
    this.closed = false;
    this.callbacks.onStatus("connecting");
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}/pair/ws?room=${encodeURIComponent(roomId)}&role=${role}&secret=${encodeURIComponent(secret)}&label=${encodeURIComponent(label)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.callbacks.onStatus(role === "host" ? "waiting" : "paired");
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
        }
      }, 4000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        if (msg.type === "peer_joined") {
          recordMetric("pairing", "connected", undefined, "relay");
          this.callbacks.onStatus("paired", String(msg.label ?? "Paired device"));
        } else if (msg.type === "pong" && typeof msg.t === "number") {
          this.callbacks.onLatency(Math.max(1, Date.now() - msg.t));
        } else if (msg.type === "ctrl" && msg.packet) {
          this.callbacks.onPacket(msg.packet as ControllerPacket);
        } else if (msg.type === "bye") {
          this.close(false);
        }
      } catch {
        // drop malformed message
      }
    };

    ws.onerror = () => {
      this.callbacks.onError("Pairing channel interrupted.");
    };

    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.callbacks.onStatus("disconnected");
    };
  }

  sendPacket(packet: ControllerPacket): void {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const now = performance.now();
    if (now - this.lastSendMs < this.minIntervalMs) return;
    this.lastSendMs = now;
    this.ws.send(JSON.stringify({ type: "ctrl", packet }));
  }

  close(sendBye = true): void {
    this.closed = true;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN && sendBye) {
      try {
        this.ws.send(JSON.stringify({ type: "bye" }));
      } catch {
        // ignore
      }
    }
    this.ws?.close();
    this.ws = null;
    this.callbacks.onStatus("disconnected");
  }
}
