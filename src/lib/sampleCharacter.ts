export interface PixelGrid {
  width: number;
  height: number;
  /** RGBA bytes, length = width * height * 4 */
  data: Uint8ClampedArray;
}

export const SAMPLE_PALETTE = [
  "#120d1d",
  "#35214d",
  "#d95b7a",
  "#f07b42",
  "#f6c453",
  "#f6f0fa"
] as const;

/**
 * 16x16 deterministic "Lantern Fox" dusk character.
 * '.' = transparent, '0'..'5' = SAMPLE_PALETTE index.
 */
const SAMPLE_ROWS = [
  "....3......3....",
  "...343....343...",
  "...3443333443...",
  "..344444444443..",
  "..345044440543..",
  "..344442244443..",
  "...3445555443...",
  "....22222222....",
  "...2211111122...",
  "..221144441122..",
  "..341111111143..",
  "...3111111113...",
  "....111..111....",
  "....111..111....",
  "...000....000...",
  "................"
];

export function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, 255];
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function createSampleCharacterGrid(): PixelGrid {
  const width = 16;
  const height = 16;
  const data = new Uint8ClampedArray(width * height * 4);
  const colors = SAMPLE_PALETTE.map(hexToRgba);

  for (let y = 0; y < height; y++) {
    const row = SAMPLE_ROWS[y] ?? "";
    for (let x = 0; x < width; x++) {
      const ch = row[x] ?? ".";
      if (ch === ".") continue;
      const idx = Number(ch);
      const col = colors[idx];
      if (!col) continue;
      const off = (y * width + x) * 4;
      data[off] = col[0];
      data[off + 1] = col[1];
      data[off + 2] = col[2];
      data[off + 3] = col[3];
    }
  }
  return { width, height, data };
}
