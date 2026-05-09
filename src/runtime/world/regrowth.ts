import { calendarFromTick, type Season, TICKS_PER_DAY, TICKS_PER_YEAR } from "../calendar";
import { BIOME_CLIMATE_BAND_COLD, type BiomeMap, climateBandName } from "./biome";
import { TILE_FOREST } from "./costGrid";
import { TILE_GRASS } from "./generator";
import type { ResourceNodeRegistry, ResourceNodeSnapshot } from "./nodes";
import type { Terrain } from "./terrain";

export const NATURAL_TREE_REGROWTH_INTERVAL_TICKS = TICKS_PER_DAY * 14;
export const TREE_SAPLING_MATURE_TICKS = TICKS_PER_YEAR;
export const MIN_TREE_REGROWTH_FERTILITY = 3;

export type TreeRegrowthBlockReason =
  | "occupied"
  | "season"
  | "low-fertility"
  | "no-adjacent-forest";

export interface TreeRegrowthStatus {
  readonly eligible: boolean;
  readonly reason: TreeRegrowthBlockReason | null;
  readonly nextWindowTick: number;
  readonly ticksUntilWindow: number;
  readonly daysUntilWindow: number;
  readonly fertility: number;
  readonly climate: string;
  readonly season: Season;
}

export interface TreeRegrowthStatusInput {
  readonly terrain: Terrain;
  readonly biome: BiomeMap;
  readonly tileX: number;
  readonly tileY: number;
  readonly tick: number;
  readonly isOccupied?: (tileX: number, tileY: number) => boolean;
}

export interface NaturalTreeRegrowthInput {
  readonly terrain: Terrain;
  readonly biome: BiomeMap;
  readonly nodes: Pick<ResourceNodeRegistry, "create" | "getAtTile">;
  readonly tick: number;
  readonly isBlocked?: (tileX: number, tileY: number) => boolean;
}

export function runNaturalTreeRegrowth(
  input: NaturalTreeRegrowthInput,
): ResourceNodeSnapshot | null {
  if (input.tick <= 0 || input.tick % NATURAL_TREE_REGROWTH_INTERVAL_TICKS !== 0) return null;
  for (let tileY = 0; tileY < input.terrain.height; tileY += 1) {
    for (let tileX = 0; tileX < input.terrain.width; tileX += 1) {
      const status = treeRegrowthStatus({
        terrain: input.terrain,
        biome: input.biome,
        tileX,
        tileY,
        tick: input.tick,
        isOccupied: (x, y) => Boolean(input.nodes.getAtTile(x, y) || input.isBlocked?.(x, y)),
      });
      if (!status?.eligible) continue;
      return input.nodes.create({
        kind: "sapling",
        tileX,
        tileY,
        hits: 1,
        maxHits: 1,
        dropResource: "resource.firewood",
        dropCount: 0,
        createdTick: input.tick,
        matureTick: input.tick + TREE_SAPLING_MATURE_TICKS,
      });
    }
  }
  return null;
}

export function treeRegrowthStatus(input: TreeRegrowthStatusInput): TreeRegrowthStatus | null {
  if (!input.terrain.inBounds(input.tileX, input.tileY)) return null;
  const terrainId = input.terrain.get(input.tileX, input.tileY);
  if (terrainId !== TILE_GRASS && terrainId !== TILE_FOREST) return null;
  const nextWindowTick = nextNaturalTreeRegrowthTick(input.tick);
  const ticksUntilWindow = Math.max(0, nextWindowTick - normalizeTick(input.tick));
  const fertility = input.biome.getFertility(input.tileX, input.tileY);
  const climateBandId = input.biome.getClimateBandId(input.tileX, input.tileY);
  const season = calendarFromTick(input.tick).season;
  const base = {
    nextWindowTick,
    ticksUntilWindow,
    daysUntilWindow: Math.ceil(ticksUntilWindow / TICKS_PER_DAY),
    fertility,
    climate: climateBandName(climateBandId),
    season,
  };

  if (input.isOccupied?.(input.tileX, input.tileY)) {
    return { ...base, eligible: false, reason: "occupied" };
  }
  if (!seasonAllowsTreeRegrowth(climateBandId, season)) {
    return { ...base, eligible: false, reason: "season" };
  }
  if (fertility < MIN_TREE_REGROWTH_FERTILITY) {
    return { ...base, eligible: false, reason: "low-fertility" };
  }
  if (!hasAdjacentForestTerrain(input.terrain, input.tileX, input.tileY)) {
    return { ...base, eligible: false, reason: "no-adjacent-forest" };
  }
  return { ...base, eligible: true, reason: null };
}

export function nextNaturalTreeRegrowthTick(tick: number): number {
  const normalized = normalizeTick(tick);
  if (normalized === 0) return NATURAL_TREE_REGROWTH_INTERVAL_TICKS;
  const remainder = normalized % NATURAL_TREE_REGROWTH_INTERVAL_TICKS;
  return remainder === 0
    ? normalized
    : normalized + NATURAL_TREE_REGROWTH_INTERVAL_TICKS - remainder;
}

function seasonAllowsTreeRegrowth(climateBandId: number, season: Season): boolean {
  if (season === "Winter") return false;
  if (climateBandId === BIOME_CLIMATE_BAND_COLD) return season === "Summer";
  return true;
}

function hasAdjacentForestTerrain(terrain: Terrain, tileX: number, tileY: number): boolean {
  for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      if (offsetX === 0 && offsetY === 0) continue;
      const neighborX = tileX + offsetX;
      const neighborY = tileY + offsetY;
      if (!terrain.inBounds(neighborX, neighborY)) continue;
      if (terrain.get(neighborX, neighborY) === TILE_FOREST) return true;
    }
  }
  return false;
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}
