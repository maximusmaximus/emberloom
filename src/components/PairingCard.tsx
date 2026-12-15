import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { InfoButton } from "./InfoButton";
import { renderQrSvgDataUrl } from "../lib/qr";
import { createPairRoom, type PairRoomCreated } from "../lib/pairing";
import { acquireTurnstileToken } from "../lib/turnstile";

interface PairingCardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pairedStatus: "disconnected" | "connecting" | "waiting" | "paired";
  peerLabel: string | null;
  latencyMs: number | null;
  turnstileSiteKey?: string;
  turnstileTestMode?: boolean;
  onRoomCreated: (room: PairRoomCreated, hostLabel: string) => void;
  onUnpair: () => void;
  onNavigate?: (path: string) => void;
}

export function PairingCard({
  open,
  onOpenChange,
  pairedStatus,
  peerLabel,
  latencyMs,
  turnstileSiteKey,
  turnstileTestMode,
  onRoomCreated,
  onUnpair,
  onNavigate
}: PairingCardProps) {
  const [hostLabel, setHostLabel] = useState("Studio screen");
  const [room, setRoom] = useState<PairRoomCreated | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnstileRef = useRef<HTMLDivElement | null>(null);

  const handleStartRoom = async () => {
    setBusy(true);
    setError(null);
    try {
      const turnstileToken = await acquireTurnstileToken({
        siteKey: turnstileSiteKey,
        testMode: turnstileTestMode,
        action: "pair_create",
        container: turnstileRef.current
      });
      const created = await createPairRoom(hostLabel, turnstileToken);
      setRoom(created);
      onRoomCreated(created, hostLabel);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start pairing room.");
    } finally {
      setBusy(false);
    }
  };

  const joinUrl = room ? `${window.location.origin}/p/${room.code}` : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-panel" aria-describedby="pair-desc">
          <div className="control-row" style={{ marginBlockEnd: "12px" }}>
            <Dialog.Title style={{ margin: 0, fontSize: "var(--type-size-h3)" }}>
              Pair a phone
            </Dialog.Title>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <InfoButton infoId="menu.pair" onNavigate={onNavigate} />
              <Dialog.Close asChild>
                <button type="button" className="btn btn-sm">
                  Close
                </button>
              </Dialog.Close>
            </div>
          </div>

          <p
            id="pair-desc"
            style={{
              margin: "0 0 12px",
              color: "var(--color-text-muted)",
              fontSize: "var(--type-size-small)"
            }}
          >
            Connect a phone as a gyro and touch controller for Skyline or Atelier. No account is
            needed and IP addresses are never shown.
          </p>

          <div className="panel-card" style={{ marginBlockEnd: "12px" }}>
            <label htmlFor="pair-host-label" className="control-label">
              Friendly screen label
            </label>
            <input
              id="pair-host-label"
              type="text"
              maxLength={28}
              value={hostLabel}
              onChange={(e) => setHostLabel(e.target.value)}
              style={{
                padding: "8px 10px",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--color-border)",
                background: "var(--color-surface)"
              }}
            />

            <div className="control-row">
              <span
                className="status-chip"
                data-active={pairedStatus === "paired" ? "true" : "false"}
              >
                {pairedStatus === "paired"
                  ? `Paired with ${peerLabel ?? "phone"}${latencyMs ? ` · ${latencyMs} ms` : ""}`
                  : pairedStatus === "waiting"
                    ? "Waiting for phone..."
                    : "Not paired"}
              </span>
              {pairedStatus === "paired" || pairedStatus === "waiting" ? (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onUnpair();
                    setRoom(null);
                  }}
                >
                  Unpair
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleStartRoom}
                  disabled={busy}
                  data-testid="create-pair-code-btn"
                >
                  {busy ? "Creating..." : "Create pairing code"}
                </button>
              )}
            </div>
          </div>

          {error ? (
            <p role="alert" style={{ color: "var(--color-danger)" }}>
              {error}
            </p>
          ) : null}

          <div ref={turnstileRef} aria-live="polite" style={{ marginBlockStart: "8px" }} />

          {room && joinUrl ? (
            <div className="panel-card" style={{ alignItems: "center", textAlign: "center" }}>
              <img
                src={renderQrSvgDataUrl(joinUrl)}
                alt={`Pairing QR code for ${room.code}`}
                width={152}
                height={152}
                style={{ borderRadius: "8px" }}
              />
              <div
                data-testid="pair-code-display"
                style={{
                  fontFamily: "var(--type-font-pixel)",
                  fontSize: "1.8rem",
                  letterSpacing: "0.24em",
                  color: "var(--color-accent)"
                }}
              >
                {room.code}
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--type-size-small)",
                  color: "var(--color-text-muted)"
                }}
              >
                Open <strong>{joinUrl}</strong> on your phone within 5 minutes.
              </p>
            </div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
