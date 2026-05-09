import {
  TILE_FOREST,
  TILE_MARSH,
  TILE_PATH,
  TILE_ROAD,
  TILE_SAND,
  TILE_SNOW,
} from "./costGrid";
import { TILE_GRASS, TILE_WATER } from "./generator";
import type { ClimateRegion } from "./temperature";
import type { Terrain } from "./terrain";

export const BIOME_CLIMATE_BANDS = ["cold", "temperate", "warm"] as const;
export type BiomeClimateBand = (typeof BIOME_CLIMATE_BANDS)[number];

export const BIOME_CLIMATE_BAND_COLD = 0;
export const BIOME_CLIMATE_BAND_TEMPERATE = 1;
export const BIOME_CLIMATE_BAND_WARM = 2;
export type BiomeClimateBandId =
  | typeof BIOME_CLIMATE_BAND_COLD
  | typeof BIOME_CLIMATE_BAND_TEMPERATE
  | typeof BIOME_CLIMATE_BAND_WARM;

export interface BiomeDimensions {
  readonly width: number;
  readonly height: number;
}

export interface BiomeTables {
  readonly climateBands: Uint8Array;
  readonly fertility: Uint8Array;
  readonly fauna: Uint8Array;
}

export interface GenerateBiomeMapInput {
  readonly seed: bigint;
  readonly terrain: Terrain;
  readonly climateRegion: ClimateRegion;
}

export const DEFAULT_BIOME_DENSITY = 5;

const CLIMATE_SALT = 0x5eed_6400n;
const ALTITUDE_SALT = 0xa771_7d0en;
const FERTILITY_SALT = 0xfed7_1117n;
const FAUNA_SALT = 0xf4a0_6400n;

export class BiomeMap {
  readonly width: number;
  readonly height: number;
  readonly climateBands: Uint8Array;
  readonly fertility: Uint8Array;
  readonly fauna: Uint8Array;

  constructor(dims: BiomeDimensions, tables?: BiomeTables) {
    if (!Number.isInteger(dims.width) || dims.width <= 0) {
      throw new RangeError(`BiomeMap width must be a positive integer (got ${dims.width})`);
    }
    if (!Number.isInteger(dims.height) || dims.height <= 0) {
      throw new RangeError(`BiomeMap height must be a positive integer (got ${dims.height})`);
    }
    this.width = dims.width;
    this.height = dims.height;
    const length = this.width * this.height;
    this.climateBands = tables
      ? copyValidatedTable("climateBands", tables.climateBands, length, BIOME_CLIMATE_BAND_WARM)
      : new Uint8Array(length).fill(BIOME_CLIMATE_BAND_TEMPERATE);
    this.fertility = tables
      ? copyValidatedTable("fertility", tables.fertility, length, 10)
      : new Uint8Array(length).fill(DEFAULT_BIOME_DENSITY);
    this.fauna = tables
      ? copyValidatedTable("fauna", tables.fauna, length, 10)
      : new Uint8Array(length).fill(DEFAULT_BIOME_DENSITY);
  }

  inBounds(tileX: number, tileY: number): boolean {
    return tileX >= 0 && tileY >= 0 && tileX < this.width && tileY < this.height;
  }

  index(tileX: number, tileY: number): number {
    if (!this.inBounds(tileX, tileY)) {
      throw new RangeError(`BiomeMap index (${tileX},${tileY}) out of bounds`);
    }
    return tileY * this.width + tileX;
  }

  getClimateBandId(tileX: number, tileY: number): BiomeClimateBandId {
    return this.climateBands[this.index(tileX, tileY)] as BiomeClimateBandId;
  }

  getClimateBand(tileX: number, tileY: number): BiomeClimateBand {
    return climateBandName(this.getClimateBandId(tileX, tileY));
  }

  getFertility(tileX: number, tileY: number): number {
    return this.fertility[this.index(tileX, tileY)] ?? DEFAULT_BIOME_DENSITY;
  }

  getFauna(tileX: number, tileY: number): number {
    return this.fauna[this.index(tileX, tileY)] ?? DEFAULT_BIOME_DENSITY;
  }

  averageFertility(tiles: readonly { readonly x: number; readonly y: number }[]): number {
    return averageBiomeValues(tiles, this, (biome, tileX, tileY) =>
      biome.getFertility(tileX, tileY),
    );
  }

  averageFauna(tiles: readonly { readonly x: number; readonly y: number }[]): number {
    return averageBiomeValues(tiles, this, (biome, tileX, tileY) => biome.getFauna(tileX, tileY));
  }

