import { useCallback, useEffect, useRef, useState } from "react";
import { ModuleShell } from "../components/ModuleShell";
import { InfoButton } from "../components/InfoButton";
import { Swatch } from "../components/Swatch";
import { Timeline } from "../components/Timeline";
import { SensorGate, type SensorState } from "../components/SensorGate";
import { PocketTray } from "../components/PocketTray";
import type { PoseName, SpriteSheetResult } from "../lib/spriteEngine";

const STYLE_STARTERS = [
  {
    id: "dusk-ember",
    name: "Dusk Ember",
    palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#f6f0fa"],
    outlineHex: "#120d1d"
  },
  {
    id: "twilight-river",
    name: "Twilight River",
    palette: ["#0e1628", "#243b6b", "#5c7bd9", "#7ec8e3", "#f6c453", "#f2f6ff"],
    outlineHex: "#0e1628"
  },
  {
    id: "rose-lantern",
    name: "Rose Lantern",
    palette: ["#1a0d1c", "#4d1d3c", "#a8325e", "#e86a82", "#ffd29d", "#fff5ee"],
    outlineHex: "#1a0d1c"
  }
] as const;
import { createSampleCharacterGrid, hexToRgba, type PixelGrid } from "../lib/sampleCharacter";
import { isMediaSupported } from "../lib/sensors";
import type { CreationRecord } from "../lib/bundle";
import type { PocketState, StampRecord } from "../lib/storage";
import { recordMetric } from "../lib/telemetry";

interface AtelierViewProps {
  grid: PixelGrid;
  onGridChange: (next: PixelGrid, label: string) => void;
  title: string;
  onTitleChange: (title: string) => void;
  saveStatus: string;
  pocket: PocketState;
  stamps: StampRecord[];
  onSaveStamp: (name: string, palette: string[]) => void;
  onOpenShare: (payload: {
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  }) => void;
  onNavigate: (path: string) => void;
}

interface HistoryStep {
  id: string;
  label: string;
  timestamp: number;
  grid: PixelGrid;
}

function cloneGrid(g: PixelGrid): PixelGrid {
  return { width: g.width, height: g.height, data: new Uint8ClampedArray(g.data) };
}

