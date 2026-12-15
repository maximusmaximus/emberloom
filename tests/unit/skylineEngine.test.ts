import { describe, expect, it } from "vitest";
import {
  computeDynamicScoreGain,
  createInitialSkylineState,
  evaluateQualityDrop,
  stepSkylinePhysics
} from "../../src/lib/skylineEngine";

describe("Skyline swinging physics and dynamic budgets", () => {
  it("swings with rope anchor, climbs walls, and advances checkpoints", () => {
    let state = createInitialSkylineState();
    for (let i = 0; i < 90; i++) {
      state = stepSkylinePhysics(
        state,
        { steerX: i % 2 === 0 ? 0.3 : -0.3, swingHold: true, climbHold: false, boostTap: true },
        0.04
      );
    }
    expect(state.position.z).toBeLessThan(-30);
    expect(state.checkpointIndex).toBeGreaterThanOrEqual(1);
    expect(state.swinging).toBe(true);
    expect(state.anchor).not.toBeNull();

    const climbed = stepSkylinePhysics(
      state,
      { steerX: 0, swingHold: false, climbHold: true, boostTap: false },
      0.04
    );
    expect(climbed.climbing).toBe(true);
  });

  it("ducks score gain at rest and swells at high speed", () => {
    const slow = computeDynamicScoreGain(6, 0.8);
    const fast = computeDynamicScoreGain(36, 0.8);
    expect(fast).toBeGreaterThan(slow);
    expect(fast).toBeLessThanOrEqual(0.8);
  });

  it("drops graphics quality tier when over 16.6ms budget for 2 seconds", () => {
    expect(evaluateQualityDrop("high", 1500)).toBe("high");
    expect(evaluateQualityDrop("high", 2100)).toBe("balanced");
    expect(evaluateQualityDrop("balanced", 2100)).toBe("saver");
    expect(evaluateQualityDrop("saver", 5000)).toBe("saver");
  });
});
