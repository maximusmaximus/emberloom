import { zlibSync } from "fflate";
import { hexToRgba, rgbaToHex, type PixelGrid } from "./sampleCharacter";

export type PoseName = "idle" | "walk" | "run" | "jump";
export type Facing = "right" | "left";

export interface StyleStarter {
  id: string;
  name: string;
  palette: string[];
  outlineHex: string;
}

export const STYLE_STARTERS: readonly StyleStarter[] = [
  {
    id: "dusk-ember",
    name: "Dusk Ember",
    palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#f6f0fa"],
    outlineHex: "#120d1d"
  },
  {
    id: "twilight-river",
    name: "Twilight River",
    palette: ["#0e1628", "#243b6b", "#5c7bd9", "#7ec8e3", "#f6c453", "#f2f6ff"],
    outlineHex: "#0e1628"
  },
  {
    id: "rose-lantern",
    name: "Rose Lantern",
    palette: ["#1a0d1c", "#4d1d3c", "#a8325e", "#e86a82", "#ffd29d", "#fff5ee"],
    outlineHex: "#1a0d1c"
  }
];

export interface SpritePipelineOptions {
  paletteSize: number;
  pixelSize: number; // 16 | 24 | 32
  outline: boolean;
  outlineHex?: string;
  autoMirror: boolean;
  removeBackground: boolean;
  stylePalette?: string[];
}

export interface AtlasFrame {
  name: string;
  pose: PoseName;
  facing: Facing;
  frameIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpriteSheetResult {
  sheet: PixelGrid;
  frames: AtlasFrame[];
  palette: string[];
  detectedPitch: number;
  atlasJson: string;
}

/**
 * Removes uniform corner background pixels using Manhattan RGB distance.
 */
export function removeUniformBackground(grid: PixelGrid, tolerance = 26): PixelGrid {
  const { width, height, data } = grid;
  const out = new Uint8ClampedArray(data);
  if (width === 0 || height === 0) return { width, height, data: out };

  // If corner pixel is already transparent, preserve existing alpha
  if ((data[3] ?? 0) < 20) return { width, height, data: out };

  const br = data[0] ?? 0;
  const bg = data[1] ?? 0;
  const bb = data[2] ?? 0;

  // Check if at least 3 corners match the background color before keying it out
  const corners = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4
  ];
  let cornerMatches = 0;
  for (const off of corners) {
    const a = data[off + 3] ?? 0;
    if (a < 20) continue;
    const dist =
      Math.abs((data[off] ?? 0) - br) +
      Math.abs((data[off + 1] ?? 0) - bg) +
      Math.abs((data[off + 2] ?? 0) - bb);
    if (dist <= tolerance) cornerMatches++;
  }
  if (cornerMatches < 3) return { width, height, data: out };

  for (let i = 0; i < out.length; i += 4) {
    if ((out[i + 3] ?? 0) < 20) continue;
    const dist =
      Math.abs((out[i] ?? 0) - br) +
      Math.abs((out[i + 1] ?? 0) - bg) +
      Math.abs((out[i + 2] ?? 0) - bb);
    if (dist <= tolerance) {
      out[i + 3] = 0;
    }
  }
  return { width, height, data: out };
}

/**
 * Estimates native pixel pitch by measuring horizontal & vertical uniform color run lengths.
 */
export function detectPixelPitch(grid: PixelGrid): number {
  const { width, height, data } = grid;
  if (width <= 16 && height <= 16) return 1;
  const runCounts = new Map<number, number>();

  for (let y = 0; y < height; y++) {
    let run = 1;
    for (let x = 1; x < width; x++) {
      const a = (y * width + x) * 4;
      const b = (y * width + (x - 1)) * 4;
      const same =
        data[a] === data[b] &&
        data[a + 1] === data[b + 1] &&
        data[a + 2] === data[b + 2] &&
        data[a + 3] === data[b + 3];
      if (same) {
        run++;
      } else {
        if (run >= 2 && run <= 16) {
          runCounts.set(run, (runCounts.get(run) ?? 0) + 1);
        }
        run = 1;
      }
    }
  }

  let bestPitch = 1;
  let bestScore = 0;
  for (const [len, count] of runCounts.entries()) {
    if (width % len === 0 && count > bestScore) {
      bestScore = count;
      bestPitch = len;
    }
  }
  return bestPitch;
}

