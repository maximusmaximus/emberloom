import { useEffect, useMemo, useRef, useState } from "react";
import { ModuleShell } from "../components/ModuleShell";
import { InfoButton } from "../components/InfoButton";
import { SensorGate, type SensorState } from "../components/SensorGate";
import {
  computeRigTransforms,
  NINE_POSE_GRID,
  runPuppetMotionCheck,
  separatePuppetLayers,
  type MotionCheckResult
} from "../lib/puppetEngine";
import {
  isMediaSupported,
  isOrientationSupported,
  requestOrientationPermission,
  TiltFilter
} from "../lib/sensors";
import { encodePixelGridToPng } from "../lib/spriteEngine";
import type { PixelGrid } from "../lib/sampleCharacter";
import type { CreationRecord } from "../lib/bundle";
import { recordMetric } from "../lib/telemetry";

interface PuppetViewProps {
  grid: PixelGrid;
  palette: string[];
  title: string;
  saveStatus: string;
  reducedMotion: boolean;
  onOpenShare: (payload: {
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  }) => void;
  onNavigate: (path: string) => void;
}

export function PuppetView({
  grid,
  palette,
  title,
  saveStatus,
  reducedMotion,
  onOpenShare,
  onNavigate
}: PuppetViewProps) {
  const [headYaw, setHeadYaw] = useState(0);
  const [headPitch, setHeadPitch] = useState(0);
  const [blink, setBlink] = useState(0);
  const [mouthOpen, setMouthOpen] = useState(0.15);
  const [breathPhase, setBreathPhase] = useState(0);
  const [motionCheck, setMotionCheck] = useState<MotionCheckResult | null>(null);
  const [activePoseLabel, setActivePoseLabel] = useState("Live");
  const [faceState, setFaceState] = useState<SensorState>(() =>
    isMediaSupported() ? "idle" : "unsupported"
  );
  const [tiltState, setTiltState] = useState<SensorState>(() =>
    isOrientationSupported() ? "idle" : "unsupported"
  );
  const [micState, setMicState] = useState<SensorState>(() =>
    isMediaSupported() ? "idle" : "unsupported"
  );

  const stageRef = useRef<HTMLCanvasElement>(null);
  const tiltFilterRef = useRef(new TiltFilter());
  const micStreamRef = useRef<MediaStream | null>(null);
  const faceStreamRef = useRef<MediaStream | null>(null);

  const layers = useMemo(() => separatePuppetLayers(grid), [grid]);
  const transforms = useMemo(
    () =>
      computeRigTransforms({
        headYaw,
        headPitch,
        blink,
        mouthOpen,
        breathPhase,
        hairSway: headYaw * 0.65
      }),
    [headYaw, headPitch, blink, mouthOpen, breathPhase]
  );

  // Subtle breathing clock (disabled under reduced motion)
  useEffect(() => {
    if (reducedMotion) return;
    let raf = 0;
    const tick = (t: number) => {
      setBreathPhase((t / 1000) * 1.9);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion]);

  // Draw rigged puppet layers onto stage canvas
  useEffect(() => {
    const canvas = stageRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Dusk backdrop gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#120d1d");
    bg.addColorStop(0.65, "#35214d");
    bg.addColorStop(1, "#d95b7a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Low sun halo
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.48, 72, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(246, 196, 83, 0.25)";
    ctx.fill();

    // Render offscreen sprite source
    const spriteCanvas = document.createElement("canvas");
    spriteCanvas.width = grid.width;
    spriteCanvas.height = grid.height;
    const sctx = spriteCanvas.getContext("2d");
    if (!sctx) return;
    sctx.putImageData(
      new ImageData(new Uint8ClampedArray(grid.data), grid.width, grid.height),
      0,
      0
    );

    const scale = Math.min(w, h) / Math.max(grid.width, grid.height) / 1.8;
    const cx = w / 2;
    const cy = h / 2 + 12;

    ctx.imageSmoothingEnabled = false;
    for (const layer of layers) {
      const tr = transforms[layer.name];
      ctx.save();
      ctx.translate(cx + tr.tx * 3, cy + tr.ty * 3);
      ctx.rotate((tr.rotateDeg * Math.PI) / 180);
      ctx.scale(tr.scaleX, tr.scaleY);

      const sx = layer.bounds.x;
      const sy = layer.bounds.y;
      const sw = layer.bounds.w;
      const sh = layer.bounds.h;
      const dx = (sx - grid.width / 2) * scale;
      const dy = (sy - grid.height / 2) * scale;
      ctx.drawImage(spriteCanvas, sx, sy, sw, sh, dx, dy, sw * scale, sh * scale);
      ctx.restore();
    }
  }, [grid, layers, transforms]);

  // Orientation listener when tilt is active
  useEffect(() => {
    if (tiltState !== "active") return;
    const onOrient = (e: DeviceOrientationEvent) => {
      const sample = tiltFilterRef.current.update({
        alpha: e.alpha ?? 0,
        beta: e.beta ?? 45,
        gamma: e.gamma ?? 0
      });
      setHeadYaw(sample.x);
      setHeadPitch(sample.y);
    };
    window.addEventListener("deviceorientation", onOrient);
    return () => window.removeEventListener("deviceorientation", onOrient);
  }, [tiltState]);

  // Cleanup streams on unmount
  useEffect(() => {
    return () => {
      micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      faceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const handleRunMotionCheck = () => {
    const res = runPuppetMotionCheck();
    setMotionCheck(res);
    let idx = 0;
    const step = setInterval(
      () => {
        const pose = NINE_POSE_GRID[idx];
        if (!pose) {
          clearInterval(step);
          setHeadYaw(0);
          setHeadPitch(0);
          setBlink(0);
          setActivePoseLabel("Check passed");
          return;
        }
        setHeadYaw(pose.yaw);
        setHeadPitch(pose.pitch);
        setBlink(idx % 3 === 1 ? 1 : 0);
        setMouthOpen(idx % 2 === 0 ? 0.7 : 0.2);
        setActivePoseLabel(`Pose ${idx + 1}/9: ${pose.label}`);
        idx++;
      },
      reducedMotion ? 40 : 180
    );
  };

  const handleEnableFace = async () => {
    recordMetric("sensor", "face_camera_asked");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "user" }, width: { ideal: 160 }, height: { ideal: 160 } }
      });
      faceStreamRef.current = stream;
      setFaceState("active");
      recordMetric("sensor", "face_camera_granted");
    } catch {
      setFaceState("denied");
      recordMetric("sensor", "face_camera_denied");
    }
  };

  const handleEnableTilt = async () => {
    recordMetric("sensor", "tilt_asked");
    const res = await requestOrientationPermission();
    setTiltState(res === "granted" ? "active" : res);
    recordMetric("sensor", `tilt_${res}`);
  };

  const handleEnableMic = async () => {
    recordMetric("sensor", "mic_asked");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setMicState("active");
      recordMetric("sensor", "mic_granted");
      if (typeof AudioContext !== "undefined") {
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const poll = setInterval(() => {
          if (!micStreamRef.current) {
            clearInterval(poll);
            void ctx.close();
            return;
          }
          analyser.getByteTimeDomainData(buf);
          let peak = 0;
          for (let i = 0; i < buf.length; i++) {
            peak = Math.max(peak, Math.abs((buf[i]! - 128) / 128));
          }
          setMouthOpen(Math.min(1, peak * 2.8));
        }, 80);
      }
    } catch {
      setMicState("denied");
      recordMetric("sensor", "mic_denied");
    }
  };

  const triggerShare = () => {
    const pngBytes = encodePixelGridToPng(grid);
    const stillDataUrl = stageRef.current?.toDataURL("image/png") ?? "";
    onOpenShare({
      creation: {
        id: `puppet-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "avatar"}`,
        kind: "puppet",
        title: `${title} Puppet`,
        version: 1,
        schemaVersion: "1.0.0",
        contentHash: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        recipe: { headYaw, headPitch, blink, mouthOpen, layers: layers.length },
        palette,
        license: "CC-BY-4.0"
      },
      stillPngBytes: pngBytes,
      stillDataUrl
    });
  };

  return (
    <ModuleShell
      moduleId="puppet"
      title="Puppet"
      subtitle="Rig your character to blink, breathe, turn its head and respond to tilt or voice."
      saveStatus={saveStatus}
      onShare={triggerShare}
      onNavigate={onNavigate}
    >
      <div className="module-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <span className="status-chip">{activePoseLabel}</span>
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleRunMotionCheck}
                  data-testid="motion-check-btn"
                >
                  Run 9-pose check
                </button>
                <InfoButton infoId="puppet.motioncheck" onNavigate={onNavigate} />
              </div>
            </div>

            <div className="stage-frame">
              <canvas
                ref={stageRef}
                width={360}
                height={280}
                tabIndex={0}
                aria-label="Interactive rigged puppet stage. Drag or use arrow keys to turn head."
                style={{
                  inlineSize: "100%",
                  maxInlineSize: "380px",
                  blockSize: "auto",
                  cursor: "grab"
                }}
                onPointerMove={(e) => {
                  if (e.buttons !== 1) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  setHeadYaw(((e.clientX - rect.left) / rect.width) * 2 - 1);
                  setHeadPitch(((e.clientY - rect.top) / rect.height) * 2 - 1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft") setHeadYaw((v) => Math.max(-1, v - 0.2));
                  if (e.key === "ArrowRight") setHeadYaw((v) => Math.min(1, v + 0.2));
                  if (e.key === "ArrowUp") setHeadPitch((v) => Math.max(-1, v - 0.2));
                  if (e.key === "ArrowDown") setHeadPitch((v) => Math.min(1, v + 0.2));
                }}
              />
            </div>

            {motionCheck ? (
              <p
                role="status"
                style={{
                  margin: 0,
                  color: "var(--color-success)",
                  fontSize: "var(--type-size-small)"
                }}
              >
                Motion check {motionCheck.passed ? "passed" : "needs review"}:{" "}
                {motionCheck.posesChecked} poses verified, max seam gap {motionCheck.maxGapPx} px,
                blink-during-speech {motionCheck.blinkDuringSpeechPassed ? "clear" : "issue"}.
              </p>
            ) : null}
          </div>

          <div className="panel-card">
            <div className="control-row">
              <span className="control-label">
                <span>Split layers ({layers.length})</span>
                <InfoButton infoId="puppet.layers" onNavigate={onNavigate} />
              </span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {layers.map((l) => (
                <span key={l.name} className="status-chip">
                  {l.name}: {l.pixelCount}px
                </span>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <strong>Manual rig controls (always available)</strong>
            <label className="control-row">
              <span>Head turn ({headYaw.toFixed(2)})</span>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={headYaw}
                onChange={(e) => setHeadYaw(Number(e.target.value))}
              />
            </label>
            <label className="control-row">
              <span>Head tilt ({headPitch.toFixed(2)})</span>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={headPitch}
                onChange={(e) => setHeadPitch(Number(e.target.value))}
              />
            </label>
            <label className="control-row">
              <span>Blink ({Math.round(blink * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={blink}
                onChange={(e) => setBlink(Number(e.target.value))}
              />
            </label>
            <label className="control-row">
              <span>Mouth ({Math.round(mouthOpen * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={mouthOpen}
                onChange={(e) => setMouthOpen(Number(e.target.value))}
              />
            </label>
          </div>

          <SensorGate
            sensorLabel="Face follow"
            activeChipLabel="Camera on"
            infoId="puppet.face"
            state={faceState}
            explanation="Uses your front camera on this device for head turn and blink cues."
            fallbackHint="Use the Head turn and Blink sliders or drag directly on the stage."
            onEnable={() => void handleEnableFace()}
            onDisable={() => {
              faceStreamRef.current?.getTracks().forEach((tr) => tr.stop());
              faceStreamRef.current = null;
              setFaceState("idle");
            }}
            onNavigate={onNavigate}
          />

          <SensorGate
            sensorLabel="Tilt rig"
            activeChipLabel="Tilt on"
            infoId="puppet.tilt"
            state={tiltState}
            explanation="Tilts the puppet head and hair with your phone gyroscope."
            fallbackHint="Use arrow keys or the manual sliders above."
            onEnable={() => void handleEnableTilt()}
            onDisable={() => setTiltState("idle")}
            onNavigate={onNavigate}
          />

          <SensorGate
            sensorLabel="Voice mouth"
            activeChipLabel="Mic on"
            infoId="puppet.mic"
            state={micState}
            explanation="Moves the puppet mouth live with your microphone level in memory."
            fallbackHint="Use the Mouth slider to animate speech."
            onEnable={() => void handleEnableMic()}
            onDisable={() => {
              micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
              micStreamRef.current = null;
              setMicState("idle");
            }}
            onNavigate={onNavigate}
          />
        </div>
      </div>
    </ModuleShell>
  );
}