export function AtelierView({
  grid,
  onGridChange,
  title,
  onTitleChange,
  saveStatus,
  pocket,
  stamps,
  onSaveStamp,
  onOpenShare,
  onNavigate
}: AtelierViewProps) {
  const [paletteSize, setPaletteSize] = useState(6);
  const [pixelSize, setPixelSize] = useState(16);
  const [outline, setOutline] = useState(true);
  const [autoMirror, setAutoMirror] = useState(true);
  const [styleId, setStyleId] = useState<string>("auto");
  const [brushColor, setBrushColor] = useState("#f6c453");
  const [eraser, setEraser] = useState(false);
  const [activePose, setActivePose] = useState<PoseName>("idle");
  const [animFrame, setAnimFrame] = useState(0);
  const [cursor, setCursor] = useState({ x: 8, y: 8 });
  const [cameraState, setCameraState] = useState<SensorState>(() =>
    isMediaSupported() ? "idle" : "unsupported"
  );
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [history, setHistory] = useState<HistoryStep[]>(() => [
    { id: "h0", label: "Start", timestamp: Date.now(), grid: cloneGrid(grid) }
  ]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const sheetCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const drawingRef = useRef(false);

  const selectedStyle = STYLE_STARTERS.find((s) => s.id === styleId);

  const [spriteResult, setSpriteResult] = useState<SpriteSheetResult>(() => ({
    sheet: grid,
    frames: [],
    palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#f6f0fa"],
    detectedPitch: 1,
    atlasJson: "{}"
  }));

  // Run sprite sheet generation off the main thread in sprite.worker.ts (with graceful fallback)
  useEffect(() => {
    let cancelled = false;
    const opts = {
      paletteSize,
      pixelSize,
      outline,
      outlineHex: selectedStyle?.outlineHex ?? "#120d1d",
      autoMirror,
      removeBackground: true,
      stylePalette: selectedStyle ? [...selectedStyle.palette] : undefined
    };

    const runFallback = () => {
      void import("../lib/spriteEngine").then(({ buildSpriteSheet }) => {
        if (!cancelled) setSpriteResult(buildSpriteSheet(grid, opts));
      });
    };

    const runInWorkerOrIdle = () => {
      if (cancelled) return;
      if (typeof Worker !== "undefined") {
        try {
          const worker = new Worker(new URL("../workers/sprite.worker.ts", import.meta.url), {
            type: "module"
          });
          worker.onmessage = (
            ev: MessageEvent<{
              sheet: PixelGrid;
              palette: string[];
              detectedPitch: number;
              atlasJson: string;
            }>
          ) => {
            if (!cancelled) {
              const parsedAtlas = JSON.parse(ev.data.atlasJson) as {
                frames: SpriteSheetResult["frames"];
              };
              setSpriteResult({
                sheet: ev.data.sheet,
                frames: parsedAtlas.frames ?? [],
                palette: ev.data.palette,
                detectedPitch: ev.data.detectedPitch,
                atlasJson: ev.data.atlasJson
              });
            }
            worker.terminate();
          };
          worker.onerror = () => {
            worker.terminate();
            runFallback();
          };
          worker.postMessage({ id: 1, grid, options: opts });
          return;
        } catch {
          // fallback below
        }
      }
      runFallback();
    };

    const timer = setTimeout(runInWorkerOrIdle, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [grid, paletteSize, pixelSize, outline, autoMirror, selectedStyle]);

  // Render editable pixel canvas
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    canvas.width = grid.width;
    canvas.height = grid.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const imgData = new ImageData(new Uint8ClampedArray(grid.data), grid.width, grid.height);
    ctx.putImageData(imgData, 0, 0);
  }, [grid]);

  // Animate active pose preview (delayed slightly past initial paint)
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const startDelay = setTimeout(() => {
      timer = setInterval(() => {
        setAnimFrame((f) => (f + 1) % 4);
      }, 240);
    }, 600);
    return () => {
      clearTimeout(startDelay);
      if (timer) clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const sheetCanvas = sheetCanvasRef.current;
    if (sheetCanvas) {
      sheetCanvas.width = spriteResult.sheet.width;
      sheetCanvas.height = spriteResult.sheet.height;
      const ctx = sheetCanvas.getContext("2d");
      if (ctx) {
        ctx.putImageData(
          new ImageData(
            new Uint8ClampedArray(spriteResult.sheet.data),
            spriteResult.sheet.width,
            spriteResult.sheet.height
          ),
          0,
          0
        );
      }
    }

    const preview = previewCanvasRef.current;
    if (preview && sheetCanvas) {
      const targetFrame =
        spriteResult.frames.find(
          (fr) => fr.pose === activePose && fr.facing === "right" && fr.frameIndex === animFrame
        ) ?? spriteResult.frames[0];
      if (targetFrame) {
        preview.width = targetFrame.w;
        preview.height = targetFrame.h;
        const pctx = preview.getContext("2d");
        if (pctx) {
          pctx.clearRect(0, 0, targetFrame.w, targetFrame.h);
          pctx.drawImage(
            sheetCanvas,
            targetFrame.x,
            targetFrame.y,
            targetFrame.w,
            targetFrame.h,
            0,
            0,
            targetFrame.w,
            targetFrame.h
          );
        }
      }
    }
  }, [spriteResult, activePose, animFrame]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && cameraStream) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {});
    }
    return () => {
      if (cameraStream) {
        for (const tr of cameraStream.getTracks()) tr.stop();
      }
    };
  }, [cameraStream]);

  const commitGrid = useCallback(
    (next: PixelGrid, label: string) => {
      const snap = cloneGrid(next);
      onGridChange(snap, label);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const appended = [
          ...sliced,
          { id: `h-${Date.now()}`, label, timestamp: Date.now(), grid: snap }
        ].slice(-16);
        setHistoryIdx(appended.length - 1);
        return appended;
      });
    },
    [historyIdx, onGridChange]
  );

  const paintCell = useCallback(
    (gx: number, gy: number, pushHistory = false) => {
      if (gx < 0 || gy < 0 || gx >= grid.width || gy >= grid.height) return;
      const next = cloneGrid(grid);
      const off = (gy * next.width + gx) * 4;
      if (eraser) {
        next.data[off + 3] = 0;
      } else {
        const [r, g, b, a] = hexToRgba(brushColor);
        next.data[off] = r;
        next.data[off + 1] = g;
        next.data[off + 2] = b;
        next.data[off + 3] = a;
      }
      if (pushHistory) commitGrid(next, eraser ? "Erase" : "Paint");
      else onGridChange(next, "Paint");
    },
    [grid, eraser, brushColor, commitGrid, onGridChange]
  );

  const pointerToCell = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * grid.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * grid.height);
    return { x, y };
  };

  const handleUploadImage = async (file: File) => {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Invalid image"));
        img.src = imgUrl;
      });
      const off = document.createElement("canvas");
      off.width = pixelSize;
      off.height = pixelSize;
      const ctx = off.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, pixelSize, pixelSize);
      const data = ctx.getImageData(0, 0, pixelSize, pixelSize).data;
      commitGrid({ width: pixelSize, height: pixelSize, data }, "Upload");
      recordMetric("module", "atelier_upload");
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  };

  const handleEnableCamera = async () => {
    if (!isMediaSupported()) {
      setCameraState("unsupported");
      return;
    }
    recordMetric("sensor", "camera_asked");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 320 },
          height: { ideal: 320 }
        }
      });
      setCameraStream(stream);
      setCameraState("active");
      recordMetric("sensor", "camera_granted");
    } catch {
      setCameraState("denied");
      recordMetric("sensor", "camera_denied");
    }
  };

  const handleDisableCamera = () => {
    if (cameraStream) {
      for (const tr of cameraStream.getTracks()) tr.stop();
      setCameraStream(null);
    }
    setCameraState("idle");
  };

  const handleSnapCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const off = document.createElement("canvas");
    off.width = pixelSize;
    off.height = pixelSize;
    const ctx = off.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, pixelSize, pixelSize);
    const data = ctx.getImageData(0, 0, pixelSize, pixelSize).data;
    commitGrid({ width: pixelSize, height: pixelSize, data }, "Camera snap");
  };

  const handleDownloadSheetPng = async () => {
    const { encodePixelGridToPng } = await import("../lib/spriteEngine");
    const png = encodePixelGridToPng(spriteResult.sheet);
    const copy = new Uint8Array(png.byteLength);
    copy.set(png);
    const url = URL.createObjectURL(new Blob([copy], { type: "image/png" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "sprite-sheet").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    recordMetric("module", "sprite_downloaded");
  };

  const handleDownloadAtlas = () => {
    const url = URL.createObjectURL(
      new Blob([spriteResult.atlasJson], { type: "application/json" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "sprite-atlas").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const triggerShare = async () => {
    const { encodePixelGridToPng } = await import("../lib/spriteEngine");
    const pngBytes = encodePixelGridToPng(spriteResult.sheet);
    const stillDataUrl = sheetCanvasRef.current?.toDataURL("image/png") ?? "";
    const creation: CreationRecord = {
      id: `sprite-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "lantern"}`,
      kind: "sprite",
      title,
      version: history.length,
      schemaVersion: "1.0.0",
      contentHash: "",
      createdAt: history[0]?.timestamp ?? Date.now(),
      updatedAt: Date.now(),
      recipe: {
        paletteSize,
        pixelSize,
        outline,
        autoMirror,
        styleId,
        width: grid.width,
        height: grid.height,
        pixels: Array.from(grid.data)
      },
      palette: spriteResult.palette,
      license: "CC-BY-4.0"
    };
    onOpenShare({ creation, stillPngBytes: pngBytes, stillDataUrl });
  };

  const handleUndo = () => {
    if (historyIdx <= 0) return;
    const idx = historyIdx - 1;
    setHistoryIdx(idx);
    const step = history[idx];
    if (step) onGridChange(cloneGrid(step.grid), "Undo");
  };

  const handleRedo = () => {
    if (historyIdx >= history.length - 1) return;
    const idx = historyIdx + 1;
    setHistoryIdx(idx);
    const step = history[idx];
    if (step) onGridChange(cloneGrid(step.grid), "Redo");
  };

  return (
    <ModuleShell
      moduleId="atelier"
      title="Atelier"
      subtitle="Draw, upload or capture a character to weave a crisp pixel sprite sheet."
      saveStatus={saveStatus}
      onShare={() => void triggerShare()}
      onNavigate={onNavigate}
      extraHeaderActions={
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => commitGrid(createSampleCharacterGrid(), "Sample")}
        >
          Use sample
        </button>
      }
    >
      <div className="module-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <label htmlFor="atelier-title" className="control-label">
                Character name
              </label>
              <input
                id="atelier-title"
                type="text"
                value={title}
                maxLength={60}
                onChange={(e) => onTitleChange(e.target.value)}
                style={{
                  padding: "6px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)",
                  minInlineSize: "190px"
                }}
              />
            </div>

            <div className="stage-frame" style={{ padding: "16px", gap: "16px" }}>
              <canvas
                ref={drawCanvasRef}
                width={16}
                height={16}
                className="pixel-canvas"
                aria-label="Character drawing canvas. Use pointer or keyboard arrow keys and Enter to paint."
                tabIndex={0}
                data-testid="atelier-canvas"
                style={{
                  inlineSize: "min(76vw, 256px)",
                  blockSize: "min(76vw, 256px)",
                  aspectRatio: "1 / 1"
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drawingRef.current = true;
                  const c = pointerToCell(e);
                  setCursor(c);
                  paintCell(c.x, c.y, false);
                }}
                onPointerMove={(e) => {
                  if (!drawingRef.current) return;
                  const c = pointerToCell(e);
                  setCursor(c);
                  paintCell(c.x, c.y, false);
                }}
                onPointerUp={() => {
                  if (drawingRef.current) {
                    drawingRef.current = false;
                    commitGrid(grid, eraser ? "Erase stroke" : "Brush stroke");
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setCursor((c) => ({ ...c, x: Math.min(grid.width - 1, c.x + 1) }));
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setCursor((c) => ({ ...c, x: Math.max(0, c.x - 1) }));
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCursor((c) => ({ ...c, y: Math.min(grid.height - 1, c.y + 1) }));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCursor((c) => ({ ...c, y: Math.max(0, c.y - 1) }));
                  } else if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    paintCell(cursor.x, cursor.y, true);
                  }
                }}
              />

              <div
                style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center" }}
              >
                <button
                  type="button"
                  className={`btn btn-sm${!eraser ? " btn-primary" : ""}`}
                  onClick={() => setEraser(false)}
                >
                  Brush ({cursor.x},{cursor.y})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm${eraser ? " btn-primary" : ""}`}
                  onClick={() => setEraser(true)}
                >
                  Eraser
                </button>
                <label className="btn btn-sm" style={{ cursor: "pointer" }}>
                  Upload photo
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(f);
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    commitGrid(
                      {
                        width: grid.width,
                        height: grid.height,
                        data: new Uint8ClampedArray(grid.width * grid.height * 4)
                      },
                      "Clear"
                    )
                  }
                >
                  Clear
                </button>
              </div>
            </div>

            <Swatch
              colors={spriteResult.palette}
              selected={brushColor}
              onSelect={(hex) => {
                setBrushColor(hex);
                setEraser(false);
              }}
            />
          </div>

          <div className="panel-card">
            <div className="control-row">
              <strong>Live sprite sheet ({spriteResult.frames.length} frames)</strong>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {(["idle", "walk", "run", "jump"] as PoseName[]).map((pose) => (
                  <button
                    key={pose}
                    type="button"
                    className={`btn btn-sm${activePose === pose ? " btn-primary" : ""}`}
                    onClick={() => setActivePose(pose)}
                  >
                    {pose}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
              <canvas
                ref={previewCanvasRef}
                width={16}
                height={16}
                className="pixel-canvas"
                aria-label={`Animated ${activePose} sprite preview`}
                style={{ inlineSize: "96px", blockSize: "96px", aspectRatio: "1 / 1" }}
              />
              <canvas
                ref={sheetCanvasRef}
                width={64}
                height={128}
                className="pixel-canvas"
                aria-label="Generated full pixel sprite sheet"
                data-testid="sprite-sheet-canvas"
                style={{ inlineSize: "128px", blockSize: "256px", aspectRatio: "1 / 2" }}
              />
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleDownloadSheetPng()}
                data-testid="download-sheet-btn"
              >
                Download PNG
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleDownloadAtlas}
              >
                Download atlas JSON
              </button>
              <span className="status-chip">Detected pitch: {spriteResult.detectedPitch}px</span>
            </div>
          </div>

          <Timeline
            items={history}
            activeIndex={historyIdx}
            onSelect={(idx) => {
              setHistoryIdx(idx);
              const step = history[idx];
              if (step) onGridChange(cloneGrid(step.grid), "Scrub");
            }}
            onFork={(idx) => {
              const step = history[idx];
              if (step) commitGrid(cloneGrid(step.grid), `Fork #${idx + 1}`);
            }}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={historyIdx > 0}
            canRedo={historyIdx < history.length - 1}
          />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <label htmlFor="palette-size" className="control-label">
                <span>Palette size ({paletteSize})</span>
                <InfoButton infoId="atelier.palette" onNavigate={onNavigate} />
              </label>
              <input
                id="palette-size"
                type="range"
                min={2}
                max={16}
                value={paletteSize}
                onChange={(e) => setPaletteSize(Number(e.target.value))}
              />
            </div>

            <div className="control-row">
              <label htmlFor="pixel-size" className="control-label">
                <span>Pixel size</span>
                <InfoButton infoId="atelier.pitch" onNavigate={onNavigate} />
              </label>
              <select
                id="pixel-size"
                value={pixelSize}
                onChange={(e) => setPixelSize(Number(e.target.value))}
                style={{
                  padding: "6px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value={16}>16 × 16</option>
                <option value={24}>24 × 24</option>
                <option value={32}>32 × 32</option>
              </select>
            </div>

            <div className="control-row">
              <label htmlFor="style-starter" className="control-label">
                <span>Style starter</span>
                <InfoButton infoId="atelier.style" onNavigate={onNavigate} />
              </label>
              <select
                id="style-starter"
                value={styleId}
                onChange={(e) => setStyleId(e.target.value)}
                style={{
                  padding: "6px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value="auto">From drawing</option>
                {STYLE_STARTERS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-row">
              <label htmlFor="outline-toggle" className="control-label">
                <span>Outline pass</span>
                <InfoButton infoId="atelier.outline" onNavigate={onNavigate} />
              </label>
              <input
                id="outline-toggle"
                type="checkbox"
                checked={outline}
                onChange={(e) => setOutline(e.target.checked)}
              />
            </div>

            <div className="control-row">
              <label htmlFor="mirror-toggle" className="control-label">
                <span>Auto-mirror</span>
                <InfoButton infoId="atelier.mirror" onNavigate={onNavigate} />
              </label>
              <input
                id="mirror-toggle"
                type="checkbox"
                checked={autoMirror}
                onChange={(e) => setAutoMirror(e.target.checked)}
              />
            </div>
          </div>

          <SensorGate
            sensorLabel="Camera capture"
            activeChipLabel="Camera on"
            infoId="atelier.camera"
            state={cameraState}
            explanation="Snap a sketch with your camera. Processed purely in memory on this device."
            fallbackHint="Draw directly on the grid, upload an image or tap Use sample."
            onEnable={() => void handleEnableCamera()}
            onDisable={handleDisableCamera}
            onNavigate={onNavigate}
          />

          {cameraState === "active" ? (
            <div className="panel-card">
              <video
                ref={videoRef}
                playsInline
                muted
                style={{
                  inlineSize: "100%",
                  maxBlockSize: "180px",
                  borderRadius: "var(--radius-sm)"
                }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={handleSnapCamera}>
                Capture frame to grid
              </button>
            </div>
          ) : null}

          <PocketTray
            pocket={pocket}
            stamps={stamps}
            onApplyPalette={(pal) => {
              if (pal[0]) setBrushColor(pal[0]);
            }}
            onSavePaletteStamp={() => onSaveStamp(`${title} palette`, spriteResult.palette)}
            onNavigate={onNavigate}
          />
        </div>
      </div>
    </ModuleShell>
  );
}
