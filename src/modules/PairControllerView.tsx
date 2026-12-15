import { useEffect, useRef, useState } from "react";
import { joinPairRoom, PairChannel } from "../lib/pairing";
import { isOrientationSupported, requestOrientationPermission, TiltFilter } from "../lib/sensors";

interface PairControllerViewProps {
  initialCode?: string;
  onNavigate: (path: string) => void;
}

export function PairControllerView({ initialCode = "", onNavigate }: PairControllerViewProps) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [guestLabel, setGuestLabel] = useState("Handheld controller");
  const [status, setStatus] = useState<
    "idle" | "connecting" | "waiting" | "paired" | "disconnected"
  >("idle");
  const [hostLabel, setHostLabel] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [tiltOn, setTiltOn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const channelRef = useRef<PairChannel | null>(null);
  const tiltRef = useRef(new TiltFilter());
  const lastOrientationRef = useRef({ beta: 45, gamma: 0 });
  const buttonsRef = useRef(0);

  useEffect(() => {
    return () => {
      channelRef.current?.close(true);
    };
  }, []);

  const sendState = (steerX: number, steerY: number, q: [number, number, number, number]) => {
    channelRef.current?.sendPacket({
      v: 1,
      t: Date.now(),
      q,
      b: buttonsRef.current,
      p: [steerX, steerY]
    });
  };

  useEffect(() => {
    if (!tiltOn || status !== "paired") return;
    const onOrient = (e: DeviceOrientationEvent) => {
      const beta = e.beta ?? 45;
      const gamma = e.gamma ?? 0;
      lastOrientationRef.current = { beta, gamma };
      const smoothed = tiltRef.current.update({
        alpha: e.alpha ?? 0,
        beta,
        gamma
      });
      sendState(smoothed.x, smoothed.y, smoothed.q);
    };
    window.addEventListener("deviceorientation", onOrient);
    return () => window.removeEventListener("deviceorientation", onOrient);
  }, [tiltOn, status]);

  const handleJoin = async () => {
    setError(null);
    setStatus("connecting");
    try {
      const joined = await joinPairRoom(code, guestLabel);
      setHostLabel(joined.hostLabel);
      const ch = new PairChannel({
        onStatus: (s) => setStatus(s),
        onPacket: () => {},
        onLatency: (ms) => setLatencyMs(ms),
        onError: (msg) => setError(msg)
      });
      channelRef.current = ch;
      ch.connect(joined.roomId, "guest", joined.guestSecret, guestLabel);
    } catch (e) {
      setStatus("idle");
      setError(e instanceof Error ? e.message : "Could not connect to pairing room.");
    }
  };

  const handleEnableTilt = async () => {
    if (!isOrientationSupported()) return;
    const res = await requestOrientationPermission();
    if (res === "granted") {
      setTiltOn(true);
    }
  };

  return (
    <section className="module-shell" aria-labelledby="controller-heading">
      <header className="module-header">
        <div>
          <h1 id="controller-heading" className="module-title">
            Phone Controller
          </h1>
          <p
            style={{
              margin: "2px 0 0",
              color: "var(--color-text-muted)",
              fontSize: "var(--type-size-small)"
            }}
          >
            Steer Skyline and Atelier directly from your phone without signing in.
          </p>
        </div>
        <div className="module-header-actions">
          <span
            className="status-chip"
            data-active={status === "paired" ? "true" : "false"}
            data-testid="controller-status"
          >
            {status === "paired"
              ? `Paired with ${hostLabel ?? "screen"}${latencyMs ? ` · ${latencyMs} ms` : ""}`
              : status}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => onNavigate("/atelier")}>
            Open studio
          </button>
        </div>
      </header>

      {error ? (
        <p role="alert" style={{ color: "var(--color-danger)", margin: 0 }}>
          {error}
        </p>
      ) : null}

      {status !== "paired" ? (
        <div className="panel-card" style={{ maxInlineSize: "420px" }}>
          <label htmlFor="join-code" className="control-label">
            Six-character code
          </label>
          <input
            id="join-code"
            type="text"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABC123"
            data-testid="pair-code-input"
            style={{
              padding: "12px",
              fontSize: "1.3rem",
              letterSpacing: "0.2em",
              fontFamily: "var(--type-font-pixel)",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--color-border)",
              background: "var(--color-surface)"
            }}
          />

          <label htmlFor="guest-label" className="control-label">
            Friendly controller label
          </label>
          <input
            id="guest-label"
            type="text"
            maxLength={28}
            value={guestLabel}
            onChange={(e) => setGuestLabel(e.target.value)}
            style={{
              padding: "10px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--color-border)",
              background: "var(--color-surface)"
            }}
          />

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void handleJoin()}
            disabled={code.trim().length < 4}
            data-testid="pair-join-btn"
          >
            Connect controller
          </button>
        </div>
      ) : (
        <div className="panel-card" style={{ gap: "16px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handleEnableTilt()}
              data-testid="controller-enable-tilt-btn"
            >
              {tiltOn ? "Tilt active" : "Enable tilt"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                tiltRef.current.calibrate(
                  lastOrientationRef.current.beta,
                  lastOrientationRef.current.gamma
                )
              }
            >
              Calibrate neutral
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                channelRef.current?.close(true);
                setStatus("disconnected");
              }}
              data-testid="controller-unpair-btn"
            >
              Unpair
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <button
              type="button"
              className="btn"
              style={{ minBlockSize: "72px" }}
              onPointerDown={() => sendState(-1, 0, [0, -0.4, 0, 0.9])}
              onPointerUp={() => sendState(0, 0, [0, 0, 0, 1])}
              onClick={() => sendState(-1, 0, [0, -0.4, 0, 0.9])}
              data-testid="controller-left-btn"
            >
              Steer left
            </button>
            <button
              type="button"
              className="btn"
              style={{ minBlockSize: "72px" }}
              onPointerDown={() => sendState(1, 0, [0, 0.4, 0, 0.9])}
              onPointerUp={() => sendState(0, 0, [0, 0, 0, 1])}
              onClick={() => sendState(1, 0, [0, 0.4, 0, 0.9])}
              data-testid="controller-right-btn"
            >
              Steer right
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ minBlockSize: "76px" }}
              onPointerDown={() => {
                buttonsRef.current |= 1;
                sendState(0, 0, [0, 0, 0, 1]);
              }}
              onPointerUp={() => {
                buttonsRef.current &= ~1;
                sendState(0, 0, [0, 0, 0, 1]);
              }}
            >
              Swing rope
            </button>
            <button
              type="button"
              className="btn"
              style={{ minBlockSize: "76px" }}
              onPointerDown={() => {
                buttonsRef.current |= 2;
                sendState(0, 0, [0, 0, 0, 1]);
              }}
              onPointerUp={() => {
                buttonsRef.current &= ~2;
                sendState(0, 0, [0, 0, 0, 1]);
              }}
            >
              Climb wall
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
