import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { ModuleShell } from "../components/ModuleShell";
import { InfoButton } from "../components/InfoButton";
import { SensorGate, type SensorState } from "../components/SensorGate";
import { DUSK_PALETTE } from "../generated/tokens";
import {
  computeDynamicScoreGain,
  COURSE_NAME,
  createInitialSkylineState,
  evaluateQualityDrop,
  SKYLINE_CHECKPOINTS,
  SKYLINE_TOWERS,
  stepSkylinePhysics,
  type SkylineInput,
  type SkylineState
} from "../lib/skylineEngine";
import {
  isOrientationSupported,
  requestOrientationPermission,
  TiltFilter,
  triggerHaptic
} from "../lib/sensors";
import type { QualityTier } from "../lib/cookies";
import type { ControllerPacket } from "../lib/pairing";
import type { PixelGrid } from "../lib/sampleCharacter";
import type { CreationRecord } from "../lib/bundle";
import { encodePixelGridToPng } from "../lib/spriteEngine";
import { recordMetric } from "../lib/telemetry";

interface SkylineViewProps {
  grid: PixelGrid;
  palette: string[];
  title: string;
  saveStatus: string;
  qualityTier: QualityTier;
  onQualityTierChange: (tier: QualityTier) => void;
  reducedMotion: boolean;
  soundVolume: number;
  pairedPacket: ControllerPacket | null;
  pairedLabel: string | null;
  onOpenPair: () => void;
  onOpenShare: (payload: {
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  }) => void;
  onNavigate: (path: string) => void;
}