/**
 * Edge-aware downscale to target pixel grid using majority opaque pixel voting per cell.
 */
export function downscalePixelGrid(grid: PixelGrid, targetSize: number): PixelGrid {
  const size = Math.max(8, Math.min(64, Math.round(targetSize)));
  if (grid.width === size && grid.height === size) {
    return { width: size, height: size, data: new Uint8ClampedArray(grid.data) };
  }

  const out = new Uint8ClampedArray(size * size * 4);
  const scaleX = grid.width / size;
  const scaleY = grid.height / size;

  for (let ty = 0; ty < size; ty++) {
    const sy0 = Math.floor(ty * scaleY);
    const sy1 = Math.max(sy0 + 1, Math.floor((ty + 1) * scaleY));
    for (let tx = 0; tx < size; tx++) {
      const sx0 = Math.floor(tx * scaleX);
      const sx1 = Math.max(sx0 + 1, Math.floor((tx + 1) * scaleX));

      const counts = new Map<string, { r: number; g: number; b: number; n: number }>();
      let opaque = 0;
      let total = 0;

      for (let sy = sy0; sy < Math.min(grid.height, sy1); sy++) {
        for (let sx = sx0; sx < Math.min(grid.width, sx1); sx++) {
          total++;
          const off = (sy * grid.width + sx) * 4;
          if ((grid.data[off + 3] ?? 0) < 128) continue;
          opaque++;
          const r = grid.data[off] ?? 0;
          const g = grid.data[off + 1] ?? 0;
          const b = grid.data[off + 2] ?? 0;
          const key = `${r >> 3},${g >> 3},${b >> 3}`;
          const prev = counts.get(key);
          if (prev) prev.n++;
          else counts.set(key, { r, g, b, n: 1 });
        }
      }

      if (opaque * 2 >= total && counts.size > 0) {
        let best = { r: 0, g: 0, b: 0, n: -1 };
        for (const entry of counts.values()) {
          if (entry.n > best.n) best = entry;
        }
        const dst = (ty * size + tx) * 4;
        out[dst] = best.r;
        out[dst + 1] = best.g;
        out[dst + 2] = best.b;
        out[dst + 3] = 255;
      }
    }
  }
  return { width: size, height: size, data: out };
}

/**
 * Deterministic median-cut style quantization to `maxColors` colors, or snaps to a provided palette.
 */
