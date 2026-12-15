import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { InfoButton } from "./InfoButton";
import { renderQrSvgDataUrl } from "../lib/qr";
import {
  createOnlineShare,
  revokeOnlineShare,
  type SessionInfo,
  type ShareResponse
} from "../lib/api";
import { acquireTurnstileToken } from "../lib/turnstile";
import { exportDuskloomBundle, type CreationRecord } from "../lib/bundle";
import { recordMetric } from "../lib/telemetry";

interface ShareBarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  creation: CreationRecord;
  stillPngBytes?: Uint8Array;
  stillDataUrl?: string;
  session: SessionInfo;
  onRequestSignIn: () => void;
  onNavigate?: (path: string) => void;
}

export function ShareBar({
  open,
  onOpenChange,
  creation,
  stillPngBytes,
  stillDataUrl,
  session,
  onRequestSignIn,
  onNavigate
}: ShareBarProps) {
  const [title, setTitle] = useState(creation.title || "Lantern Dusk Creation");
  const [visibility, setVisibility] = useState<"unlisted" | "private">("unlisted");
  const [share, setShare] = useState<ShareResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnstileRef = useRef<HTMLDivElement | null>(null);

  const handleCreateLink = async () => {
    setBusy(true);
    setError(null);
    recordMetric("module", "share_pressed", undefined, creation.kind);
    try {
      const turnstileToken = await acquireTurnstileToken({
        siteKey: session.turnstileSiteKey,
        testMode: session.turnstileTestMode,
        action: "share_create",
        container: turnstileRef.current
      });
      const res = await createOnlineShare({
        creationId: creation.id,
        visibility,
        turnstileToken,
        title: title.trim() || "Emberloom Creation",
        moduleKind: creation.kind,
        palette: creation.palette,
        stillDataUrl
      });
      setShare(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create share link.");
    } finally {
      setBusy(false);
    }
  };

  const handleUnshare = async () => {
    if (!share) return;
    setBusy(true);
    setError(null);
    try {
      await revokeOnlineShare(share.id);
      setShare(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not unshare.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!share) return;
    const fullUrl = new URL(share.url, window.location.origin).toString();
    await navigator.clipboard?.writeText(fullUrl).catch(() => {});
    setCopied(true);
    recordMetric("module", "share_link_copied", undefined, creation.kind);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSystemShare = async () => {
    if (!share || typeof navigator.share !== "function") return;
    const fullUrl = new URL(share.url, window.location.origin).toString();
    await navigator.share({ title, text: "Made with Emberloom", url: fullUrl }).catch(() => {});
  };

  const handleDownloadCard = () => {
    if (!stillPngBytes && !stillDataUrl) return;
    const a = document.createElement("a");
    if (stillPngBytes) {
      const copy = new Uint8Array(stillPngBytes.byteLength);
      copy.set(stillPngBytes);
      a.href = URL.createObjectURL(new Blob([copy], { type: "image/png" }));
    } else if (stillDataUrl) {
      a.href = stillDataUrl;
    }
    a.download = `${(title || "emberloom-card").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    a.click();
  };

  const handleDownloadBundle = async () => {
    const zip = await exportDuskloomBundle({
      creation: { ...creation, title },
      assets: stillPngBytes ? { "preview.png": stillPngBytes } : {},
      postcard: { title, credits: "Made with Emberloom", stillPng: stillPngBytes }
    });
    const copy = new Uint8Array(zip.byteLength);
    copy.set(zip);
    const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${creation.id}.duskloom`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const fullShareUrl = share ? new URL(share.url, window.location.origin).toString() : null;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-panel" aria-describedby="postcard-desc">
          <div className="control-row" style={{ marginBlockEnd: "12px" }}>
            <Dialog.Title style={{ margin: 0, fontSize: "var(--type-size-h3)" }}>
              Share Postcard
            </Dialog.Title>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <InfoButton infoId="module.postcard" onNavigate={onNavigate} />
              <Dialog.Close asChild>
                <button type="button" className="btn btn-sm">
                  Close
                </button>
              </Dialog.Close>
            </div>
          </div>

          <p
            id="postcard-desc"
            style={{
              margin: "0 0 12px",
              color: "var(--color-text-muted)",
              fontSize: "var(--type-size-small)"
            }}
          >
            Your creation is already saved locally. Download the Postcard offline or publish an
            unlisted share link with a 1200×630 preview image.
          </p>

          <div className="panel-card" style={{ marginBlockEnd: "12px" }}>
            <label htmlFor="postcard-title" className="control-label">
              Card title
            </label>
            <input
              id="postcard-title"
              type="text"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{
                padding: "10px 12px",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--color-border)",
                background: "var(--color-surface)"
              }}
            />

            {stillDataUrl ? (
              <img
                src={stillDataUrl}
                alt={`Postcard preview of ${title}`}
                style={{
                  inlineSize: "100%",
                  maxBlockSize: "180px",
                  objectFit: "contain",
                  imageRendering: "pixelated",
                  background: "var(--dusk-ink)",
                  borderRadius: "var(--radius-sm)"
                }}
              />
            ) : null}

            <div className="control-row">
              <span className="control-label">
                <span>Visibility</span>
                <InfoButton infoId="share.link" onNavigate={onNavigate} />
              </span>
              <select
                aria-label="Share visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as "unlisted" | "private")}
                style={{
                  padding: "8px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value="unlisted">Unlisted link (default)</option>
                <option value="private">Private</option>
              </select>
            </div>
          </div>

          {error ? (
            <p role="alert" style={{ color: "var(--color-danger)", margin: "0 0 12px" }}>
              {error}
            </p>
          ) : null}

          {share && fullShareUrl ? (
            <div className="panel-card" data-testid="share-link-result">
              <strong>Share link ready</strong>
              <a
                href={share.url}
                target="_blank"
                rel="noreferrer"
                data-testid="share-link-anchor"
                style={{ wordBreak: "break-all" }}
              >
                {fullShareUrl}
              </a>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                <img
                  src={renderQrSvgDataUrl(fullShareUrl)}
                  alt="QR code for share link"
                  width={96}
                  height={96}
                  style={{ borderRadius: "6px" }}
                />
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleCopyLink}>
                    {copied ? "Copied" : "Copy link"}
                  </button>
                  {typeof navigator !== "undefined" && typeof navigator.share === "function" ? (
                    <button type="button" className="btn btn-sm" onClick={handleSystemShare}>
                      System share
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleUnshare}
                    disabled={busy}
                  >
                    Unshare
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {session.signedIn ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleCreateLink}
                  disabled={busy}
                  data-testid="publish-share-btn"
                >
                  {busy ? "Creating link..." : "Create share link"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={onRequestSignIn}
                  data-testid="share-signin-btn"
                >
                  Sign in with Google for link
                </button>
              )}
              <button type="button" className="btn btn-secondary" onClick={handleDownloadCard}>
                Download card
              </button>
              <button type="button" className="btn btn-secondary" onClick={handleDownloadBundle}>
                Copy bundle
              </button>
            </div>
          )}
          <div ref={turnstileRef} aria-live="polite" style={{ marginBlockStart: "8px" }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
