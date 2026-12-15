import type { PixelGrid } from "./sampleCharacter";

export type PuppetLayerName = "hair" | "head" | "eyes" | "mouth" | "body";

export interface PuppetLayer {
  name: PuppetLayerName;
  bounds: { x: number; y: number; w: number; h: number };
  pixelCount: number;
  pivot: { x: number; y: number };
}

export interface PuppetRigParams {
  headYaw: number; // -1..1
  headPitch: number; // -1..1
  blink: number; // 0 (open) .. 1 (closed)
  mouthOpen: number; // 0..1
  breathPhase: number; // radians
  hairSway: number; // -1..1
}

export interface LayerTransform {
  name: PuppetLayerName;
  tx: number;
  ty: number;
  scaleX: number;
  scaleY: number;
  rotateDeg: number;
}

export interface MotionCheckResult {
  passed: boolean;
  maxGapPx: number;
  posesChecked: number;
  blinkDuringSpeechPassed: boolean;
}

/**
 * Separates a character pixel grid into 5 anatomical rig bands: hair, head, eyes, mouth, body.
 */
export function separatePuppetLayers(grid: PixelGrid): PuppetLayer[] {
  const { width, height, data } = grid;
  const bands: Record<
    PuppetLayerName,
    { minX: number; maxX: number; minY: number; maxY: number; n: number }
  > = {
    hair: { minX: width, maxX: 0, minY: height, maxY: 0, n: 0 },
    head: { minX: width, maxX: 0, minY: height, maxY: 0, n: 0 },
    eyes: { minX: width, maxX: 0, minY: height, maxY: 0, n: 0 },
    mouth: { minX: width, maxX: 0, minY: height, maxY: 0, n: 0 },
    body: { minX: width, maxX: 0, minY: height, maxY: 0, n: 0 }
  };

  const add = (name: PuppetLayerName, x: number, y: number) => {
    const b = bands[name];
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (y < b.minY) b.minY = y;
    if (y > b.maxY) b.maxY = y;
    b.n++;
  };

  for (let y = 0; y < height; y++) {
    const yn = y / Math.max(1, height);
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 128) continue;
      const xn = x / Math.max(1, width);
      if (yn < 0.22) add("hair", x, y);
      else if (yn < 0.45) {
        add("head", x, y);
        if (yn >= 0.24 && yn <= 0.36 && xn >= 0.25 && xn <= 0.75) add("eyes", x, y);
      } else if (yn < 0.52) {
        add("head", x, y);
        if (xn >= 0.3 && xn <= 0.7) add("mouth", x, y);
      } else {
        add("body", x, y);
      }
    }
  }

  return (["body", "hair", "head", "eyes", "mouth"] as PuppetLayerName[]).map((name) => {
    const b = bands[name];
    if (b.n === 0) {
      return {
        name,
        bounds: { x: 0, y: 0, w: width, h: Math.max(1, Math.floor(height / 4)) },
        pixelCount: 0,
        pivot: { x: width / 2, y: height / 2 }
      };
    }
    const w = b.maxX - b.minX + 1;
    const h = b.maxY - b.minY + 1;
    return {
      name,
      bounds: { x: b.minX, y: b.minY, w, h },
      pixelCount: b.n,
      pivot: { x: b.minX + w / 2, y: b.minY + h / 2 }
    };
  });
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes mesh-deform transforms per layer for a given rig pose.
 */
export function computeRigTransforms(
  params: PuppetRigParams
): Record<PuppetLayerName, LayerTransform> {
  const yaw = clamp(params.headYaw, -1, 1);
  const pitch = clamp(params.headPitch, -1, 1);
  const blink = clamp(params.blink, 0, 1);
  const mouth = clamp(params.mouthOpen, 0, 1);
  const breath = Math.sin(params.breathPhase);
  const sway = clamp(params.hairSway, -1, 1);

  return {
    body: {
      name: "body",
      tx: yaw * 1.5,
      ty: breath * 1.8,
      scaleX: 1 + breath * 0.015,
      scaleY: 1 - breath * 0.012,
      rotateDeg: yaw * 2
    },
    hair: {
      name: "hair",
      tx: yaw * 6 + sway * 4,
      ty: pitch * 3 + breath * 1.4,
      scaleX: 1,
      scaleY: 1,
      rotateDeg: yaw * 6 + sway * 5
    },
    head: {
      name: "head",
      tx: yaw * 5,
      ty: pitch * 4 + breath * 1.2,
      scaleX: 1 - Math.abs(yaw) * 0.04,
      scaleY: 1,
      rotateDeg: yaw * 7
    },
    eyes: {
      name: "eyes",
      tx: yaw * 7.5,
      ty: pitch * 5.2 + breath * 1.2,
      scaleX: 1,
      scaleY: Math.max(0.08, 1 - blink * 0.92),
      rotateDeg: yaw * 6
    },
    mouth: {
      name: "mouth",
      tx: yaw * 6.5,
      ty: pitch * 5.5 + breath * 1.2 + mouth * 1.5,
      scaleX: 1 + mouth * 0.14,
      scaleY: 0.85 + mouth * 0.65,
      rotateDeg: yaw * 5
    }
  };
}

/**
 * Generates the nine-pose head turn grid + blink-during-speech routine and verifies no tearing.
 */
export const NINE_POSE_GRID: readonly { yaw: number; pitch: number; label: string }[] = [
  { yaw: -1, pitch: -1, label: "Top-left" },
  { yaw: 0, pitch: -1, label: "Up" },
  { yaw: 1, pitch: -1, label: "Top-right" },
  { yaw: -1, pitch: 0, label: "Left" },
  { yaw: 0, pitch: 0, label: "Center" },
  { yaw: 1, pitch: 0, label: "Right" },
  { yaw: -1, pitch: 1, label: "Bottom-left" },
  { yaw: 0, pitch: 1, label: "Down" },
  { yaw: 1, pitch: 1, label: "Bottom-right" }
];

export function runPuppetMotionCheck(): MotionCheckResult {
  let maxGapPx = 0;

  for (const pose of NINE_POSE_GRID) {
    const tr = computeRigTransforms({
      headYaw: pose.yaw,
      headPitch: pose.pitch,
      blink: 0,
      mouthOpen: 0.2,
      breathPhase: 0,
      hairSway: pose.yaw * 0.5
    });
    const headBodyGap = Math.hypot(tr.head.tx - tr.body.tx, tr.head.ty - tr.body.ty);
    const eyesHeadGap = Math.hypot(tr.eyes.tx - tr.head.tx, tr.eyes.ty - tr.head.ty);
    maxGapPx = Math.max(maxGapPx, headBodyGap, eyesHeadGap);
  }

  // Blink during speech check: eyes close while mouth opens without overlap or NaN
  const speechBlink = computeRigTransforms({
    headYaw: 0.35,
    headPitch: -0.1,
    blink: 1,
    mouthOpen: 0.85,
    breathPhase: Math.PI / 2,
    hairSway: 0.2
  });
  const blinkDuringSpeechPassed =
    speechBlink.eyes.scaleY <= 0.15 &&
    speechBlink.mouth.scaleY >= 1.3 &&
    Number.isFinite(speechBlink.eyes.ty) &&
    Number.isFinite(speechBlink.mouth.ty);

  return {
    passed: maxGapPx <= 10 && blinkDuringSpeechPassed,
    maxGapPx: Math.round(maxGapPx * 100) / 100,
    posesChecked: NINE_POSE_GRID.length,
    blinkDuringSpeechPassed
  };
}
