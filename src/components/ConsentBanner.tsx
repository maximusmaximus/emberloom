import { t } from "../i18n";

interface ConsentBannerProps {
  visible: boolean;
  onAccept: () => void;
  onDecline: () => void;
  onNavigate: (path: string) => void;
}

export function ConsentBanner({ visible, onAccept, onDecline, onNavigate }: ConsentBannerProps) {
  if (!visible) return null;

  return (
    <aside
      className="consent-banner"
      role="region"
      aria-label={t("consent.title")}
      data-testid="consent-banner"
    >
      <div>
        <strong>{t("consent.title")}</strong>
        <p
          style={{
            margin: "4px 0 0",
            fontSize: "var(--type-size-small)",
            color: "var(--color-text-muted)"
          }}
        >
          {t("consent.body")}{" "}
          <a
            href="/privacy"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/privacy");
            }}
          >
            {t("nav.privacy")}
          </a>{" "}
          ·{" "}
          <a
            href="/terms"
            onClick={(e) => {
              e.preventDefault();
              onNavigate("/terms");
            }}
          >
            {t("nav.terms")}
          </a>
        </p>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={onAccept}>
          {t("consent.accept")}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onDecline}>
          {t("consent.decline")}
        </button>
      </div>
    </aside>
  );
}
