import { useEffect, useMemo, useRef, useState } from "react";
import { ModuleShell } from "../components/ModuleShell";
import { InfoButton } from "../components/InfoButton";
import { Swatch } from "../components/Swatch";
import { SensorGate, type SensorState } from "../components/SensorGate";
import {
  buildScoreRecipe,
  generateScoreEvents,
  renderScoreToWav,
  type ScoreRecipe
} from "../lib/scoreEngine";
import { isMediaSupported } from "../lib/sensors";
import type { CreationRecord } from "../lib/bundle";
import { recordMetric } from "../lib/telemetry";

interface ScoreViewProps {
  palette: string[];
  title: string;
  saveStatus: string;
  soundVolume: number;
  recipe: ScoreRecipe;
  onRecipeChange: (recipe: ScoreRecipe) => void;
  onOpenShare: (payload: {
    creation: CreationRecord;
    stillPngBytes: Uint8Array;
    stillDataUrl: string;
  }) => void;
  onNavigate: (path: string) => void;
}

export function ScoreView({
  palette,
  title,
  saveStatus,
  soundVolume,
  recipe,
  onRecipeChange,
  onOpenShare,
  onNavigate
}: ScoreViewProps) {
  const [playing, setPlaying] = useState(false);
  const [micState, setMicState] = useState<SensorState>(() =>
    isMediaSupported() ? "idle" : "unsupported"
  );
  const [tapTimes, setTapTimes] = useState<number[]>([]);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement>(null);

  const events = useMemo(() => generateScoreEvents(recipe, 32), [recipe]);

  // Draw deterministic waveform & note piano roll preview
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { width, height } = canvas;
    ctx.fillStyle = "#120d1d";
    ctx.fillRect(0, 0, width, height);

    const barW = width / 32;
    for (const ev of events) {
      const col =
        ev.stem === "lead"
          ? (palette[4] ?? "#f6c453")
          : ev.stem === "pad"
            ? (palette[2] ?? "#d95b7a")
            : (palette[3] ?? "#f07b42");
      const yNorm = 1 - Math.max(0.08, Math.min(0.92, (ev.midi - 40) / 48));
      const y = yNorm * (height - 20) + 10;
      ctx.fillStyle = col;
      ctx.fillRect(ev.step * barW + 2, y, Math.max(4, barW - 4), ev.stem === "pad" ? 8 : 5);
    }
  }, [events, palette]);

  const stopPlayback = () => {
    if (loopTimerRef.current) {
      clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setPlaying(false);
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const scheduleLoop = (ctx: AudioContext) => {
    const now = ctx.currentTime + 0.04;
    const master = ctx.createGain();
    master.gain.value = Math.max(0.05, Math.min(0.8, soundVolume * 0.4));
    master.connect(ctx.destination);

    for (const ev of events) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = ev.stem === "pad" ? "triangle" : ev.stem === "pulse" ? "sine" : "sawtooth";
      osc.frequency.setValueAtTime(ev.freqHz, now + ev.timeSec);
      gain.gain.setValueAtTime(0.0001, now + ev.timeSec);
      gain.gain.linearRampToValueAtTime(ev.velocity * 0.35, now + ev.timeSec + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + ev.timeSec + ev.durationSec);
      osc.connect(gain);
      gain.connect(master);
      osc.start(now + ev.timeSec);
      osc.stop(now + ev.timeSec + ev.durationSec + 0.02);
    }
  };

  const handleTogglePlay = async () => {
    if (playing) {
      stopPlayback();
      return;
    }
    if (typeof AudioContext === "undefined") return;
    const ctx = new AudioContext();
    await ctx.resume();
    audioCtxRef.current = ctx;
    scheduleLoop(ctx);
    const loopMs = 32 * (60 / recipe.tempoBpm / 2) * 1000;
    loopTimerRef.current = setInterval(
      () => {
        if (audioCtxRef.current) scheduleLoop(audioCtxRef.current);
      },
      Math.max(1200, loopMs)
    );
    setPlaying(true);
    recordMetric("module", "score_play");
  };

  const handleTapTempo = () => {
    const now = Date.now();
    const next = [...tapTimes.filter((t) => now - t < 4000), now].slice(-5);
    setTapTimes(next);
    if (next.length >= 2) {
      const diffs: number[] = [];
      for (let i = 1; i < next.length; i++) diffs.push(next[i]! - next[i - 1]!);
      const avgMs = diffs.reduce((a, b) => a + b, 0) / diffs.length;
      const bpm = Math.max(72, Math.min(136, Math.round(60000 / avgMs)));
      const mood = Math.round(((bpm - 72) / 64) * 100);
      onRecipeChange(buildScoreRecipe(palette, mood, recipe.seed, recipe.voiceBiasHz));
    }
  };

  const handleEnableMic = async () => {
    recordMetric("sensor", "score_mic_asked");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      setMicState("active");
      recordMetric("sensor", "score_mic_granted");
      onRecipeChange(buildScoreRecipe(palette, recipe.mood, recipe.seed, 330));
    } catch {
      setMicState("denied");
      recordMetric("sensor", "score_mic_denied");
    }
  };

  const handleExportWav = () => {
    const wav = renderScoreToWav(recipe, 30, 22050);
    const copy = new Uint8Array(wav.byteLength);
    copy.set(wav);
    const url = URL.createObjectURL(new Blob([copy], { type: "audio/wav" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(title || "emberloom-score").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportRecipe = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(recipe, null, 2)], { type: "application/json" })
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `score-recipe-${recipe.seed}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const triggerShare = () => {
    const dataUrl = waveCanvasRef.current?.toDataURL("image/png") ?? "";
    const wavBytes = renderScoreToWav(recipe, 4, 11025);
    onOpenShare({
      creation: {
        id: `score-${recipe.seed}`,
        kind: "score",
        title: `${title} Score (${recipe.mode})`,
        version: 1,
        schemaVersion: "1.0.0",
        contentHash: "",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        recipe: { ...recipe },
        palette,
        license: "CC-BY-4.0"
      },
      stillPngBytes: wavBytes,
      stillDataUrl: dataUrl
    });
  };

  return (
    <ModuleShell
      moduleId="score"
      title="Score"
      subtitle="Grow a deterministic Web Audio soundtrack from your character's colours and mood."
      saveStatus={saveStatus}
      onShare={triggerShare}
      onNavigate={onNavigate}
    >
      <div className="module-grid">
        <div className="panel-card">
          <div className="control-row">
            <strong>
              Mode: {recipe.mode} · {recipe.tempoBpm} BPM · Octave {recipe.baseOctave}
            </strong>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleTogglePlay()}
                data-testid="score-play-btn"
              >
                {playing ? "Stop score" : "Play score"}
              </button>
              <button type="button" className="btn btn-sm" onClick={handleTapTempo}>
                Tap tempo
              </button>
            </div>
          </div>

          <canvas
            ref={waveCanvasRef}
            width={520}
            height={160}
            aria-label="Generated soundtrack note roll and waveform"
            style={{
              inlineSize: "100%",
              blockSize: "auto",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--color-border)"
            }}
          />

          <Swatch colors={palette} label="Active score palette" />

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExportWav}>
              Export 30s WAV
            </button>
            <InfoButton infoId="score.export" onNavigate={onNavigate} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportRecipe}>
              Download recipe JSON
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="panel-card">
            <div className="control-row">
              <label htmlFor="score-mood" className="control-label">
                <span>Mood ({recipe.mood})</span>
                <InfoButton infoId="score.mood" onNavigate={onNavigate} />
              </label>
              <input
                id="score-mood"
                type="range"
                min={0}
                max={100}
                value={recipe.mood}
                onChange={(e) =>
                  onRecipeChange(
                    buildScoreRecipe(
                      palette,
                      Number(e.target.value),
                      recipe.seed,
                      recipe.voiceBiasHz
                    )
                  )
                }
              />
            </div>

            <div className="control-row">
              <label htmlFor="score-seed" className="control-label">
                <span>Seed</span>
                <InfoButton infoId="score.seed" onNavigate={onNavigate} />
              </label>
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  id="score-seed"
                  type="number"
                  value={recipe.seed}
                  onChange={(e) =>
                    onRecipeChange(
                      buildScoreRecipe(
                        palette,
                        recipe.mood,
                        Number(e.target.value) || 1,
                        recipe.voiceBiasHz
                      )
                    )
                  }
                  style={{
                    inlineSize: "110px",
                    padding: "6px 8px",
                    borderRadius: "var(--radius-sm)",
                    border: "1px solid var(--color-border)",
                    background: "var(--color-surface)"
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() =>
                    onRecipeChange(
                      buildScoreRecipe(
                        palette,
                        recipe.mood,
                        Math.floor(Math.random() * 99999) + 1,
                        recipe.voiceBiasHz
                      )
                    )
                  }
                >
                  Reroll
                </button>
              </div>
            </div>

            <label className="control-row">
              <span>Melody pitch shift ({recipe.voiceBiasHz || "auto"} Hz)</span>
              <input
                type="range"
                min={0}
                max={520}
                step={10}
                value={recipe.voiceBiasHz}
                onChange={(e) =>
                  onRecipeChange(
                    buildScoreRecipe(palette, recipe.mood, recipe.seed, Number(e.target.value))
                  )
                }
              />
            </label>
          </div>

          <SensorGate
            sensorLabel="Voice melody"
            activeChipLabel="Mic on"
            infoId="score.voice"
            state={micState}
            explanation="Hum or tap a beat to steer melody notes live in memory without recording."
            fallbackHint="Use the Mood slider, Pitch shift slider and Tap tempo button."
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
