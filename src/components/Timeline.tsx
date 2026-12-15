interface TimelineItem {
  id: string;
  label: string;
  timestamp: number;
}

interface TimelineProps {
  items: TimelineItem[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onFork?: (index: number) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export function Timeline({
  items,
  activeIndex,
  onSelect,
  onFork,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false
}: TimelineProps) {
  return (
    <div className="panel-card" role="region" aria-label="History timeline">
      <div className="control-row">
        <strong style={{ fontSize: "var(--type-size-small)" }}>
          Time scrub ({items.length} steps)
        </strong>
        <div style={{ display: "flex", gap: "8px" }}>
          {onUndo ? (
            <button type="button" className="btn btn-sm" onClick={onUndo} disabled={!canUndo}>
              Undo
            </button>
          ) : null}
          {onRedo ? (
            <button type="button" className="btn btn-sm" onClick={onRedo} disabled={!canRedo}>
              Redo
            </button>
          ) : null}
          {onFork && items[activeIndex] ? (
            <button type="button" className="btn btn-sm" onClick={() => onFork(activeIndex)}>
              Fork step
            </button>
          ) : null}
        </div>
      </div>

      <div className="timeline-strip" role="list">
        {items.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            role="listitem"
            className="timeline-node"
            aria-current={idx === activeIndex ? "step" : undefined}
            onClick={() => onSelect(idx)}
          >
            <div>#{idx + 1}</div>
            <div>{item.label}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
