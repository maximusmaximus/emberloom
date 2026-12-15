import { useState } from "react";
import {
  clearAllClientCookies,
  COOKIE_SPEC,
  getConsentChoice,
  parseCookieString,
  setConsentChoice
} from "../lib/cookies";
import { clearAllLocalVault } from "../lib/storage";

interface PrivacyViewProps {
  mode: "privacy" | "terms";
  telemetryOptOut: boolean;
  onTelemetryOptOutChange: (optOut: boolean) => void;
  onConsentChanged: (choice: "accepted" | "declined") => void;
  onNavigate: (path: string) => void;
}

export function PrivacyView({
  mode,
  telemetryOptOut,
  onTelemetryOptOutChange,
  onConsentChanged,
  onNavigate
}: PrivacyViewProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const currentCookies =
    typeof document !== "undefined" ? Object.keys(parseCookieString(document.cookie)) : [];
  const consent = getConsentChoice();

  return (
    <article className="module-shell prose-column" style={{ marginInline: "auto" }}>
      <header className="module-header">
        <div>
          <h1 className="module-title">
            {mode === "privacy" ? "Terms and Privacy" : "Terms of Use & Privacy"}
          </h1>
          <p
            style={{
              margin: "4px 0 0",
              color: "var(--color-text-muted)",
              fontSize: "var(--type-size-small)"
            }}
          >
            Operator: Emberloom project (maximusmaximus/emberloom on GitHub) · Effective date:
            2026-12-14
          </p>
        </div>
        <div className="module-header-actions">
          <button type="button" className="btn btn-sm" onClick={() => onNavigate("/atelier")}>
            Back to Atelier
          </button>
        </div>
      </header>

      <p>
        <strong>Short version:</strong> you can use Emberloom without an account. Your creations
        stay on your device until you choose to sync or share. We measure speed without cookies and
        without following you. We never sell data and never show ads.
      </p>

      <section className="panel-card" aria-labelledby="privacy-controls-heading">
        <h2 id="privacy-controls-heading" style={{ margin: 0, fontSize: "var(--type-size-h3)" }}>
          Your live privacy controls
        </h2>
        <p
          style={{
            margin: 0,
            fontSize: "var(--type-size-small)",
            color: "var(--color-text-muted)"
          }}
        >
          Cookie preference status: <strong>{consent}</strong> · Active client cookies:{" "}
          <code>{currentCookies.length > 0 ? currentCookies.join(", ") : "none"}</code>
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setConsentChoice("accepted");
              onConsentChanged("accepted");
              setNotice("Preference cookie allowed (dl_prefs).");
            }}
          >
            Allow preference cookie
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setConsentChoice("declined");
              onConsentChanged("declined");
              setNotice("Essential cookies only. Removed dl_prefs.");
            }}
          >
            Essential cookies only
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              onTelemetryOptOutChange(!telemetryOptOut);
              setNotice(
                !telemetryOptOut
                  ? "Cookieless telemetry beacon disabled."
                  : "Cookieless telemetry beacon enabled."
              );
            }}
          >
            {telemetryOptOut ? "Enable speed metrics" : "Opt out of speed metrics"}
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={async () => {
              clearAllClientCookies();
              await clearAllLocalVault();
              setNotice("Cleared all client cookies and local vault storage.");
            }}
          >
            Clear everything on this device
          </button>
        </div>
        {notice ? (
          <p role="status" style={{ margin: 0, color: "var(--color-success)" }}>
            {notice}
          </p>
        ) : null}
      </section>

      <section>
        <h2>1. What is used, and what is collected</h2>
        <div
          style={{ overflowX: "auto" }}
          tabIndex={0}
          role="region"
          aria-label="Data collection summary table"
        >
          <table className="spec-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Used for</th>
                <th>Collected by us?</th>
                <th>Where it lives</th>
                <th>How long</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Your drawings, uploads, sprites, rigs, scores</td>
                <td>Making and showing your creations</td>
                <td>No, unless you sync or share</td>
                <td>Your device (IndexedDB and OPFS)</td>
                <td>Until you delete it or clear site data</td>
              </tr>
              <tr>
                <td>Camera frames</td>
                <td>Capture a character, follow your face</td>
                <td>
                  No. Processed on the device, not uploaded or saved unless you save a capture
                </td>
                <td>Memory only</td>
                <td>Not kept</td>
              </tr>
              <tr>
                <td>Microphone audio</td>
                <td>Voice melody and mouth movement</td>
                <td>No. Analysed live on the device, not recorded unless you record</td>
                <td>Memory only</td>
                <td>Not kept</td>
              </tr>
              <tr>
                <td>Motion and orientation data</td>
                <td>Tilt steering and puppet movement</td>
                <td>No. Used live; only derived numbers go to a paired device</td>
                <td>Memory only</td>
                <td>Not kept</td>
              </tr>
              <tr>
                <td>Pairing code and messages</td>
                <td>Connect your phone to your screen</td>
                <td>Brief relay only: code, signaling and fallback controller messages</td>
                <td>Edge memory, not stored on disk</td>
                <td>Up to 30 minutes, then destroyed</td>
              </tr>
              <tr>
                <td>Google account basics</td>
                <td>Sign-in and sync</td>
                <td>
                  Yes, if you sign in: a salted hash of your Google account id and a display name
                  you control
                </td>
                <td>Cloudflare D1</td>
                <td>Until you delete your account</td>
              </tr>
              <tr>
                <td>Synced creations &amp; shared postcards</td>
                <td>Sync across devices and share links</td>
                <td>Yes, if you sync or share</td>
                <td>Cloudflare D1, R2 and edge cache</td>
                <td>Until deleted or unshared</td>
              </tr>
              <tr>
                <td>Performance and usage counts</td>
                <td>Keep the app fast and find problems</td>
                <td>
                  Yes, aggregated and anonymous: Web Vitals, load timings, coarse device class and
                  country
                </td>
                <td>Cloudflare Analytics Engine, Web Analytics</td>
                <td>At most 90 days</td>
              </tr>
              <tr>
                <td>Reports</td>
                <td>Moderation</td>
                <td>Only what the reporter types</td>
                <td>Cloudflare D1</td>
                <td>1 year</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: "var(--type-size-small)", color: "var(--color-text-muted)" }}>
          What we do not collect: your location, contacts, files outside what you pick, advertising
          identifiers, fingerprints, or cross-site history. We do not use your creations to train
          models.
        </p>
      </section>

      <section>
        <h2>2. Cookies and similar storage</h2>
        <p>
          We use as few as possible. Strictly necessary items work without consent. Items that make
          the app nicer ask first.{" "}
          <strong>We use no advertising cookies and no cross-site tracking.</strong>
        </p>
        <div
          style={{ overflowX: "auto" }}
          tabIndex={0}
          role="region"
          aria-label="Cookies and storage table"
        >
          <table className="spec-table" data-testid="cookie-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Type</th>
                <th>Purpose and how it helps you</th>
                <th>Lifetime</th>
                <th>Consent</th>
              </tr>
            </thead>
            <tbody>
              {COOKIE_SPEC.cookies.map((c) => (
                <tr key={c.name}>
                  <td>
                    <code>{c.name}</code>
                  </td>
                  <td>{c.type}</td>
                  <td>{c.purpose}</td>
                  <td>{c.lifetime}</td>
                  <td>{c.consentLabel}</td>
                </tr>
              ))}
              {COOKIE_SPEC.browserStorage.map((b) => (
                <tr key={b.name}>
                  <td>{b.name}</td>
                  <td>{b.type}</td>
                  <td>{b.purpose}</td>
                  <td>{b.lifetime}</td>
                  <td>{b.consentLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2>3. Your choices, security, children &amp; terms of use</h2>
        <ul>
          <li>Use the app with no account and no sync. Turn sensors on and off anytime.</li>
          <li>Export everything, delete cloud data, or unshare any link from Vault.</li>
          <li>
            We honour Global Privacy Control (GPC) and Do Not Track as telemetry opt-out signals.
          </li>
          <li>
            The service is not directed at children under 13 (or the minimum age in your region).
          </li>
          <li>
            You keep ownership of what you make. Do not upload unlawful content. Shared links are
            public to anyone with the link until unshared.
          </li>
        </ul>
      </section>

      <section>
        <h2>4. Built from Duskloom &amp; Inspired by</h2>
        <p>
          Built from the{" "}
          <a href="https://github.com/maximusmaximus/duskloom" target="_blank" rel="noreferrer">
            Duskloom 0.1.1 specification
          </a>
          . Inspired (ideas, not code) by{" "}
          <a
            href="https://github.com/cayden970207/nb3-pixel-character-craft"
            target="_blank"
            rel="noreferrer"
          >
            nb3-pixel-character-craft
          </a>
          ,{" "}
          <a href="https://github.com/shino369/live2d-from-image" target="_blank" rel="noreferrer">
            live2d-from-image
          </a>
          , and{" "}
          <a href="https://github.com/earthtojake/swingverse" target="_blank" rel="noreferrer">
            swingverse
          </a>
          .
        </p>
      </section>
    </article>
  );
}