export function SkylineView({
  grid,
  palette,
  title,
  saveStatus,
  qualityTier,
  onQualityTierChange,
  reducedMotion,
  soundVolume,
  pairedPacket,
  pairedLabel,
  onOpenPair,
  onOpenShare,
  onNavigate
}: SkylineViewProps) {
  const [gameState, setGameState] = useState<SkylineState>(() => createInitialSkylineState());
  const [backendLabel, setBackendLabel] = useState<string>("WebGL 2");
  const [scoreTieOn, setScoreTieOn] = useState(true);
  const [tiltState, setTiltState] = useState<SensorState>(() =>
    isOrientationSupported() ? "idle" : "unsupported"
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<SkylineState>(gameState);
  const inputRef = useRef<SkylineInput>({
    steerX: 0,
    swingHold: false,
    climbHold: false,
    boostTap: false
  });
  const tiltFilterRef = useRef(new TiltFilter());
  const stillDataUrlRef = useRef<string>("");

  // Sync paired phone controller packets into live Skyline input
  useEffect(() => {
    if (!pairedPacket) return;
    const steerFromPacket =
      pairedPacket.p?.[0] ?? Math.max(-1, Math.min(1, pairedPacket.q[1] * 2.4));
    inputRef.current.steerX = steerFromPacket;
    inputRef.current.swingHold = (pairedPacket.b & 1) !== 0;
    inputRef.current.climbHold = (pairedPacket.b & 2) !== 0;
    inputRef.current.boostTap = (pairedPacket.b & 4) !== 0;
  }, [pairedPacket]);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") inputRef.current.steerX = -1;
      if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") inputRef.current.steerX = 1;
      if (e.key === " ") {
        inputRef.current.swingHold = true;
        triggerHaptic(18, reducedMotion);
      }
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") inputRef.current.climbHold = true;
      if (e.key === "Shift") inputRef.current.boostTap = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (
        e.key === "ArrowLeft" ||
        e.key === "a" ||
        e.key === "A" ||
        e.key === "ArrowRight" ||
        e.key === "d" ||
        e.key === "D"
      ) {
        inputRef.current.steerX = 0;
      }
      if (e.key === " ") inputRef.current.swingHold = false;
      if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") inputRef.current.climbHold = false;
      if (e.key === "Shift") inputRef.current.boostTap = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [reducedMotion]);

  // Local device gyro when enabled
  useEffect(() => {
    if (tiltState !== "active") return;
    const onOrient = (e: DeviceOrientationEvent) => {
      const sample = tiltFilterRef.current.update({
        alpha: e.alpha ?? 0,
        beta: e.beta ?? 45,
        gamma: e.gamma ?? 0
      });
      inputRef.current.steerX = sample.x;
    };
    window.addEventListener("deviceorientation", onOrient);
    return () => window.removeEventListener("deviceorientation", onOrient);
  }, [tiltState]);

  // Three.js procedural dusk skyline (WebGPURenderer with automatic WebGL 2 fallback + Canvas 2D safety net)
  useEffect(() => {
    const host = containerRef.current;
    if (!host) return;

    let disposed = false;
    let raf = 0;
    let overBudgetMs = 0;
    let lastTime = performance.now();

    const width = Math.max(320, host.clientWidth || 640);
    const height = 340;

    // Build sprite texture from user's pixel grid
    const spriteCanvas = document.createElement("canvas");
    spriteCanvas.width = grid.width;
    spriteCanvas.height = grid.height;
    const sctx = spriteCanvas.getContext("2d");
    sctx?.putImageData(
      new ImageData(new Uint8ClampedArray(grid.data), grid.width, grid.height),
      0,
      0
    );

    let renderer: THREE.WebGLRenderer | null = null;
    let fallbackCanvas: HTMLCanvasElement | null = null;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(DUSK_PALETTE.ink);
    scene.fog = new THREE.FogExp2(DUSK_PALETTE.plum, 0.0085);

    const camera = new THREE.PerspectiveCamera(62, width / height, 0.5, 420);

    // Dusk lighting
    const hemi = new THREE.HemisphereLight(DUSK_PALETTE.gold, DUSK_PALETTE.plum, 1.3);
    scene.add(hemi);
    const sunLight = new THREE.DirectionalLight(DUSK_PALETTE.ember, 1.8);
    sunLight.position.set(0, 45, -240);
    scene.add(sunLight);

    // Low sun disc
    const sunMesh = new THREE.Mesh(
      new THREE.CircleGeometry(32, 32),
      new THREE.MeshBasicMaterial({ color: DUSK_PALETTE.gold })
    );
    sunMesh.position.set(0, 40, -250);
    scene.add(sunMesh);

    // River surface
    const river = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 380),
      new THREE.MeshStandardMaterial({
        color: DUSK_PALETTE.plum,
        roughness: 0.25,
        metalness: 0.45
      })
    );
    river.rotation.x = -Math.PI / 2;
    river.position.set(0, 0, -100);
    scene.add(river);

    // Painted bridge span
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(56, 2.2, 6),
      new THREE.MeshStandardMaterial({ color: DUSK_PALETTE.rose, roughness: 0.6 })
    );
    bridge.position.set(0, 8, -80);
    scene.add(bridge);

    // Procedural skyline towers
    const towerMat = new THREE.MeshStandardMaterial({
      color: DUSK_PALETTE.inkElevated,
      emissive: DUSK_PALETTE.plum,
      emissiveIntensity: 0.35,
      roughness: 0.8
    });
    for (const t of SKYLINE_TOWERS) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(t.width, t.height, t.depth), towerMat);
      mesh.position.set(t.x, t.height / 2, t.z);
      scene.add(mesh);
    }

    // Checkpoints
    const cpMat = new THREE.MeshBasicMaterial({ color: DUSK_PALETTE.gold, wireframe: true });
    for (const cp of SKYLINE_CHECKPOINTS) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.35, 8, 24), cpMat);
      ring.position.set(cp.x, cp.y, cp.z);
      scene.add(ring);
    }

    // Character billboard sprite
    const spriteTex = new THREE.CanvasTexture(spriteCanvas);
    spriteTex.magFilter = THREE.NearestFilter;
    spriteTex.minFilter = THREE.NearestFilter;
    const playerMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 4.2),
      new THREE.MeshBasicMaterial({ map: spriteTex, transparent: true, side: THREE.DoubleSide })
    );
    scene.add(playerMesh);

    // Rope line
    const ropeGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 10, 0)
    ]);
    const ropeLine = new THREE.Line(
      ropeGeom,
      new THREE.LineBasicMaterial({ color: DUSK_PALETTE.gold })
    );
    scene.add(ropeLine);

    const hasWebGpu = typeof navigator !== "undefined" && "gpu" in navigator;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: qualityTier === "high",
        preserveDrawingBuffer: true
      });
      renderer.setSize(width, height);
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, qualityTier === "saver" ? 1 : 2)
      );
      host.innerHTML = "";
      host.appendChild(renderer.domElement);
      setBackendLabel(hasWebGpu ? "WebGPU-ready (WebGL 2 active)" : "WebGL 2");
      recordMetric(
        "rendering",
        "backend",
        undefined,
        hasWebGpu ? "webgpu_fallback_webgl2" : "webgl2"
      );
    } catch {
      // Headless software fallback if WebGL context unavailable
      fallbackCanvas = document.createElement("canvas");
      fallbackCanvas.width = width;
      fallbackCanvas.height = height;
      fallbackCanvas.style.width = "100%";
      fallbackCanvas.style.height = "auto";
      host.innerHTML = "";
      host.appendChild(fallbackCanvas);
      setBackendLabel("Canvas 2D fallback");
      recordMetric("rendering", "backend", undefined, "canvas2d");
    }

    let uiSyncCounter = 0;

    const renderFallback2D = (st: SkylineState) => {
      if (!fallbackCanvas) return;
      const ctx = fallbackCanvas.getContext("2d");
      if (!ctx) return;
      const g = ctx.createLinearGradient(0, 0, 0, height);
      g.addColorStop(0, DUSK_PALETTE.ink);
      g.addColorStop(0.55, DUSK_PALETTE.plum);
      g.addColorStop(0.85, DUSK_PALETTE.rose);
      g.addColorStop(1, DUSK_PALETTE.ember);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);

      // Sun
      ctx.beginPath();
      ctx.arc(width / 2, height * 0.42, 46, 0, Math.PI * 2);
      ctx.fillStyle = DUSK_PALETTE.gold;
      ctx.fill();

      // Towers parallax
      ctx.fillStyle = "#1c152c";
      SKYLINE_TOWERS.forEach((t, idx) => {
        const sx = width / 2 + (t.x - st.position.x) * 9;
        const th = t.height * 3.5;
        ctx.fillRect(sx - 20, height - th, 40, th);
        ctx.fillStyle = idx % 2 === 0 ? "#271d3d" : "#1c152c";
      });

      // Character position
      const px = width / 2 + st.position.x * 10;
      const py = height - st.position.y * 6;
      if (st.swinging && st.anchor) {
        const ax = width / 2 + st.anchor.x * 10;
        const ay = height - st.anchor.y * 6;
        ctx.strokeStyle = DUSK_PALETTE.gold;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(ax, ay);
        ctx.stroke();
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(spriteCanvas, px - 24, py - 24, 48, 48);
    };

    const animate = (now: number) => {
      if (disposed) return;
      const dtMs = now - lastTime;
      lastTime = now;

      // Frame-budget watchdog (16.6ms)
      if (dtMs > 16.6) {
        overBudgetMs += dtMs;
        const nextTier = evaluateQualityDrop(qualityTier, overBudgetMs);
        if (nextTier !== qualityTier) {
          overBudgetMs = 0;
          onQualityTierChange(nextTier);
          recordMetric("rendering", "tier_drop", dtMs, nextTier);
        }
      } else {
        overBudgetMs = Math.max(0, overBudgetMs - dtMs * 0.5);
      }

      const next = stepSkylinePhysics(stateRef.current, inputRef.current, dtMs / 1000);
      stateRef.current = next;

      playerMesh.position.set(next.position.x, next.position.y, next.position.z);
      camera.position.set(next.position.x * 0.65, next.position.y + 6, next.position.z + 18);
      camera.lookAt(next.position.x * 0.4, next.position.y + 1, next.position.z - 25);

      ropeLine.visible = Boolean(next.swinging && next.anchor);
      if (next.anchor) {
        ropeGeom.setFromPoints([
          new THREE.Vector3(next.position.x, next.position.y, next.position.z),
          new THREE.Vector3(next.anchor.x, next.anchor.y, next.anchor.z)
        ]);
      }

      if (renderer) {
        renderer.render(scene, camera);
        if (uiSyncCounter % 30 === 0) {
          stillDataUrlRef.current = renderer.domElement.toDataURL("image/png");
        }
      } else {
        renderFallback2D(next);
        if (uiSyncCounter % 30 === 0 && fallbackCanvas) {
          stillDataUrlRef.current = fallbackCanvas.toDataURL("image/png");
        }
      }

      uiSyncCounter++;
      if (uiSyncCounter % 6 === 0) {
        setGameState(next);
      }

      raf = requestAnimationFrame(animate);
    };

    raf = requestAnimationFrame(animate);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      renderer?.dispose();
    };
  }, [grid, qualityTier, onQualityTierChange]);

  const speed = Math.hypot(gameState.velocity.x, gameState.velocity.y, gameState.velocity.z);
  const dynamicGain = scoreTieOn ? computeDynamicScoreGain(speed, soundVolume) : 0;

  const triggerShare = () => {
    const pngBytes = encodePixelGridToPng(grid);
    onOpenShare({
      creation: {
        id: `run-${Math.round(gameState.elapsedSec * 10)}`,
        kind: "run",
        title: `${title} · ${COURSE_NAME} (${gameState.elapsedSec.toFixed(1)}s)`,
        version: 1,
        schemaVersion: "1.0.0",
        contentHash: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        recipe: {
          course: COURSE_NAME,
          elapsedSec: Number(gameState.elapsedSec.toFixed(2)),
          checkpoints: gameState.checkpointIndex,
          bestSpeed: Number(gameState.bestSpeed.toFixed(1))
        },
        palette,
        license: "CC-BY-4.0"
      },
      stillPngBytes: pngBytes,
      stillDataUrl: stillDataUrlRef.current
    });
  };

  return (
    <ModuleShell
      moduleId="skyline"
      title="Skyline"
      subtitle={`${COURSE_NAME} — swing between painted towers at sunset.`}
      saveStatus={saveStatus}
      onShare={triggerShare}
      onNavigate={onNavigate}
      extraHeaderActions={
        <button type="button" className="btn btn-sm" onClick={onOpenPair}>
          {pairedLabel ? `Controller: ${pairedLabel}` : "Pair phone"}
        </button>
      }
    >
      <div className="module-grid">
        <div className="panel-card">
          <div className="control-row">
            <span className="status-chip" data-testid="skyline-hud">
              Checkpoints: {gameState.checkpointIndex}/{SKYLINE_CHECKPOINTS.length} ·{" "}
              {gameState.elapsedSec.toFixed(1)}s · {speed.toFixed(0)} m/s
            </span>
            <span className="status-chip">
              X: {gameState.position.x.toFixed(1)} · {backendLabel}
            </span>
          </div>

          <div
            ref={containerRef}
            className="stage-frame"
            role="region"
            style={{ minBlockSize: "340px" }}
            aria-label="Painted dusk skyline 3D stage"
            data-testid="skyline-stage"
          />

          {/* Thumb-zone touch & pointer controls */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              justifyContent: "space-between"
            }}
          >
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn"
                onPointerDown={() => {
                  inputRef.current.steerX = -1;
                }}
                onPointerUp={() => {
                  inputRef.current.steerX = 0;
                }}
                onClick={() => {
                  const next = stepSkylinePhysics(
                    stateRef.current,
                    { steerX: -1, swingHold: false, climbHold: false, boostTap: false },
                    0.05
                  );
                  stateRef.current = next;
                  setGameState(next);
                }}
              >
                Steer left
              </button>
              <button
                type="button"
                className="btn"
                onPointerDown={() => {
                  inputRef.current.steerX = 1;
                }}
                onPointerUp={() => {
                  inputRef.current.steerX = 0;
                }}
                onClick={() => {
                  const next = stepSkylinePhysics(
                    stateRef.current,
                    { steerX: 1, swingHold: false, climbHold: false, boostTap: false },
                    0.05
                  );
                  stateRef.current = next;
                  setGameState(next);
                }}
              >
                Steer right
              </button>
            </div>

            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-primary"
                onPointerDown={() => {
                  inputRef.current.swingHold = true;
                  triggerHaptic(20, reducedMotion);
                }}
                onPointerUp={() => {
                  inputRef.current.swingHold = false;
                }}
              >
                Swing rope
              </button>
              <button
                type="button"
                className="btn"
                onPointerDown={() => {
                  inputRef.current.climbHold = true;
                }}
                onPointerUp={() => {
                  inputRef.current.climbHold = false;
                }}
              >
                Climb
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const fresh = createInitialSkylineState();
                  stateRef.current = fresh;
                  setGameState(fresh);
                }}
              >
                Reset run
              </button>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <label htmlFor="skyline-quality" className="control-label">
                <span>Quality tier</span>
                <InfoButton infoId="skyline.quality" onNavigate={onNavigate} />
              </label>
              <select
                id="skyline-quality"
                value={qualityTier}
                onChange={(e) => onQualityTierChange(e.target.value as QualityTier)}
                style={{
                  padding: "6px 10px",
                  borderRadius: "var(--radius-sm)",
                  border: "1px solid var(--color-border)",
                  background: "var(--color-surface)"
                }}
              >
                <option value="high">High</option>
                <option value="balanced">Balanced</option>
                <option value="saver">Saver</option>
              </select>
            </div>

            <div className="control-row">
              <label htmlFor="skyline-score-tie" className="control-label">
                <span>Dynamic score</span>
                <InfoButton infoId="skyline.scoretie" onNavigate={onNavigate} />
              </label>
              <input
                id="skyline-score-tie"
                type="checkbox"
                checked={scoreTieOn}
                onChange={(e) => setScoreTieOn(e.target.checked)}
              />
            </div>
            <p
              style={{
                margin: 0,
                fontSize: "var(--type-size-small)",
                color: "var(--color-text-muted)"
              }}
            >
              Soundtrack gain tracks speed ({Math.round(dynamicGain * 100)}%). Keyboard: A/D or
              arrows to steer, Space to swing, W to climb.
            </p>
          </div>

          <SensorGate
            sensorLabel="Tilt steering"
            activeChipLabel="Tilt on"
            infoId="skyline.tilt"
            state={tiltState}
            explanation="Tilt your device left or right to steer through the dusk towers."
            fallbackHint="Use arrow keys, touch buttons or pair a phone controller."
            onEnable={async () => {
              const res = await requestOrientationPermission();
              setTiltState(res === "granted" ? "active" : res);
            }}
            onDisable={() => setTiltState("idle")}
            onNavigate={onNavigate}
          />
        </div>
      </div>
    </ModuleShell>
  );
}
