import { describe, expect, it } from "vitest";
import { createSampleCharacterGrid } from "../../src/lib/sampleCharacter";
import {
  applyOutlinePass,
  buildSpriteSheet,
  detectPixelPitch,
  downscalePixelGrid,
  encodePixelGridToPng,
  mirrorPixelGrid,
  quantizeGrid,
  removeUniformBackground,
  STYLE_STARTERS
} from "../../src/lib/spriteEngine";

describe("Atelier sprite pipeline (deterministic golden checks)", () => {
  it("quantizes deterministically to the chosen color limit", () => {
    const sample = createSampleCharacterGrid();
    const q1 = quantizeGrid(sample, 4);
    const q2 = quantizeGrid(sample, 4);
    expect(q1.palette.length).toBeLessThanOrEqual(4);
    expect(Array.from(q1.grid.data)).toEqual(Array.from(q2.grid.data));
  });

  it("snaps to a fixed style starter palette", () => {
    const sample = createSampleCharacterGrid();
    const style = STYLE_STARTERS[1]!;
    const q = quantizeGrid(sample, 6, style.palette);
    for (const c of q.palette) {
      expect(style.palette).toContain(c);
    }
  });

  it("removes uniform corner background without harming transparent sprites", () => {
    const w = 8;
    const h = 8;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 250;
      data[i + 1] = 250;
      data[i + 2] = 250;
      data[i + 3] = 255;
    }
    // Center character pixel
    const mid = (4 * w + 4) * 4;
    data[mid] = 240;
    data[mid + 1] = 80;
    data[mid + 2] = 40;
    const cleaned = removeUniformBackground({ width: w, height: h, data });
    expect(cleaned.data[3]).toBe(0);
    expect(cleaned.data[mid + 3]).toBe(255);
  });

  it("detects native pixel pitch on upscaled pixel art", () => {
    const w = 32;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    // Checkerboard of 4x4 pixel blocks
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const block = ((x >> 2) + (y >> 2)) % 2;
        const off = (y * w + x) * 4;
        data[off] = block ? 240 : 20;
        data[off + 1] = block ? 120 : 15;
        data[off + 2] = block ? 60 : 30;
        data[off + 3] = 255;
      }
    }
    expect(detectPixelPitch({ width: w, height: h, data })).toBe(4);
  });

  it("downscales cleanly to target size and applies 1px silhouette outline", () => {
    const sample = createSampleCharacterGrid();
    const scaled = downscalePixelGrid(sample, 16);
    expect(scaled.width).toBe(16);
    expect(scaled.height).toBe(16);

    const outlined = applyOutlinePass(scaled, "#120d1d");
    const countOpaque = (arr: Uint8ClampedArray) => {
      let n = 0;
      for (let i = 3; i < arr.length; i += 4) if ((arr[i] ?? 0) >= 128) n++;
      return n;
    };
    expect(countOpaque(outlined.data)).toBeGreaterThan(countOpaque(scaled.data));
  });

  it("auto-mirrors left-facing frames with zero pixel tolerance", () => {
    const sample = createSampleCharacterGrid();
    const mirrored = mirrorPixelGrid(sample);
    const doubleMirrored = mirrorPixelGrid(mirrored);
    expect(Array.from(doubleMirrored.data)).toEqual(Array.from(sample.data));
  });

  it("builds full sprite sheet with idle/walk/run/jump, right & left cycles, atlas JSON and valid PNG", () => {
    const sample = createSampleCharacterGrid();
    const res = buildSpriteSheet(sample, {
      paletteSize: 6,
      pixelSize: 16,
      outline: true,
      autoMirror: true,
      removeBackground: true
    });

    expect(res.frames).toHaveLength(32); // 4 poses * 2 facings * 4 frames
    expect(res.sheet.width).toBe(64);
    expect(res.sheet.height).toBe(128);

    const atlas = JSON.parse(res.atlasJson) as {
      meta: { size: { w: number; h: number } };
      frames: unknown[];
    };
    expect(atlas.meta.size).toEqual({ w: 64, h: 128 });
    expect(atlas.frames).toHaveLength(32);

    const png = encodePixelGridToPng(res.sheet);
    // PNG magic signature + IHDR width/height bytes
    expect(Array.from(png.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect(view.getUint32(16, false)).toBe(64);
    expect(view.getUint32(20, false)).toBe(128);
  });
});
