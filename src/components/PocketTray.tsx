import { InfoButton } from "./InfoButton";
import type { PocketState, StampRecord } from "../lib/storage";

interface PocketTrayProps {
  pocket: PocketState;
  stamps: StampRecord[];
  onApplyPalette: (palette: string[]) => void;
  onSavePaletteStamp: () => void;
  onNavigate?: (path: string) => void;
}

export function PocketTray({
  pocket,
  stamps,
  onApplyPalette,
  onSavePaletteStamp,
  onNavigate
}: PocketTrayProps) {
  return (
    <aside className="panel-card" aria-label="Pocket tray">
      <div className="control-row">
        <span className="control-label">
          <span>Pocket</span>
          <InfoButton infoId="vault.pocket" onNavigate={onNavigate} />
        </span>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <button type="button" className="btn btn-sm" onClick={onSavePaletteStamp}>
            Save stamp
          </button>
          <InfoButton infoId="vault.stamp" onNavigate={onNavigate} />
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
        {pocket.palette.map((hex, i) => (
          <span
            key={`${hex}-${i}`}
            title={hex}
            style={{
              inlineSize: "24px",
              blockSize: "24px",
              borderRadius: "6px",
              backgroundColor: hex,
              border: "1px solid var(--color-border)"
            }}
          />
        ))}
        <button type="button" className="btn btn-sm" onClick={() => onApplyPalette(pocket.palette)}>
          Apply pocket palette
        </button>
      </div>

      {stamps.length > 0 ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {stamps.slice(0, 5).map((s) => (
            <button
              key={s.id}
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (Array.isArray(s.data.palette)) {
                  onApplyPalette(s.data.palette as string[]);
                }
              }}
            >
              Stamp: {s.name}
            </button>
          ))}
        </div>
      ) : null}
    </aside>
  );
}
