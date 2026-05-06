import { createRng, type Streams } from "../../engine/rng";
import { generateTerrain } from "./generator";
import { createSpatial, type Spatial } from "./spatial";
import type { Terrain } from "./terrain";

export { generateTerrain, TILE_GRASS, TILE_WATER } from "./generator";
export { createSpatial, DEFAULT_BUCKET_SIZE, type Spatial } from "./spatial";
export { Terrain, type TerrainDimensions } from "./terrain";

export interface WorldOptions {
  /** world seed — same value reproduces the same terrain */
  seed: bigint;
  /** square map dimensions (terrain is `width × height`) */
  width?: number;
  height?: number;
}

export interface World {
  seed: bigint;
  rng: Streams;
  terrain: Terrain;
  spatial: Spatial<unknown>;
}

const DEFAULT_DIM = 64;

export function createWorld(opts: WorldOptions): World {
  const width = opts.width ?? DEFAULT_DIM;
  const height = opts.height ?? DEFAULT_DIM;
  const rng = createRng(opts.seed);
  const terrain = generateTerrain(rng.world, { width, height });
  const spatial = createSpatial<unknown>();
  return { seed: opts.seed, rng, terrain, spatial };
}