export function quantizeGrid(
  grid: PixelGrid,
  maxColors: number,
  fixedPalette?: string[]
): { grid: PixelGrid; palette: string[] } {
  const limit = Math.max(2, Math.min(32, Math.round(maxColors)));
  let paletteRgb: [number, number, number][];

  if (fixedPalette && fixedPalette.length >= 2) {
    paletteRgb = fixedPalette.slice(0, limit).map((hex) => {
      const [r, g, b] = hexToRgba(hex);
      return [r, g, b];
    });
  } else {
    const pixels: [number, number, number][] = [];
    for (let i = 0; i < grid.data.length; i += 4) {
      if ((grid.data[i + 3] ?? 0) < 128) continue;
      pixels.push([grid.data[i] ?? 0, grid.data[i + 1] ?? 0, grid.data[i + 2] ?? 0]);
    }
    if (pixels.length === 0) {
      paletteRgb = [[18, 13, 29]];
    } else {
      const buckets: [number, number, number][][] = [pixels];
      while (buckets.length < limit) {
        let splitIdx = -1;
        let bestRange = -1;
        let bestCh = 0;
        for (let bIdx = 0; bIdx < buckets.length; bIdx++) {
          const bucket = buckets[bIdx]!;
          if (bucket.length <= 1) continue;
          for (let ch = 0; ch < 3; ch++) {
            let min = 255;
            let max = 0;
            for (const p of bucket) {
              const v = p[ch]!;
              if (v < min) min = v;
              if (v > max) max = v;
            }
            const range = max - min;
            if (range > bestRange) {
              bestRange = range;
              splitIdx = bIdx;
              bestCh = ch;
            }
          }
        }
        if (splitIdx === -1 || bestRange === 0) break;
        const target = buckets[splitIdx]!;
        target.sort((a, b) => a[bestCh]! - b[bestCh]!);
        const mid = Math.floor(target.length / 2);
        buckets.splice(splitIdx, 1, target.slice(0, mid), target.slice(mid));
      }
      paletteRgb = buckets.map((bucket) => {
        let r = 0;
        let g = 0;
        let b = 0;
        for (const p of bucket) {
          r += p[0];
          g += p[1];
          b += p[2];
        }
        const n = Math.max(1, bucket.length);
        return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
      });
      // Deterministic sort by luminance
      paletteRgb.sort(
        (a, b) =>
          a[0] * 0.299 + a[1] * 0.587 + a[2] * 0.114 - (b[0] * 0.299 + b[1] * 0.587 + b[2] * 0.114)
      );
    }
  }

  const out = new Uint8ClampedArray(grid.data.length);
  const used = new Set<string>();

  for (let i = 0; i < grid.data.length; i += 4) {
    if ((grid.data[i + 3] ?? 0) < 128) continue;
    const r = grid.data[i] ?? 0;
    const g = grid.data[i + 1] ?? 0;
    const b = grid.data[i + 2] ?? 0;
    let best = paletteRgb[0]!;
    let bestD = Infinity;
    for (const c of paletteRgb) {
      const dr = r - c[0];
      const dg = g - c[1];
      const db = b - c[2];
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    out[i] = best[0];
    out[i + 1] = best[1];
    out[i + 2] = best[2];
    out[i + 3] = 255;
    used.add(rgbaToHex(best[0], best[1], best[2]));
  }

  const palette =
    used.size > 0 ? Array.from(used) : paletteRgb.map((c) => rgbaToHex(c[0], c[1], c[2]));
  return {
    grid: { width: grid.width, height: grid.height, data: out },
    palette
  };
}

/**
 * Adds a crisp 1-pixel 4-connected outline around opaque sprite silhouettes.
 */
export function applyOutlinePass(grid: PixelGrid, outlineHex = "#120d1d"): PixelGrid {
  const { width, height, data } = grid;
  const out = new Uint8ClampedArray(data);
  const [or, og, ob] = hexToRgba(outlineHex);

  const isOpaque = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return (data[(y * width + x) * 4 + 3] ?? 0) >= 128;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isOpaque(x, y)) continue;
      if (isOpaque(x - 1, y) || isOpaque(x + 1, y) || isOpaque(x, y - 1) || isOpaque(x, y + 1)) {
        const off = (y * width + x) * 4;
        out[off] = or;
        out[off + 1] = og;
        out[off + 2] = ob;
        out[off + 3] = 255;
      }
    }
  }
  return { width, height, data: out };
}

/**
 * Horizontally mirrors a pixel grid (right-facing -> left-facing).
 */
export function mirrorPixelGrid(grid: PixelGrid): PixelGrid {
  const { width, height, data } = grid;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = (y * width + (width - 1 - x)) * 4;
      out[dst] = data[src] ?? 0;
      out[dst + 1] = data[src + 1] ?? 0;
      out[dst + 2] = data[src + 2] ?? 0;
      out[dst + 3] = data[src + 3] ?? 0;
    }
  }
  return { width, height, data: out };
}

/**
 * Applies deterministic pose mannequin offsets (bob, stride shear, jump lift) to a base sprite.
 */
export function stampPoseFrame(base: PixelGrid, pose: PoseName, frameIndex: number): PixelGrid {
  const { width, height, data } = base;
  const out = new Uint8ClampedArray(data.length);
  const lowerSplit = Math.floor(height * 0.65);

  const dyBase =
    pose === "idle"
      ? frameIndex % 2 === 1
        ? 1
        : 0
      : pose === "walk"
        ? frameIndex % 2 === 1
          ? -1
          : 0
        : pose === "run"
          ? frameIndex % 2 === 1
            ? -1
            : 1
          : frameIndex === 0
            ? 1
            : frameIndex === 1
              ? -2
              : frameIndex === 2
                ? -3
                : -1;

  const legShift =
    pose === "walk"
      ? frameIndex === 1
        ? 1
        : frameIndex === 3
          ? -1
          : 0
      : pose === "run"
        ? frameIndex % 2 === 0
          ? 2
          : -2
        : 0;

  const upperLean = pose === "run" ? 1 : 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      if ((data[src + 3] ?? 0) < 128) continue;
      const dx = y >= lowerSplit ? legShift : upperLean;
      const nx = x + dx;
      const ny = y + dyBase;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const dst = (ny * width + nx) * 4;
      out[dst] = data[src] ?? 0;
      out[dst + 1] = data[src + 1] ?? 0;
      out[dst + 2] = data[src + 2] ?? 0;
      out[dst + 3] = 255;
    }
  }
  return { width, height, data: out };
}

