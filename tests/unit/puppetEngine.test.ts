import { describe, expect, it } from "vitest";
import { createSampleCharacterGrid } from "../../src/lib/sampleCharacter";
import {
  computeRigTransforms,
  runPuppetMotionCheck,
  separatePuppetLayers
} from "../../src/lib/puppetEngine";
import { eulerToQuaternion, TiltFilter, triggerHaptic } from "../../src/lib/sensors";

describe("Puppet rig maths & sensor smoothing", () => {
  it("separates a character into 5 anatomical rig layers", () => {
    const layers = separatePuppetLayers(createSampleCharacterGrid());
    expect(layers.map((l) => l.name)).toEqual(["body", "hair", "head", "eyes", "mouth"]);
    const totalPixels = layers.reduce((acc, l) => acc + l.pixelCount, 0);
    expect(totalPixels).toBeGreaterThan(20);
  });

  it("maps blink, mouth open and head turn smoothly without NaN", () => {
    const open = computeRigTransforms({
      headYaw: 0,
      headPitch: 0,
      blink: 0,
      mouthOpen: 0,
      breathPhase: 0,
      hairSway: 0
    });
    const closed = computeRigTransforms({
      headYaw: 0.8,
      headPitch: -0.4,
      blink: 1,
      mouthOpen: 0.9,
      breathPhase: Math.PI / 2,
      hairSway: 0.5
    });
    expect(open.eyes.scaleY).toBe(1);
    expect(closed.eyes.scaleY).toBeLessThan(0.15);
    expect(closed.mouth.scaleY).toBeGreaterThan(open.mouth.scaleY);
    expect(closed.head.tx).toBeGreaterThan(0);
  });

  it("passes the nine-pose head turn and blink-during-speech motion check", () => {
    const check = runPuppetMotionCheck();
    expect(check.passed).toBe(true);
    expect(check.posesChecked).toBe(9);
    expect(check.blinkDuringSpeechPassed).toBe(true);
    expect(check.maxGapPx).toBeLessThanOrEqual(10);
  });

  it("smooths tilt orientation with low-pass filter, dead zone and calibration", () => {
    const filter = new TiltFilter(0.5, 0.1);
    filter.calibrate(45, 0);

    // Tiny jitter inside dead zone clamps cleanly to 0
    const jitter = filter.update({ alpha: 0, beta: 46, gamma: 1 });
    expect(jitter.x).toBe(0);
    expect(jitter.y).toBe(0);

    // Sustained tilt moves smoothly toward target
    const s1 = filter.update({ alpha: 10, beta: 45, gamma: 38 });
    const s2 = filter.update({ alpha: 10, beta: 45, gamma: 38 });
    expect(s1.x).toBeGreaterThan(0.4);
    expect(s2.x).toBeGreaterThan(s1.x);

    const q = eulerToQuaternion(0, 0, 0);
    expect(q).toEqual([0, 0, 0, 1]);
    expect(triggerHaptic(20, true)).toBe(false);
  });
});
