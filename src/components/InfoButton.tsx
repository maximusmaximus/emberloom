import { useEffect, useId, useRef, useState } from "react";
import { getInfoEntry, type InfoKey } from "../lib/infoLint";
import { t } from "../i18n";

interface InfoButtonProps {
  infoId: InfoKey;
  corner?: boolean;
  onNavigate?: (path: string) => void;
}

function useCompactViewport(): boolean {
  const [compact, setCompact] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 600 : false
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setCompact(window.innerWidth < 600);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return compact;
}

export function InfoButton({ infoId, corner = false, onNavigate }: InfoButtonProps) {
  const entry = getInfoEntry(infoId);
  const [open, setOpen] = useState(false);
  const compact = useCompactViewport();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const dialogId = useId();

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && !panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open]);

  if (!entry) return null;

  const accessibleName = `About ${entry.label}`;

  const closeAndReturnFocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        ref={triggerRef}
        type="button"
        className={`info-trigger${corner ? " corner-info" : ""}`}
        aria-label={accessibleName}
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        data-info-id={infoId}
        onClick={() => setOpen((v) => !v)}
      >
        i
      </button>

      {open ? (
        <>
          {compact ? (
            <div className="dialog-overlay" aria-hidden="true" onClick={closeAndReturnFocus} />
          ) : null}
          <div
            ref={panelRef}
            id={dialogId}
            role="dialog"
            aria-modal={compact ? "true" : undefined}
            aria-label={accessibleName}
            className={compact ? "sheet-panel" : "popover-content"}
            style={
              compact
                ? undefined
                : {
                    position: "absolute",
                    insetBlockStart: "calc(100% + 8px)",
                    insetInlineEnd: 0,
                    inlineSize: "min(86vw, 340px)"
                  }
            }
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px"
                }}
              >
                <strong style={{ fontSize: "1rem" }}>{entry.label}</strong>
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="btn btn-sm"
                  onClick={closeAndReturnFocus}
                  aria-label={`Close ${accessibleName}`}
                >
                  {t("action.close")}
                </button>
              </div>
              <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: "0.95rem" }}>
                {entry.info}
              </p>
              {entry.learnMore ? (
                <div>
                  <a
                    href={entry.learnMore}
                    onClick={(e) => {
                      if (onNavigate) {
                        e.preventDefault();
                        setOpen(false);
                        onNavigate(entry.learnMore!);
                      }
                    }}
                  >
                    {t("action.learnMore")}
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </span>
  );
}
