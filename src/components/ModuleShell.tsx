import type { ReactNode } from "react";
import { MODULE_ACCENTS, type ModuleId } from "../generated/tokens";
import type { InfoKey } from "../lib/infoLint";
import { InfoButton } from "./InfoButton";
import { t } from "../i18n";

interface ModuleShellProps {
  moduleId: ModuleId;
  title: string;
  subtitle?: string;
  saveStatus: string;
  onShare: () => void;
  onNavigate?: (path: string) => void;
  extraHeaderActions?: ReactNode;
  children: ReactNode;
}

export function ModuleShell({
  moduleId,
  title,
  subtitle,
  saveStatus,
  onShare,
  onNavigate,
  extraHeaderActions,
  children
}: ModuleShellProps) {
  const infoId = `module.${moduleId}` as InfoKey;
  const accent = MODULE_ACCENTS[moduleId];

  return (
    <section
      className="module-shell"
      aria-labelledby={`heading-${moduleId}`}
      data-module={moduleId}
    >
      <header className="module-header">
        <div className="module-title-group">
          <span className="module-badge" style={{ backgroundColor: accent }} aria-hidden="true" />
          <div>
            <h1 id={`heading-${moduleId}`} className="module-title">
              {title}
            </h1>
            {subtitle ? (
              <p
                style={{
                  margin: "2px 0 0",
                  color: "var(--color-text-muted)",
                  fontSize: "var(--type-size-small)"
                }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <div className="module-header-actions">
          <span className="status-chip" role="status" aria-live="polite">
            {saveStatus}
          </span>
          {extraHeaderActions}
          <button type="button" className="btn btn-primary" onClick={onShare}>
            {t("action.share")}
          </button>
          <InfoButton infoId={infoId} corner onNavigate={onNavigate} />
        </div>
      </header>
      {children}
    </section>
  );
}
