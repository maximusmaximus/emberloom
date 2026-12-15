import { hexToRgba } from "./sampleCharacter";

export type MusicalMode = "lydian" | "dorian" | "pentatonic" | "aeolian" | "mixolydian";

export interface ScoreRecipe {
  specVersion: "0.1.1";
  seed: number;
  palette: string[];
  mood: number; // 0..100
  voiceBiasHz: number; // 0 = none, else steers melody register
  mode: MusicalMode;
  tempoBpm: number;
  baseOctave: number;
  harmonicRichness: number; // 0..1
}

export interface ScoreNoteEvent {
  step: number;
  timeSec: number;
  durationSec: number;
  midi: number;
  freqHz: number;
  velocity: number;
  stem: "lead" | "pad" | "pulse";
}

const MODE_INTERVALS: Record<MusicalMode, readonly number[]> = {
  lydian: [0, 2, 4, 6, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  pentatonic: [0, 2, 4, 7, 9],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10]
};

/**
 * Deterministic PRNG (Mulberry32) so identical seeds produce identical soundtracks.
 */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
    }
    h *= 60;
  }
  return { h, s, l };
}

export function paletteToMusicalMapping(
  palette: string[],
  mood: number
): {
  mode: MusicalMode;
  harmonicRichness: number;
  baseOctave: number;
  tempoBpm: number;
} {
  const safePalette = palette.length > 0 ? palette : ["#f07b42", "#f6c453"];
  let sinH = 0;
  let cosH = 0;
  let sumS = 0;
  let sumL = 0;

  for (const hex of safePalette) {
    const [r, g, b] = hexToRgba(hex);
    const { h, s, l } = rgbToHsl(r, g, b);
    const rad = (h * Math.PI) / 180;
    sinH += Math.sin(rad) * (0.2 + s);
    cosH += Math.cos(rad) * (0.2 + s);
    sumS += s;
    sumL += l;
  }

  let avgHue = (Math.atan2(sinH, cosH) * 180) / Math.PI;
  if (avgHue < 0) avgHue += 360;
  const avgS = sumS / safePalette.length;
  const avgL = sumL / safePalette.length;

  let mode: MusicalMode;
  if (avgHue < 55) mode = "lydian";
  else if (avgHue < 130) mode = "pentatonic";
  else if (avgHue < 210) mode = "dorian";
  else if (avgHue < 290) mode = "aeolian";
  else mode = "mixolydian";

  const clampedMood = Math.max(0, Math.min(100, mood));
  const tempoBpm = Math.round(72 + (clampedMood / 100) * 64);
  const baseOctave = avgL < 0.35 ? 3 : avgL > 0.65 ? 5 : 4;

  return {
    mode,
    harmonicRichness: Math.round(Math.max(0.15, Math.min(1, avgS)) * 100) / 100,
    baseOctave,
    tempoBpm
  };
}

