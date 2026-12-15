import type { ModuleId } from "../generated/tokens";
import { InfoButton } from "./InfoButton";
import { t } from "../i18n";

interface NavShellProps {
  activeRoute: string;
  onNavigate: (path: string) => void;
  onOpenPair: () => void;
  onOpenSettings: () => void;
  pairedLabel?: string | null;
  signedInName?: string | null;
}

const MODULES: { id: ModuleId; path: string; label: string; glyph: string }[] = [
  { id: "atelier", path: "/atelier", label: t("nav.atelier"), glyph: "✦" },
  { id: "puppet", path: "/puppet", label: t("nav.puppet"), glyph: "◉" },
  { id: "score", path: "/score", label: t("nav.score"), glyph: "♫" },
  { id: "skyline", path: "/skyline", label: t("nav.skyline"), glyph: "▲" },
  { id: "vault", path: "/vault", label: t("nav.vault"), glyph: "▣" }
];

export function NavShell({
  activeRoute,
  onNavigate,
  onOpenPair,
  onOpenSettings,
  pairedLabel,
  signedInName
}: NavShellProps) {
  const isCurrent = (path: string) =>
    activeRoute === path || (activeRoute === "/" && path === "/atelier");

  return (
    <>
      <header className="app-topbar">
        <button
          type="button"
          className="brand-btn"
          onClick={() => onNavigate("/atelier")}
          aria-label="Emberloom home"
        >
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <circle cx="16" cy="18" r="8" fill="#f6c453" />
            <path
              d="M4 6 C 9 22, 15 24, 16 19 C 17 14, 23 22, 28 22"
              fill="none"
              stroke="#d95b7a"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <span>Emberloom</span>
        </button>

        <nav className="desktop-nav" aria-label="Primary modules">
          {MODULES.map((m) => (
            <button
              key={m.id}
              type="button"
              className="nav-item"
              aria-current={isCurrent(m.path) ? "page" : undefined}
              onClick={() => onNavigate(m.path)}
            >
              <span aria-hidden="true">{m.glyph}</span>
              <span>{m.label}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={onOpenPair}
              data-testid="pair-phone-btn"
            >
              {pairedLabel ? `Paired: ${pairedLabel}` : t("nav.pair")}
            </button>
            <InfoButton infoId="menu.pair" onNavigate={onNavigate} />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onOpenSettings}
            aria-label={t("nav.settings")}
          >
            {signedInName ? `${signedInName}` : t("nav.settings")}
          </button>
        </div>
      </header>
    </>
  );
}

export function SideAndBottomNav({
  activeRoute,
  onNavigate
}: {
  activeRoute: string;
  onNavigate: (path: string) => void;
}) {
  const isCurrent = (path: string) =>
    activeRoute === path || (activeRoute === "/" && path === "/atelier");

  return (
    <>
      <nav className="medium-rail" aria-label="Module rail">
        {MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            className="nav-item"
            aria-current={isCurrent(m.path) ? "page" : undefined}
            onClick={() => onNavigate(m.path)}
          >
            <span aria-hidden="true">{m.glyph}</span>
            <span>{m.label}</span>
          </button>
        ))}
      </nav>
      <nav className="bottom-nav" aria-label="Mobile modules">
        {MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            className="nav-item"
            aria-current={isCurrent(m.path) ? "page" : undefined}
            onClick={() => onNavigate(m.path)}
          >
            <span aria-hidden="true">{m.glyph}</span>
            <span>{m.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
