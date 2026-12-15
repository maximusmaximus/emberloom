interface SwatchProps {
  colors: string[];
  selected?: string;
  onSelect?: (hex: string) => void;
  label?: string;
}

export function Swatch({ colors, selected, onSelect, label = "Character palette" }: SwatchProps) {
  return (
    <div className="swatch-list" role="group" aria-label={label}>
      {colors.map((hex, i) => {
        const isSelected = selected?.toLowerCase() === hex.toLowerCase();
        return (
          <button
            key={`${hex}-${i}`}
            type="button"
            className="swatch-btn"
            aria-pressed={onSelect ? isSelected : undefined}
            aria-label={`Colour ${i + 1}: ${hex}`}
            onClick={() => onSelect?.(hex)}
          >
            <span className="swatch-dot" style={{ backgroundColor: hex }} aria-hidden="true" />
            <span>
              #{i + 1} {hex.toUpperCase()}
            </span>
          </button>
        );
      })}
    </div>
  );
}
