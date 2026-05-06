import { createSimplexNoise } from "@esengine/procgen";

import type { RngStream } from "../../engine/rng";
import { Terrain } from "./terrain";

/**
 * Tile-type ids — phase 1.2 ships only the binary land/water split needed
 * to seed the spatial index. The full table moves into `content/base/`
 * once content schemas pick up terrain (phase 2.3 / 6.4).
 */
export const TILE_GRASS = 0;
export const TILE_WATER = 1;

export interface GeneratorOptions {
  width: number;
  height: number;
  /** > 0 produces broader features; tuned for visible variation at 64×64 */
  noiseScale?: number;
  /** noise threshold: > waterLevel ⇒ TILE_WATER */
  waterLevel?: number;
}

const DEFAULT_NOISE_SCALE = 0.08;
const DEFAULT_WATER_LEVEL = 0.35;

/**
 * Deterministic terrain generator: pulls one u32 from `rng.world` for
 * the noise seed, then samples Simplex noise per tile. Output bytes are
 * a stable function of (seed, dims, scale, threshold).
 */
export function generateTerrain(rng: RngStream, opts: GeneratorOptions): Terrain {
  const noiseSeed = rng.nextU32();
  const noise = createSimplexNoise(noiseSeed);
  const scale = opts.noiseScale ?? DEFAULT_NOISE_SCALE;
  const water = opts.waterLevel ?? DEFAULT_WATER_LEVEL;
  const terrain = new Terrain({ width: opts.width, height: opts.height });
  for (let y = 0; y < opts.height; y++) {
    for (let x = 0; x < opts.width; x++) {
      const sample = noise.noise2D(x * scale, y * scale); // [-1, 1]
      terrain.set(x, y, sample > water ? TILE_WATER : TILE_GRASS);
    }
  }
  return terrain;
}
