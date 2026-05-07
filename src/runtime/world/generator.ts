import { createSimplexNoise } from "@esengine/procgen";

import type { Rng } from "../../engine/rng";
import { TILE_FOREST } from "./costGrid";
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
  /** forest noise threshold on non-water tiles */
  forestLevel?: number;
}

const DEFAULT_NOISE_SCALE = 0.08;
const DEFAULT_WATER_LEVEL = 0.35;
const DEFAULT_FOREST_LEVEL = 0.18;

/**
 * Deterministic terrain generator: pulls one u32 from the seeded RNG for
 * the noise seed, then samples Simplex noise per tile. Output bytes are
 * a stable function of (seed, dims, scale, threshold).
 */
export function generateTerrain(rng: Rng, opts: GeneratorOptions): Terrain {
  const waterNoiseSeed = rng.nextU32();
  const forestNoiseSeed = rng.nextU32();
  const waterNoise = createSimplexNoise(waterNoiseSeed);
  const forestNoise = createSimplexNoise(forestNoiseSeed);
  const scale = opts.noiseScale ?? DEFAULT_NOISE_SCALE;
  const water = opts.waterLevel ?? DEFAULT_WATER_LEVEL;
  const forest = opts.forestLevel ?? DEFAULT_FOREST_LEVEL;
  const terrain = new Terrain({ width: opts.width, height: opts.height });
  for (let tileY = 0; tileY < opts.height; tileY++) {
    for (let tileX = 0; tileX < opts.width; tileX++) {
      const waterSample = waterNoise.noise2D(tileX * scale, tileY * scale); // [-1, 1]
      if (waterSample > water) {
        terrain.set(tileX, tileY, TILE_WATER);
        continue;
      }
      const forestSample = forestNoise.noise2D((tileX + 19) * scale, (tileY - 23) * scale);
      terrain.set(tileX, tileY, forestSample > forest ? TILE_FOREST : TILE_GRASS);
    }
  }
  return terrain;
}