/**
 * Runs the complete deterministic Atelier sprite sheet pipeline.
 */
export function buildSpriteSheet(
  input: PixelGrid,
  options: SpritePipelineOptions
): SpriteSheetResult {
  const detectedPitch = detectPixelPitch(input);
  const bgRemoved = options.removeBackground ? removeUniformBackground(input) : input;
  const downscaled = downscalePixelGrid(bgRemoved, options.pixelSize);
  const quantized = quantizeGrid(downscaled, options.paletteSize, options.stylePalette);
  const baseFrame = options.outline
    ? applyOutlinePass(quantized.grid, options.outlineHex ?? "#120d1d")
    : quantized.grid;

  const poses: PoseName[] = ["idle", "walk", "run", "jump"];
  const framesPerPose = 4;
  const facings: Facing[] = options.autoMirror ? ["right", "left"] : ["right"];

  const cols = framesPerPose;
  const rows = poses.length * facings.length;
  const fw = baseFrame.width;
  const fh = baseFrame.height;
  const sheetW = cols * fw;
  const sheetH = rows * fh;
  const sheetData = new Uint8ClampedArray(sheetW * sheetH * 4);
  const frames: AtlasFrame[] = [];

  let rowIdx = 0;
  for (const facing of facings) {
    for (const pose of poses) {
      for (let f = 0; f < framesPerPose; f++) {
        const rightFrame = stampPoseFrame(baseFrame, pose, f);
        const frameGrid = facing === "left" ? mirrorPixelGrid(rightFrame) : rightFrame;
        const ox = f * fw;
        const oy = rowIdx * fh;
        for (let y = 0; y < fh; y++) {
          for (let x = 0; x < fw; x++) {
            const src = (y * fw + x) * 4;
            const dst = ((oy + y) * sheetW + (ox + x)) * 4;
            sheetData[dst] = frameGrid.data[src] ?? 0;
            sheetData[dst + 1] = frameGrid.data[src + 1] ?? 0;
            sheetData[dst + 2] = frameGrid.data[src + 2] ?? 0;
            sheetData[dst + 3] = frameGrid.data[src + 3] ?? 0;
          }
        }
        frames.push({
          name: `${pose}_${facing}_${f}`,
          pose,
          facing,
          frameIndex: f,
          x: ox,
          y: oy,
          w: fw,
          h: fh
        });
      }
      rowIdx++;
    }
  }

  const atlas = {
    meta: {
      app: "Emberloom",
      specVersion: "0.1.1",
      size: { w: sheetW, h: sheetH },
      frameSize: { w: fw, h: fh },
      detectedPitch,
      palette: quantized.palette
    },
    frames
  };

  return {
    sheet: { width: sheetW, height: sheetH, data: sheetData },
    frames,
    palette: quantized.palette,
    detectedPitch,
    atlasJson: JSON.stringify(atlas, null, 2)
  };
}

/**
 * Pure deterministic PNG encoder (RGBA8) using fflate zlib so it works in Workers, Node, and browsers.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (CRC_TABLE[(c ^ bytes[i]!) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) chunk[4 + i] = type.charCodeAt(i);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

export function encodePixelGridToPng(grid: PixelGrid): Uint8Array {
  const { width, height, data } = grid;
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    raw.set(data.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlibSync(raw, { level: 6 });
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk("IHDR", ihdr);
  const c2 = pngChunk("IDAT", compressed);
  const c3 = pngChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  out.set(sig, off);
  off += sig.length;
  out.set(c1, off);
  off += c1.length;
  out.set(c2, off);
  off += c2.length;
  out.set(c3, off);
  return out;
}