  averageFaunaInRadius(centerX: number, centerY: number, radius: number): number {
    const normalizedRadius = Math.max(0, Math.trunc(radius));
    let total = 0;
    let count = 0;
    for (let offsetY = -normalizedRadius; offsetY <= normalizedRadius; offsetY += 1) {
      for (let offsetX = -normalizedRadius; offsetX <= normalizedRadius; offsetX += 1) {
        if (Math.abs(offsetX) + Math.abs(offsetY) > normalizedRadius) continue;
        const tileX = centerX + offsetX;
        const tileY = centerY + offsetY;
        if (!this.inBounds(tileX, tileY)) continue;
        total += this.getFauna(tileX, tileY);
        count += 1;
      }
    }
    return count > 0 ? total / count : DEFAULT_BIOME_DENSITY;
  }
}

export function generateBiomeMap(input: GenerateBiomeMapInput): BiomeMap {
  const { seed, terrain, climateRegion } = input;
  const length = terrain.width * terrain.height;
  const climateBands = new Uint8Array(length);
  const fertility = new Uint8Array(length);
  const fauna = new Uint8Array(length);

  for (let tileY = 0; tileY < terrain.height; tileY += 1) {
    for (let tileX = 0; tileX < terrain.width; tileX += 1) {
      const index = tileY * terrain.width + tileX;
      const terrainId = terrain.cells[index] ?? TILE_GRASS;
      const altitude = approximateAltitude(seed, tileX, tileY, terrainId);
      const climateBandId = climateBandForTile({
        seed,
        tileX,
        tileY,
        width: terrain.width,
        height: terrain.height,
        terrainId,
        altitude,
        climateRegion,
      });
      climateBands[index] = climateBandId;
      const fertilityValue = fertilityForTile(
        seed,
        tileX,
        tileY,
        terrainId,
        altitude,
        climateBandId,
      );
      fertility[index] = fertilityValue;
      fauna[index] = faunaForTile(
        seed,
        tileX,
        tileY,
        terrainId,
        fertilityValue,
        climateBandId,
      );
    }
  }

  return new BiomeMap(
    { width: terrain.width, height: terrain.height },
    { climateBands, fertility, fauna },
  );
}

export function climateBandName(id: number): BiomeClimateBand {
  if (id === BIOME_CLIMATE_BAND_COLD) return "cold";
  if (id === BIOME_CLIMATE_BAND_WARM) return "warm";
  return "temperate";
}

export function fertilityYieldModifier(fertility: number): number {
  return (5 + clampBiomeScalar(fertility)) / 10;
}

export function faunaYieldModifier(fauna: number): number {
  return (5 + clampBiomeScalar(fauna)) / 10;
}

export function applyFertilityYield(count: number, fertility: number): number {
  return applyBiomeYield(count, fertilityYieldModifier(fertility));
}

export function applyFaunaYield(count: number, fauna: number): number {
  return applyBiomeYield(count, faunaYieldModifier(fauna));
}

function averageBiomeValues(
  tiles: readonly { readonly x: number; readonly y: number }[],
  biome: BiomeMap,
  read: (biome: BiomeMap, tileX: number, tileY: number) => number,
): number {
  let total = 0;
  let count = 0;
  for (const tile of tiles) {
    if (!biome.inBounds(tile.x, tile.y)) continue;
    total += read(biome, tile.x, tile.y);
    count += 1;
  }
  return count > 0 ? total / count : DEFAULT_BIOME_DENSITY;
}

function applyBiomeYield(count: number, modifier: number): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0 || modifier <= 0) return 0;
  const modified = Math.floor(normalized * modifier);
  return modified <= 0 ? 1 : modified;
}

function climateBandForTile(input: {
  readonly seed: bigint;
  readonly tileX: number;
  readonly tileY: number;
  readonly width: number;
  readonly height: number;
  readonly terrainId: number;
  readonly altitude: number;
  readonly climateRegion: ClimateRegion;
}): BiomeClimateBandId {
  const yProgress = input.height <= 1 ? 0.5 : input.tileY / (input.height - 1);
  const latitudeWarmth = 1 - Math.abs(yProgress - 0.5) * 2;
  const noise = normalizedNoise(input.seed ^ CLIMATE_SALT, input.tileX, input.tileY, input.terrainId);
  const warmth =
    0.25 +
    latitudeWarmth * 0.55 +
    climateRegionWarmth(input.climateRegion) +
    terrainWarmth(input.terrainId) -
    input.altitude * 0.25 +
    noise * 0.18;

  if (warmth < 0.34) return BIOME_CLIMATE_BAND_COLD;
  if (warmth > 0.68) return BIOME_CLIMATE_BAND_WARM;
  return BIOME_CLIMATE_BAND_TEMPERATE;
}

function fertilityForTile(
  seed: bigint,
  tileX: number,
  tileY: number,
  terrainId: number,
  altitude: number,
  climateBandId: BiomeClimateBandId,
): number {
  const noise = Math.floor(
    unitNoise(seed ^ FERTILITY_SALT, tileX, tileY, terrainId) * 5,
  ) - 2;
  const climate =
    climateBandId === BIOME_CLIMATE_BAND_COLD
      ? -2
      : climateBandId === BIOME_CLIMATE_BAND_TEMPERATE
        ? 1
        : 0;
  const altitudePenalty = altitude > 0.72 ? -2 : altitude > 0.56 ? -1 : 0;
  return clampBiomeByte(baseFertility(terrainId) + climate + altitudePenalty + noise, 10);
}