export function buildScoreRecipe(
  palette: string[],
  mood: number,
  seed: number,
  voiceBiasHz = 0
): ScoreRecipe {
  const mapping = paletteToMusicalMapping(palette, mood);
  return {
    specVersion: "0.1.1",
    seed: Math.floor(seed) >>> 0,
    palette: [...palette],
    mood: Math.max(0, Math.min(100, Math.round(mood))),
    voiceBiasHz: Math.max(0, Math.round(voiceBiasHz)),
    ...mapping
  };
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Deterministically generates a 32-step (loopable) multi-stem musical sequence from a recipe.
 */
export function generateScoreEvents(recipe: ScoreRecipe, steps = 32): ScoreNoteEvent[] {
  const rng = createSeededRng(recipe.seed);
  const scale = MODE_INTERVALS[recipe.mode];
  const stepSec = 60 / recipe.tempoBpm / 2; // eighth-note grid
  const rootMidi = 12 * (recipe.baseOctave + 1) + (recipe.seed % 7);
  const voiceShift =
    recipe.voiceBiasHz > 80
      ? Math.max(-7, Math.min(7, Math.round(12 * Math.log2(recipe.voiceBiasHz / 261.63))))
      : 0;

  const events: ScoreNoteEvent[] = [];

  for (let step = 0; step < steps; step++) {
    const timeSec = Math.round(step * stepSec * 1000) / 1000;

    // Pad chord every 8 steps
    if (step % 8 === 0) {
      const deg = Math.floor(rng() * scale.length);
      const root = rootMidi - 12 + (scale[deg] ?? 0);
      events.push({
        step,
        timeSec,
        durationSec: stepSec * 7.5,
        midi: root,
        freqHz: Math.round(midiToFreq(root) * 100) / 100,
        velocity: 0.42,
        stem: "pad"
      });
    }

    // Pulse bass on strong beats
    if (step % 4 === 0 || (recipe.mood > 60 && step % 4 === 2)) {
      const deg = (step / 2) % scale.length;
      const bass = rootMidi - 12 + (scale[Math.floor(deg)] ?? 0);
      events.push({
        step,
        timeSec,
        durationSec: stepSec * 1.5,
        midi: bass,
        freqHz: Math.round(midiToFreq(bass) * 100) / 100,
        velocity: 0.55,
        stem: "pulse"
      });
    }

    // Melody lead
    if (rng() > 0.28) {
      const deg = Math.floor(rng() * scale.length);
      const octaveBump = rng() > 0.72 ? 12 : 0;
      const midi = rootMidi + (scale[deg] ?? 0) + octaveBump + voiceShift;
      events.push({
        step,
        timeSec,
        durationSec: stepSec * (rng() > 0.6 ? 1.8 : 0.9),
        midi,
        freqHz: Math.round(midiToFreq(midi) * 100) / 100,
        velocity: Math.round((0.5 + rng() * 0.4) * 100) / 100,
        stem: "lead"
      });
    }
  }

  return events;
}

/**
 * Renders a real 16-bit PCM mono WAV buffer from a recipe (default 4s for fast preview or 30s for export).
 */
export function renderScoreToWav(
  recipe: ScoreRecipe,
  durationSec = 30,
  sampleRate = 22050
): Uint8Array {
  const clampedDur = Math.max(1, Math.min(30, durationSec));
  const totalSamples = Math.floor(clampedDur * sampleRate);
  const mix = new Float32Array(totalSamples);

  const loopSteps = 32;
  const stepSec = 60 / recipe.tempoBpm / 2;
  const loopDur = loopSteps * stepSec;
  const baseEvents = generateScoreEvents(recipe, loopSteps);

  const loops = Math.ceil(clampedDur / loopDur);
  for (let loop = 0; loop < loops; loop++) {
    const loopOffset = loop * loopDur;
    for (const ev of baseEvents) {
      const startSec = loopOffset + ev.timeSec;
      if (startSec >= clampedDur) continue;
      const startSample = Math.floor(startSec * sampleRate);
      const noteSamples = Math.min(
        totalSamples - startSample,
        Math.floor(ev.durationSec * sampleRate)
      );
      const twoPiF = (2 * Math.PI * ev.freqHz) / sampleRate;
      const rich = recipe.harmonicRichness;

      for (let i = 0; i < noteSamples; i++) {
        const tNorm = i / Math.max(1, noteSamples);
        const env = Math.min(1, i / (sampleRate * 0.015)) * Math.pow(1 - tNorm, 1.4);
        const fundamental = Math.sin(twoPiF * i);
        const overtone =
          ev.stem === "lead"
            ? Math.sin(twoPiF * 2 * i) * 0.35 * rich + Math.sin(twoPiF * 3 * i) * 0.15 * rich
            : Math.sin(twoPiF * 2 * i) * 0.18 * rich;
        mix[startSample + i] =
          (mix[startSample + i] ?? 0) + (fundamental + overtone) * env * ev.velocity * 0.32;
      }
    }
  }

  const dataBytes = totalSamples * 2;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) wav[off + i] = s.charCodeAt(i);
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < totalSamples; i++) {
    const s = Math.max(-0.98, Math.min(0.98, mix[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return wav;
}
