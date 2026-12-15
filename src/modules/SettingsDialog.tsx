import * as Dialog from "@radix-ui/react-dialog";
import type { QualityTier, UserPreferences } from "../lib/cookies";
import type { ThemeMode } from "../generated/tokens";
import { InfoButton } from "../components/InfoButton";

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onNavigate: (path: string) => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  prefs,
  onUpdatePrefs,
  onNavigate
}: SettingsDialogProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-panel" aria-describedby="settings-desc">
          <div className="control-row" style={{ marginBlockEnd: "12px" }}>
            <Dialog.Title style={{ margin: 0, fontSize: "var(--type-size-h3)" }}>
              Settings
            </Dialog.Title>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <InfoButton infoId="menu.settings" onNavigate={onNavigate} />
              <Dialog.Close asChild>
                <button type="button" className="btn btn-sm">
                  Close
                </button>
              </Dialog.Close>
            </div>
          </div>

          <p
            id="settings-desc"
            style={{
              margin: "0 0 12px",
              fontSize: "var(--type-size-small)",
              color: "var(--color-text-muted)"
            }}
          >
            Adjust appearance, motion, graphics quality and privacy preferences.
          </p>

          <div className="panel-card">
            <label className="control-row">
              <span>Theme</span>
              <select
                aria-label="Theme"
                value={prefs.theme}
                onChange={(e) => onUpdatePrefs({ theme: e.target.value as ThemeMode | "system" })}
                style={{
                  padding: "8px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value="dark">Dusk dark</option>
                <option value="light">Morning light</option>
                <option value="high-contrast">High contrast</option>
                <option value="system">System default</option>
              </select>
            </label>

            <label className="control-row">
              <span>Graphics quality tier</span>
              <select
                aria-label="Graphics quality tier"
                value={prefs.qualityTier}
                onChange={(e) => onUpdatePrefs({ qualityTier: e.target.value as QualityTier })}
                style={{
                  padding: "8px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value="high">High</option>
                <option value="balanced">Balanced</option>
                <option value="saver">Saver</option>
              </select>
            </label>

            <label className="control-row">
              <span>Reduce motion (override toward less motion)</span>
              <input
                type="checkbox"
                checked={prefs.reducedMotion}
                onChange={(e) => onUpdatePrefs({ reducedMotion: e.target.checked })}
              />
            </label>

            <label className="control-row">
              <span>Sound volume ({Math.round(prefs.soundVolume * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={prefs.soundVolume}
                onChange={(e) => onUpdatePrefs({ soundVolume: Number(e.target.value) })}
              />
            </label>

            <label className="control-row">
              <span>Opt out of cookieless speed telemetry</span>
              <input
                type="checkbox"
                checked={prefs.telemetryOptOut}
                onChange={(e) => onUpdatePrefs({ telemetryOptOut: e.target.checked })}
              />
            </label>

            <div
              style={{
                paddingBlockStart: "8px",
                borderBlockStart: "1px solid var(--color-border)"
              }}
            >
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  onOpenChange(false);
                  onNavigate("/privacy");
                }}
              >
                Open full Privacy &amp; Cookie panel
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