function faunaForTile(
  seed: bigint,
  tileX: number,
  tileY: number,
  terrainId: number,
  fertility: number,
  climateBandId: BiomeClimateBandId,
): number {
  const noise = Math.floor(unitNoise(seed ^ FAUNA_SALT, tileX, tileY, terrainId) * 5) - 2;
  const climate =
    climateBandId === BIOME_CLIMATE_BAND_COLD
      ? -2
      : climateBandId === BIOME_CLIMATE_BAND_TEMPERATE
        ? 1
        : 0;
  const fertilityBoost = Math.trunc((fertility - DEFAULT_BIOME_DENSITY) / 2);
  return clampBiomeByte(baseFauna(terrainId) + climate + fertilityBoost + noise, 10);
}

function approximateAltitude(
  seed: bigint,
  tileX: number,
  tileY: number,
  terrainId: number,
): number {
  const base = baseAltitude(terrainId);
  const variation = normalizedNoise(seed ^ ALTITUDE_SALT, tileX, tileY, terrainId) * 0.22;
  return clamp01(base + variation);
}

function baseAltitude(terrainId: number): number {
  switch (terrainId) {
    case TILE_WATER:
      return 0.05;
    case TILE_MARSH:
      return 0.16;
    case TILE_SAND:
      return 0.2;
    case TILE_FOREST:
      return 0.5;
    case TILE_SNOW:
      return 0.82;
    case TILE_PATH:
    case TILE_ROAD:
    case TILE_GRASS:
    default:
      return 0.34;
  }
}

function baseFertility(terrainId: number): number {
  switch (terrainId) {
    case TILE_WATER:
      return 0;
    case TILE_SAND:
      return 2;
    case TILE_SNOW:
      return 2;
    case TILE_MARSH:
      return 6;
    case TILE_FOREST:
      return 6;
    case TILE_PATH:
    case TILE_ROAD:
      return 2;
    case TILE_GRASS:
    default:
      return 7;
  }
}

function baseFauna(terrainId: number): number {
  switch (terrainId) {
    case TILE_WATER:
      return 2;
    case TILE_SAND:
      return 2;
    case TILE_SNOW:
      return 3;
    case TILE_MARSH:
      return 7;
    case TILE_FOREST:
      return 8;
    case TILE_PATH:
    case TILE_ROAD:
      return 1;
    case TILE_GRASS:
    default:
      return 5;
  }
}

function climateRegionWarmth(region: ClimateRegion): number {
  switch (region) {
    case "alpine":
      return -0.22;
    case "continental":
      return -0.05;
    case "maritime":
      return 0.06;
    case "temperate":
      return 0;
  }
}

function terrainWarmth(terrainId: number): number {
  switch (terrainId) {
    case TILE_SNOW:
      return -0.3;
    case TILE_FOREST:
      return -0.04;
    case TILE_WATER:
      return 0.02;
    case TILE_MARSH:
      return 0.04;
    case TILE_SAND:
      return 0.16;
    default:
      return 0;
  }
}

function copyValidatedTable(
  name: string,
  cells: Uint8Array,
  expectedLength: number,
  maxValue: number,
): Uint8Array {
  if (cells.length !== expectedLength) {
    throw new RangeError(`${name} length (${cells.length}) does not match dimensions`);
  }
  const copy = new Uint8Array(cells);
  for (const value of copy) {
    if (value > maxValue) throw new RangeError(`${name} values must be <= ${maxValue}`);
  }
  return copy;
}

function clampBiomeScalar(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_BIOME_DENSITY;
  return Math.min(10, Math.max(0, value));
}

function clampBiomeByte(value: number, max: number): number {
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function unitNoise(seed: bigint, tileX: number, tileY: number, terrainId: number): number {
  return tileHash(seed, tileX, tileY, terrainId) / 0x100000000;
}

function normalizedNoise(seed: bigint, tileX: number, tileY: number, terrainId: number): number {
  return unitNoise(seed, tileX, tileY, terrainId) * 2 - 1;
}

function tileHash(seed: bigint, tileX: number, tileY: number, terrainId: number): number {
  const seedLow = Number(BigInt.asUintN(32, seed));
  const seedHigh = Number(BigInt.asUintN(32, seed >> 32n));
  let value = seedLow ^ Math.imul(seedHigh, 0x9e3779b1);
  value ^= Math.imul(tileX + 0x85ebca6b, 0xc2b2ae35);
  value ^= Math.imul(tileY + 0x27d4eb2f, 0x165667b1);
  value ^= Math.imul(terrainId + 1, 0xd3a2646c);
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}
