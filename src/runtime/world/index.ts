import { createRng, type Rng } from "../../engine/rng";
import { type CostGrid, createCostGrid } from "./costGrid";
import { generateTerrain } from "./generator";
import { createSpatial, type Spatial } from "./spatial";
import { Terrain } from "./terrain";

export {
  COST_FOREST,
  COST_GRASS,
  COST_IMPASSABLE,
  COST_MARSH,
  COST_PATH,
  COST_ROAD,
  COST_SAND,
  COST_SNOW,
  CostGrid,
  createCostGrid,
  terrainCost,
  TILE_FOREST,
  TILE_MARSH,
  TILE_PATH,
  TILE_ROAD,
  TILE_SAND,
  TILE_SNOW,
} from "./costGrid";
export { generateTerrain, TILE_GRASS, TILE_WATER } from "./generator";
export {
  createResourceNodeRegistry,
  nearestResourceNode,
  RESOURCE_NODE_KINDS,
  type ResourceNodeKind,
  ResourceNodeRegistry,
  type ResourceNodeSnapshot,
} from "./nodes";
export { createSpatial, DEFAULT_BUCKET_SIZE, type Spatial } from "./spatial";
export {
  CLIMATE_REGIONS,
  type ClimateRegion,
  DEFAULT_CLIMATE_REGION,
  environmentFromTick,
  type EnvironmentSnapshot,
  firstTickBelowTemperatureC,
  formatTemperatureC,
  isClimateRegion,
  monthlyTemperatureAnchors,
  normalizeClimateRegion,
  temperatureAtTick,
  tileHeatAtTick,
} from "./temperature";
export { Terrain, type TerrainDimensions } from "./terrain";

export interface WorldOptions {
  /** world seed — same value reproduces the same terrain */
  seed: bigint;
  /** square map dimensions (terrain is `width × height`) */
  width?: number;
  height?: number;
  terrainCells?: Uint8Array;
  rngDraws?: number;
}

export interface World {
  seed: bigint;
  rng: Rng;
  terrain: Terrain;
  costGrid: CostGrid;
  spatial: Spatial<unknown>;
}

const DEFAULT_DIM = 64;

export function createWorld(opts: WorldOptions): World {
  const width = opts.width ?? DEFAULT_DIM;
  const height = opts.height ?? DEFAULT_DIM;
  const rng = createRng(opts.seed);
  const terrain = opts.terrainCells
    ? new Terrain({ width, height }, new Uint8Array(opts.terrainCells))
    : generateTerrain(rng, { width, height });
  if (opts.terrainCells && opts.rngDraws !== undefined) rng.advance(opts.rngDraws);
  const costGrid = createCostGrid(terrain);
  const spatial = createSpatial<unknown>();
  return { seed: opts.seed, rng, terrain, costGrid, spatial };
}
