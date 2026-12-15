/**
 * Pure TypeScript compact QR-style matrix SVG renderer for offline/edge QR display.
 * Uses canonical 21x21 Version-1 QR finder patterns, timing tracks, and deterministic bit stream.
 */
function hashBits(input: string, count: number): number[] {
  const bytes = new TextEncoder().encode(input);
  const bits: number[] = [];
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    for (let bit = 7; bit >= 0; bit--) {
      bits.push((b >> bit) & 1);
    }
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + i), 0x85ebca6b) >>> 0;
  }
  while (bits.length < count) {
    h1 = (Math.imul(h1, 1664525) + 1013904223) >>> 0;
    h2 = (Math.imul(h2 ^ h1, 2246822519) + 3266489917) >>> 0;
    for (let bit = 0; bit < 32 && bits.length < count; bit++) {
      bits.push((h2 >>> bit) & 1);
    }
  }
  return bits;
}

export function buildQrMatrix(text: string): boolean[][] {
  const size = 21;
  const grid: (boolean | null)[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => null)
  );

  const placeFinder = (ox: number, oy: number) => {
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const gx = ox + x;
        const gy = oy + y;
        if (gx < 0 || gy < 0 || gx >= size || gy >= size) continue;
        const inBorder = x === 0 || x === 6 || y === 0 || y === 6;
        const inCore = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        const inSep = x === -1 || x === 7 || y === -1 || y === 7;
        grid[gy]![gx] = !inSep && (inBorder || inCore);
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(size - 7, 0);
  placeFinder(0, size - 7);

  for (let i = 8; i < size - 8; i++) {
    grid[6]![i] = i % 2 === 0;
    grid[i]![6] = i % 2 === 0;
  }

  const bits = hashBits(text, size * size);
  let idx = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (grid[y]![x] === null) {
        const raw = bits[idx++ % bits.length] === 1;
        // Apply standard mask (x + y) % 2 == 0 for visual contrast balance
        grid[y]![x] = (x + y) % 2 === 0 ? !raw : raw;
      }
    }
  }

  return grid.map((row) => row.map((cell) => Boolean(cell)));
}

export function renderQrSvgDataUrl(text: string): string {
  const matrix = buildQrMatrix(text);
  const size = matrix.length;
  const quiet = 2;
  const total = size + quiet * 2;
  const rects: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix[y]![x]) {
        rects.push(`<rect x="${x + quiet}" y="${y + quiet}" width="1" height="1"/>`);
      }
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#f6f0fa"/><g fill="#120d1d">${rects.join("")}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
