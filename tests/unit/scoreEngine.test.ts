import { describe, expect, it } from "vitest";
import {
  buildScoreRecipe,
  generateScoreEvents,
  paletteToMusicalMapping,
  renderScoreToWav
} from "../../src/lib/scoreEngine";

describe("Score generative audio engine", () => {
  it("maps palette hue, saturation, lightness and mood deterministically", () => {
    const warm = paletteToMusicalMapping(["#f6c453", "#f07b42"], 80);
    const cool = paletteToMusicalMapping(["#243b6b", "#5c7bd9"], 20);
    expect(warm.mode).toBe("lydian");
    expect(cool.mode).toBe("aeolian");
    expect(warm.tempoBpm).toBeGreaterThan(cool.tempoBpm);
    expect(warm.harmonicRichness).toBeGreaterThan(0.15);
  });

  it("is 100% deterministic for identical seeds and varies for different seeds", () => {
    const r1 = buildScoreRecipe(["#120d1d", "#d95b7a", "#f6c453"], 50, 4242);
    const r2 = buildScoreRecipe(["#120d1d", "#d95b7a", "#f6c453"], 50, 4242);
    const r3 = buildScoreRecipe(["#120d1d", "#d95b7a", "#f6c453"], 50, 9999);

    const e1 = generateScoreEvents(r1, 32);
    const e2 = generateScoreEvents(r2, 32);
    const e3 = generateScoreEvents(r3, 32);

    expect(e1).toEqual(e2);
    expect(e1.length).toBeGreaterThan(12);
    expect(e1).not.toEqual(e3);
  });

  it("renders a valid RIFF/WAVE 16-bit PCM audio clip", () => {
    const recipe = buildScoreRecipe(["#f07b42", "#f6c453"], 60, 1337, 330);
    const wav = renderScoreToWav(recipe, 2, 11025);
    const header = String.fromCharCode(...wav.subarray(0, 4));
    const waveTag = String.fromCharCode(...wav.subarray(8, 12));
    expect(header).toBe("RIFF");
    expect(waveTag).toBe("WAVE");
    expect(wav.byteLength).toBe(44 + 2 * 11025 * 2);
  });
});
