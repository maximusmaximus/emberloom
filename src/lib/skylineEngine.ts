import type { QualityTier } from "./cookies";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SkylineTower {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  anchorY: number;
}

export interface Checkpoint {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

export interface SkylineState {
  position: Vec3;
  velocity: Vec3;
  swinging: boolean;
  anchor: Vec3 | null;
  ropeLength: number;
  climbing: boolean;
  checkpointIndex: number;
  elapsedSec: number;
  finished: boolean;
  bestSpeed: number;
}

export interface SkylineInput {
  steerX: number; // -1..1 (keyboard, touch, or paired phone gyro)
  swingHold: boolean;
  climbHold: boolean;
  boostTap: boolean;
}

export const COURSE_NAME = "Amber Bridge Run";

export const SKYLINE_TOWERS: readonly SkylineTower[] = [
  { id: "t1", x: -16, z: -18, width: 7, depth: 7, height: 28, anchorY: 25 },
  { id: "t2", x: 16, z: -42, width: 8, depth: 8, height: 34, anchorY: 31 },
  { id: "t3", x: -14, z: -70, width: 7, depth: 8, height: 32, anchorY: 29 },
  { id: "t4", x: 15, z: -98, width: 9, depth: 8, height: 38, anchorY: 35 },
  { id: "t5", x: -12, z: -128, width: 8, depth: 9, height: 36, anchorY: 33 },
  { id: "t6", x: 14, z: -158, width: 9, depth: 9, height: 42, anchorY: 38 }
];

export const SKYLINE_CHECKPOINTS: readonly Checkpoint[] = [
  { id: 1, x: 0, y: 14, z: -30, radius: 11 },
  { id: 2, x: 0, y: 18, z: -62, radius: 11 },
  { id: 3, x: 0, y: 20, z: -96, radius: 11 },
  { id: 4, x: 0, y: 22, z: -132, radius: 11 },
  { id: 5, x: 0, y: 24, z: -166, radius: 12 }
];

export function createInitialSkylineState(): SkylineState {
  return {
    position: { x: 0, y: 15, z: 0 },
    velocity: { x: 0, y: 0, z: -10 },
    swinging: false,
    anchor: null,
    ropeLength: 16,
    climbing: false,
    checkpointIndex: 0,
    elapsedSec: 0,
    finished: false,
    bestSpeed: 10
  };
}

export function findNearestAnchor(pos: Vec3): Vec3 {
  let best: Vec3 = { x: 12, y: 28, z: pos.z - 18 };
  let bestScore = Infinity;
  for (const t of SKYLINE_TOWERS) {
    if (t.z > pos.z + 6) continue;
    const dx = t.x - pos.x;
    const dz = t.z - pos.z;
    const score = Math.hypot(dx, dz);
    if (score < bestScore) {
      bestScore = score;
      best = { x: t.x, y: t.anchorY, z: t.z };
    }
  }
  return best;
}

export function stepSkylinePhysics(
  prev: SkylineState,
  input: SkylineInput,
  dtRaw: number
): SkylineState {
  const dt = Math.max(0.004, Math.min(0.05, dtRaw));
  const steer = Math.max(-1, Math.min(1, input.steerX));

  let { x, y, z } = prev.position;
  let { x: vx, y: vy, z: vz } = prev.velocity;
  let anchor = prev.anchor;
  let ropeLength = prev.ropeLength;
  let swinging = false;
  let climbing = false;

  // Gravity & forward momentum
  vy -= 18 * dt;
  vx += steer * 24 * dt;
  vz -= (input.boostTap ? 28 : 4.5) * dt;

  // Rope swinging pendulum constraint
  if (input.swingHold) {
    if (!anchor) {
      anchor = findNearestAnchor(prev.position);
      ropeLength = Math.max(10, Math.min(28, Math.hypot(x - anchor.x, y - anchor.y, z - anchor.z)));
    }
    swinging = true;
    const rx = x - anchor.x;
    const ry = y - anchor.y;
    const rz = z - anchor.z;
    const dist = Math.hypot(rx, ry, rz) || 1;
    if (dist > ropeLength) {
      const nx = rx / dist;
      const ny = ry / dist;
      const nz = rz / dist;
      x = anchor.x + nx * ropeLength;
      y = anchor.y + ny * ropeLength;
      z = anchor.z + nz * ropeLength;
      const radialVel = vx * nx + vy * ny + vz * nz;
      if (radialVel > 0) {
        vx -= radialVel * nx;
        vy -= radialVel * ny;
        vz -= radialVel * nz;
      }
      // Forward swing pump
      vz -= 8 * dt;
      vy += 4 * dt;
    }
  } else {
    anchor = null;
  }

  // Wall climb lift when near tower walls
  if (input.climbHold) {
    climbing = true;
    vy = Math.max(vy, 11);
  }

  // Integrate & damp
  vx *= 1 - 0.8 * dt;
  vz = Math.max(-44, Math.min(-4, vz));
  x = Math.max(-22, Math.min(22, x + vx * dt));
  y = Math.max(3, Math.min(44, y + vy * dt));
  z = z + vz * dt;

  // River floor bounce protection
  if (y <= 3.1 && vy < 0) {
    vy = 9;
  }

  // Loop course cleanly if past final checkpoint after finish
  let checkpointIndex = prev.checkpointIndex;
  let finished = prev.finished;
  const targetCp = SKYLINE_CHECKPOINTS[checkpointIndex];
  if (targetCp) {
    const d = Math.hypot(x - targetCp.x, (y - targetCp.y) * 0.5, z - targetCp.z);
    if (d <= targetCp.radius || z <= targetCp.z - 2) {
      checkpointIndex++;
      if (checkpointIndex >= SKYLINE_CHECKPOINTS.length) {
        finished = true;
      }
    }
  }

  const speed = Math.hypot(vx, vy, vz);
  return {
    position: { x, y, z },
    velocity: { x: vx, y: vy, z: vz },
    swinging,
    anchor,
    ropeLength,
    climbing,
    checkpointIndex,
    elapsedSec: finished ? prev.elapsedSec : prev.elapsedSec + dt,
    finished,
    bestSpeed: Math.max(prev.bestSpeed, speed)
  };
}

/**
 * Computes Score soundtrack gain multiplier from swing speed (ducks at rest, swells at high speed).
 */
export function computeDynamicScoreGain(speed: number, baseVolume: number): number {
  const norm = Math.max(0, Math.min(1, (speed - 6) / 30));
  const multiplier = 0.45 + norm * 0.55;
  return Math.round(Math.max(0, Math.min(1, baseVolume * multiplier)) * 1000) / 1000;
}

/**
 * Frame-budget watchdog (16.6 ms target). Drops a quality tier if frame time stays > 16.6ms for 2s.
 */
export function evaluateQualityDrop(
  currentTier: QualityTier,
  overBudgetDurationMs: number
): QualityTier {
  if (overBudgetDurationMs < 2000) return currentTier;
  if (currentTier === "high") return "balanced";
  if (currentTier === "balanced") return "saver";
  return "saver";
}
