import {
  TILE_FOREST,
  TILE_GRASS,
  TILE_MARSH,
  TILE_PATH,
  TILE_ROAD,
  TILE_SAND,
  TILE_SNOW,
  TILE_WATER,
} from "../../../runtime/world";

export interface TerrainHeightInput {
  readonly width: number;
  readonly height: number;
  readonly terrain: Uint8Array;
}

export interface TerrainHeightMap {
  readonly width: number;
  readonly height: number;
  readonly cornerHeights: Float32Array;
  readonly min: number;
  readonly max: number;
}

const HEIGHT_BY_TERRAIN = new Map<number, number>([
  [TILE_WATER, -0.18],
  [TILE_MARSH, -0.04],
  [TILE_SAND, 0.01],
  [TILE_GRASS, 0.05],
  [TILE_PATH, 0.055],
  [TILE_ROAD, 0.06],
  [TILE_FOREST, 0.13],
  [TILE_SNOW, 0.2],
]);

const AMPLITUDE_BY_TERRAIN = new Map<number, number>([
  [TILE_WATER, 0.006],
  [TILE_MARSH, 0.025],
  [TILE_SAND, 0.035],
  [TILE_GRASS, 0.07],
  [TILE_PATH, 0.025],
  [TILE_ROAD, 0.015],
  [TILE_FOREST, 0.11],
  [TILE_SNOW, 0.09],
]);

export function buildTerrainHeightMap(input: TerrainHeightInput): TerrainHeightMap {
  validateTerrainInput(input);
  const { width, height, terrain } = input;
  const tileHeights = new Float32Array(width * height);
  for (let tileY = 0; tileY < height; tileY += 1) {
    for (let tileX = 0; tileX < width; tileX += 1) {
      const tileIndex = tileY * width + tileX;
      tileHeights[tileIndex] = terrainTileHeight(tileX, tileY, terrain[tileIndex] ?? 0);
    }
  }

  const stride = width + 1;
  const cornerHeights = new Float32Array((width + 1) * (height + 1));
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let cornerY = 0; cornerY <= height; cornerY += 1) {
    for (let cornerX = 0; cornerX <= width; cornerX += 1) {
      let sum = 0;
      let count = 0;
      for (let offsetY = -1; offsetY <= 0; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 0; offsetX += 1) {
          const tileX = cornerX + offsetX;
          const tileY = cornerY + offsetY;
          if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) continue;
          sum += tileHeights[tileY * width + tileX] ?? 0;
          count += 1;
        }
      }
      const heightValue = count > 0 ? sum / count : 0;
      cornerHeights[cornerY * stride + cornerX] = heightValue;
      min = Math.min(min, heightValue);
      max = Math.max(max, heightValue);
    }
  }

  return { width, height, cornerHeights, min, max };
}

export function heightAtCorner(map: TerrainHeightMap, x: number, y: number): number {
  if (x < 0 || y < 0 || x > map.width || y > map.height) {
    throw new RangeError(`height corner (${x}, ${y}) out of bounds (${map.width}×${map.height})`);
  }
  return map.cornerHeights[y * (map.width + 1) + x] ?? 0;
}

export function terrainTileHeight(tileX: number, tileY: number, terrainId: number): number {
  const base = HEIGHT_BY_TERRAIN.get(terrainId) ?? HEIGHT_BY_TERRAIN.get(TILE_GRASS) ?? 0;
  const amplitude =
    AMPLITUDE_BY_TERRAIN.get(terrainId) ?? AMPLITUDE_BY_TERRAIN.get(TILE_GRASS) ?? 0;
  return base + deterministicTerrainNoise(tileX, tileY, terrainId) * amplitude;
}

function validateTerrainInput(input: TerrainHeightInput): void {
  if (!Number.isInteger(input.width) || input.width <= 0) {
    throw new RangeError(`terrain width must be a positive integer (got ${input.width})`);
  }
  if (!Number.isInteger(input.height) || input.height <= 0) {
    throw new RangeError(`terrain height must be a positive integer (got ${input.height})`);
  }
  if (input.terrain.length !== input.width * input.height) {
    throw new RangeError(
      `terrain length ${input.terrain.length} does not match ${input.width}×${input.height}`,
    );
  }
}

function deterministicTerrainNoise(tileX: number, tileY: number, terrainId: number): number {
  let hash = Math.imul(tileX + 0x9e3779b9, 0x85ebca6b);
  hash ^= Math.imul(tileY + 0xc2b2ae35, 0x27d4eb2d);
  hash ^= Math.imul(terrainId + 1, 0x165667b1);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return ((hash >>> 0) / 0xffffffff) * 2 - 1;
}
