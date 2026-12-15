import {
  buildSpriteSheet,
  encodePixelGridToPng,
  type SpritePipelineOptions
} from "../lib/spriteEngine";
import type { PixelGrid } from "../lib/sampleCharacter";

export interface SpriteWorkerRequest {
  id: number;
  grid: PixelGrid;
  options: SpritePipelineOptions;
}

export interface SpriteWorkerResponse {
  id: number;
  sheet: PixelGrid;
  palette: string[];
  detectedPitch: number;
  atlasJson: string;
  pngBytes: Uint8Array;
}

self.onmessage = (event: MessageEvent<SpriteWorkerRequest>) => {
  const { id, grid, options } = event.data;
  const result = buildSpriteSheet(grid, options);
  const pngBytes = encodePixelGridToPng(result.sheet);
  const payload: SpriteWorkerResponse = {
    id,
    sheet: result.sheet,
    palette: result.palette,
    detectedPitch: result.detectedPitch,
    atlasJson: result.atlasJson,
    pngBytes
  };
  self.postMessage(payload);
};
