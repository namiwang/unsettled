import { createRng, type Rng } from "../../engine/rng";
import { BiomeMap, generateBiomeMap } from "./biome";
import type { ChunkCoord, ChunkGrid } from "./chunks";
import { type CostGrid, createCostGrid } from "./costGrid";
import { createFishStockMap, type FishStockMap, type FishStockSnapshot } from "./fish-stocks";
import { generateTerrain } from "./generator";
import { createSpatial, type Spatial } from "./spatial";
import { type ClimateRegion, DEFAULT_CLIMATE_REGION } from "./temperature";
import { Terrain } from "./terrain";

export {
  applyFaunaYield,
  applyFertilityYield,
  BIOME_CLIMATE_BAND_COLD,
  BIOME_CLIMATE_BAND_TEMPERATE,
  BIOME_CLIMATE_BAND_WARM,
  BIOME_CLIMATE_BANDS,
  type BiomeClimateBand,
  type BiomeClimateBandId,
  BiomeMap,
  climateBandName,
  DEFAULT_BIOME_DENSITY,
  faunaYieldModifier,
  fertilityYieldModifier,
  generateBiomeMap,
} from "./biome";
export { type ChunkCoord, ChunkGrid, createChunkGrid, WORLD_CHUNK_SIZE } from "./chunks";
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
export {
  applyFishStockYield,
  createFishStockMap,
  FishStockMap,
  type FishStockSnapshot,
  fishStockYieldModifier,
  MAX_FISH_STOCK,
  MONTHLY_FISH_STOCK_RECOVERY,
} from "./fish-stocks";
export { generateTerrain, TILE_GRASS, TILE_WATER } from "./generator";
export {
  createResourceNodeRegistry,
  nearestResourceNode,
  RESOURCE_NODE_KINDS,
  type ResourceNodeKind,
  ResourceNodeRegistry,
  type ResourceNodeSnapshot,
} from "./nodes";
export {
  MIN_TREE_REGROWTH_FERTILITY,
  NATURAL_TREE_REGROWTH_INTERVAL_TICKS,
  nextNaturalTreeRegrowthTick,
  runNaturalTreeRegrowth,
  TREE_SAPLING_MATURE_TICKS,
  type TreeRegrowthBlockReason,
  type TreeRegrowthStatus,
  treeRegrowthStatus,
} from "./regrowth";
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
  climateRegion?: ClimateRegion;
  biomeClimateBands?: Uint8Array;
  biomeFertility?: Uint8Array;
  biomeFauna?: Uint8Array;
  fishStocks?: readonly FishStockSnapshot[];
  rngDraws?: number;
}

export interface World {
  seed: bigint;
  rng: Rng;
  terrain: Terrain;
  biome: BiomeMap;
  fishStocks: FishStockMap;
  costGrid: CostGrid;
  spatial: Spatial<unknown>;
  chunks: ChunkGrid;
  markTileDirty(tileX: number, tileY: number): void;
  drainDirtyTerrainChunks(): ChunkCoord[];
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
  const biome =
    opts.biomeClimateBands && opts.biomeFertility && opts.biomeFauna
      ? new BiomeMap(
          { width, height },
          {
            climateBands: opts.biomeClimateBands,
            fertility: opts.biomeFertility,
            fauna: opts.biomeFauna,
          },
        )
      : generateBiomeMap({
          seed: opts.seed,
          terrain,
          climateRegion: opts.climateRegion ?? DEFAULT_CLIMATE_REGION,
        });
  const fishStocks = createFishStockMap(terrain, opts.fishStocks ?? []);
  const costGrid = createCostGrid(terrain);
  const spatial = createSpatial<unknown>();
  terrain.clearDirtyChunks();
  return {
    seed: opts.seed,
    rng,
    terrain,
    biome,
    fishStocks,
    costGrid,
    spatial,
    chunks: terrain.chunks,
    markTileDirty(tileX: number, tileY: number): void {
      terrain.markTileDirty(tileX, tileY);
    },
    drainDirtyTerrainChunks(): ChunkCoord[] {
      return terrain.drainDirtyChunks();
    },
  };
}
