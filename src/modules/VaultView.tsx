import { useEffect, useRef, useState } from "react";
import { ModuleShell } from "../components/ModuleShell";
import { InfoButton } from "../components/InfoButton";
import { formatBytes, formatDate, t } from "../i18n";
import { exportDuskloomBundle, importDuskloomBundle, type CreationRecord } from "../lib/bundle";
import {
  clearAllLocalVault,
  deleteCreation,
  estimateStorageUsage,
  listCollections,
  listCreations,
  saveCollection,
  saveCreation,
  type CollectionRecord,
  type QuotaSummary
} from "../lib/storage";
import {
  deleteCloudAccount,
  fetchSyncChanges,
  loadGoogleIdentityScript,
  requestAuthNonce,
  signOutAccount,
  upsertRemoteCreation,
  verifyGoogleIdToken,
  type SessionInfo
} from "../lib/api";

interface VaultViewProps {
  saveStatus: string;
  session: SessionInfo;
  onSessionChange: (session: SessionInfo) => void;
  onRemixCreation: (creation: CreationRecord) => void;
  onOpenShare: (payload: {
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  }) => void;
  onNavigate: (path: string) => void;
}

export function VaultView({
  saveStatus,
  session,
  onSessionChange,
  onRemixCreation,
  onOpenShare,
  onNavigate
}: VaultViewProps) {
  const [creations, setCreations] = useState<CreationRecord[]>([]);
  const [collections, setCollections] = useState<CollectionRecord[]>([]);
  const [quota, setQuota] = useState<QuotaSummary | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [shelfName, setShelfName] = useState("");
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const refresh = async () => {
    const [list, cols, q] = await Promise.all([
      listCreations(),
      listCollections(),
      estimateStorageUsage()
    ]);
    setCreations(list);
    setCollections(cols);
    setQuota(q);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleExportBundle = async (item: CreationRecord) => {
    const zip = await exportDuskloomBundle({
      creation: item,
      assets: {},
      postcard: { title: item.title, credits: "Made with Emberloom" }
    });
    const copy = new Uint8Array(zip.byteLength);
    copy.set(zip);
    const url = URL.createObjectURL(new Blob([copy], { type: "application/zip" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.id}.duskloom`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage(`Exported ${item.title}.duskloom.`);
  };

  const handleImportFile = async (file: File) => {
    setError(null);
    setMessage(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = await importDuskloomBundle(bytes);
      await saveCreation(imported.creation);
      await refresh();
      setMessage(`Imported "${imported.creation.title}" with verified hashes.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import bundle.");
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setMessage(null);
    try {
      const nonce = await requestAuthNonce();

      // Test hook used in Playwright E2E when Google Identity Services is stubbed
      const testTokenProvider = (
        window as unknown as { __EMBERLOOM_TEST_GOOGLE_TOKEN__?: (n: string) => Promise<string> }
      ).__EMBERLOOM_TEST_GOOGLE_TOKEN__;

      if (typeof testTokenProvider === "function") {
        const token = await testTokenProvider(nonce);
        const info = await verifyGoogleIdToken(token, nonce);
        onSessionChange(info);
        setMessage("Signed in. Ready to sync local creations.");
        return;
      }

      await loadGoogleIdentityScript();
      const googleApi = (
        window as unknown as {
          google?: {
            accounts?: {
              id?: {
                initialize: (cfg: Record<string, unknown>) => void;
                prompt: (
                  cb?: (notification: {
                    isNotDisplayed?: () => boolean;
                    isSkippedMoment?: () => boolean;
                  }) => void
                ) => void;
                renderButton?: (el: HTMLElement, opts: Record<string, unknown>) => void;
              };
            };
          };
        }
      ).google;

      if (!session.googleClientId) {
        setError(
          "Google sign-in is ready once GOOGLE_CLIENT_ID is configured on this deployment. You can continue working locally and export .duskloom bundles anytime."
        );
        return;
      }

      googleApi?.accounts?.id?.initialize({
        client_id: session.googleClientId,
        nonce,
        ux_mode: "popup",
        callback: async (resp: { credential?: string }) => {
          if (!resp.credential) return;
          try {
            const info = await verifyGoogleIdToken(resp.credential, nonce);
            onSessionChange(info);
            setMessage("Signed in with Google.");
          } catch (err) {
            setError(err instanceof Error ? err.message : "Google verification failed.");
          }
        }
      });
      googleApi?.accounts?.id?.prompt((notification) => {
        if (
          (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) &&
          googleBtnRef.current &&
          googleApi?.accounts?.id?.renderButton
        ) {
          googleBtnRef.current.innerHTML = "";
          googleApi.accounts.id.renderButton(googleBtnRef.current, {
            theme: "filled_black",
            size: "large",
            text: "signin_with",
            shape: "pill"
          });
        }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start Google sign-in.");
    }
  };

  const handleSyncNow = async () => {
    if (!session.signedIn) return;
    setSyncBusy(true);
    setError(null);
    try {
      for (const c of creations) {
        await upsertRemoteCreation(c);
      }
      const remote = await fetchSyncChanges(0);
      for (const r of remote) {
        await saveCreation(r);
      }
      await refresh();
      setMessage(`Synced ${Math.max(creations.length, remote.length)} creations.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sync paused until network is available.");
    } finally {
      setSyncBusy(false);
    }
  };

  const handleAddCollection = async () => {
    if (!shelfName.trim()) return;
    await saveCollection({
      id: `col-${Date.now()}`,
      name: shelfName.trim(),
      creationIds: creations.slice(0, 6).map((c) => c.id),
      coverCreationId: creations[0]?.id,
      updatedAt: Date.now()
    });
    setShelfName("");
    await refresh();
  };

  return (
    <ModuleShell
      moduleId="vault"
      title="Vault"
      subtitle="Keep, collect, remix, export and optionally sync everything you make."
      saveStatus={saveStatus}
      onShare={() => {
        const first = creations[0] ?? {
          id: "vault-collection",
          kind: "postcard",
          title: "Emberloom Vault Shelf",
          version: 1,
          schemaVersion: "1.0.0",
          contentHash: "",
          createdAt: Date.now(),
          updatedAt: Date.now(),
          recipe: { count: creations.length },
          palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453"],
          license: "CC-BY-4.0"
        };
        onOpenShare({ creation: first, stillPngBytes: new Uint8Array(), stillDataUrl: "" });
      }}
      onNavigate={onNavigate}
    >
      {creations.length >= 3 && !session.signedIn ? (
        <div className="panel-card" role="status" style={{ borderColor: "var(--color-accent)" }}>
          <p style={{ margin: 0 }}>{t("nudge.backup", { count: creations.length })}</p>
        </div>
      ) : null}

      {message ? (
        <p role="status" style={{ margin: 0, color: "var(--color-success)" }}>
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" style={{ margin: 0, color: "var(--color-danger)" }}>
          {error}
        </p>
      ) : null}

      <div className="module-grid">
        <div
          className="panel-card"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const f = e.dataTransfer.files?.[0];
            if (f) void handleImportFile(f);
          }}
        >
          <div className="control-row">
            <strong>Local creations ({creations.length})</strong>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
              <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                Import .duskloom
                <input
                  type="file"
                  accept=".duskloom,.zip"
                  className="sr-only"
                  data-testid="vault-import-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportFile(f);
                  }}
                />
              </label>
              <InfoButton infoId="vault.export" onNavigate={onNavigate} />
            </div>
          </div>

          {creations.length === 0 ? (
            <p style={{ color: "var(--color-text-muted)", margin: 0 }}>
              No saved creations yet. Open Atelier to draw or use the sample character — everything
              autosaves locally here.
            </p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "10px" }}>
              {creations.map((c) => (
                <li
                  key={c.id}
                  data-testid="vault-creation-item"
                  style={{
                    padding: "12px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--color-border)",
                    background: "var(--color-surface)",
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    gap: "10px",
                    alignItems: "center"
                  }}
                >
                  <div>
                    <strong>{c.title}</strong>
                    <div
                      style={{
                        fontSize: "var(--type-size-small)",
                        color: "var(--color-text-muted)"
                      }}
                    >
                      {c.kind} · v{c.version} · {formatDate(c.updatedAt)}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                    <button type="button" className="btn btn-sm" onClick={() => onRemixCreation(c)}>
                      Remix
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleExportBundle(c)}
                      data-testid="vault-export-btn"
                    >
                      Export
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={async () => {
                        await deleteCreation(c.id);
                        await refresh();
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div
            style={{ borderBlockStart: "1px solid var(--color-border)", paddingBlockStart: "12px" }}
          >
            <div className="control-row">
              <strong>Collections ({collections.length})</strong>
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  type="text"
                  placeholder="New shelf name"
                  aria-label="New collection shelf name"
                  value={shelfName}
                  onChange={(e) => setShelfName(e.target.value)}
                  style={{
                    padding: "6px 10px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--color-border)",
                    background: "var(--color-surface)"
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleAddCollection()}
                >
                  Add shelf
                </button>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <span className="control-label">
                <span>Cloud sync (Google)</span>
                <InfoButton infoId="vault.sync" onNavigate={onNavigate} />
              </span>
              <span className="status-chip" data-active={session.signedIn ? "true" : "false"}>
                {session.signedIn ? "Signed in" : "Local only"}
              </span>
            </div>

            {session.signedIn ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <p style={{ margin: 0, fontSize: "var(--type-size-small)" }}>
                  Account: <strong>{session.displayName || "Dusk creator"}</strong>
                </p>
                <div
                  style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
                >
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void handleSyncNow()}
                    disabled={syncBusy}
                    data-testid="vault-sync-now-btn"
                  >
                    {syncBusy ? "Syncing..." : "Upload & sync now"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      await signOutAccount();
                      onSessionChange({
                        signedIn: false,
                        googleClientId: session.googleClientId,
                        turnstileSiteKey: session.turnstileSiteKey,
                        turnstileTestMode: session.turnstileTestMode
                      });
                    }}
                  >
                    Sign out
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await deleteCloudAccount();
                      onSessionChange({
                        signedIn: false,
                        googleClientId: session.googleClientId,
                        turnstileSiteKey: session.turnstileSiteKey,
                        turnstileTestMode: session.turnstileTestMode
                      });
                      setMessage("Cloud data deleted. Local creations remain on this device.");
                    }}
                  >
                    Delete cloud
                  </button>
                  <InfoButton infoId="vault.deletecloud" onNavigate={onNavigate} />
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--type-size-small)",
                    color: "var(--color-text-muted)"
                  }}
                >
                  Creating never requires an account. Sign in with Google only when you want cloud
                  sync or online share links.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleGoogleSignIn()}
                  data-testid="google-signin-btn"
                >
                  Sign in with Google
                </button>
                <div ref={googleBtnRef} aria-live="polite" />
              </div>
            )}
          </div>

          <div className="panel-card">
            <strong>Device storage</strong>
            {quota ? (
              <p
                style={{
                  margin: 0,
                  fontSize: "var(--type-size-small)",
                  color: "var(--color-text-muted)"
                }}
              >
                Used {formatBytes(quota.usedBytes)} of {formatBytes(quota.quotaBytes)} (
                {quota.percentUsed}%)
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-danger btn-sm"
              data-testid="vault-clear-local-btn"
              onClick={async () => {
                await clearAllLocalVault();
                await refresh();
                setMessage("Cleared local browser vault.");
              }}
            >
              Clear local vault
            </button>
          </div>
        </div>
      </div>
    </ModuleShell>
  );
}
