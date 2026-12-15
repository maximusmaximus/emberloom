import type { InfoKey } from "../lib/infoLint";
import { InfoButton } from "./InfoButton";

export type SensorState = "idle" | "active" | "denied" | "unsupported";

interface SensorGateProps {
  sensorLabel: string;
  activeChipLabel: string;
  infoId: InfoKey;
  state: SensorState;
  explanation: string;
  fallbackHint: string;
  onEnable: () => void;
  onDisable: () => void;
  onNavigate?: (path: string) => void;
}

export function SensorGate({
  sensorLabel,
  activeChipLabel,
  infoId,
  state,
  explanation,
  fallbackHint,
  onEnable,
  onDisable,
  onNavigate
}: SensorGateProps) {
  return (
    <div className="panel-card" data-sensor-state={state}>
      <div className="control-row">
        <span className="control-label">
          <span>{sensorLabel}</span>
          <InfoButton infoId={infoId} onNavigate={onNavigate} />
        </span>

        {state === "active" ? (
          <button
            type="button"
            className="status-chip"
            data-active="true"
            onClick={onDisable}
            aria-label={`Turn off ${sensorLabel}`}
          >
            {activeChipLabel} · Turn off
          </button>
        ) : state === "unsupported" ? (
          <span className="status-chip">Unavailable</span>
        ) : (
          <button type="button" className="btn btn-sm" onClick={onEnable}>
            {state === "denied" ? "Try again" : `Enable ${sensorLabel.toLowerCase()}`}
          </button>
        )}
      </div>

      <p
        style={{ margin: 0, fontSize: "var(--type-size-small)", color: "var(--color-text-muted)" }}
      >
        {state === "denied"
          ? `Permission was declined for this session. ${fallbackHint} You can re-enable it in your browser site permissions and press Try again.`
          : state === "unsupported"
            ? `This browser does not expose this sensor. ${fallbackHint}`
            : explanation}
      </p>
    </div>
  );
}
