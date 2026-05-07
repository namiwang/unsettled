import { TILE_GRASS, TILE_WATER } from "./generator";
import type { Terrain } from "./terrain";

export const COST_IMPASSABLE = 0xff;
export const COST_ROAD = 50;
export const COST_PATH = 70;
export const COST_GRASS = 100;
export const COST_SAND = 110;
export const COST_FOREST = 150;
export const COST_SNOW = 180;
export const COST_MARSH = 250;

export const TILE_SAND = 2;
export const TILE_FOREST = 3;
export const TILE_SNOW = 4;
export const TILE_MARSH = 5;
export const TILE_ROAD = 6;
export const TILE_PATH = 7;

export interface CostGridDimensions {
  readonly width: number;
  readonly height: number;
}

export class CostGrid {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
  version = 0;

  constructor(dims: CostGridDimensions, cells?: Uint8Array) {
    if (!Number.isInteger(dims.width) || dims.width <= 0) {
      throw new RangeError("CostGrid width must be positive");
    }
    if (!Number.isInteger(dims.height) || dims.height <= 0) {
      throw new RangeError("CostGrid height must be positive");
    }
    this.width = dims.width;
    this.height = dims.height;
    this.cells = cells ?? new Uint8Array(this.width * this.height);
    if (this.cells.length !== this.width * this.height) {
      throw new RangeError("CostGrid cells length does not match dimensions");
    }
  }

  inBounds(tileX: number, tileY: number): boolean {
    return tileX >= 0 && tileY >= 0 && tileX < this.width && tileY < this.height;
  }

  index(tileX: number, tileY: number): number {
    if (!this.inBounds(tileX, tileY)) {
      throw new RangeError("CostGrid index out of bounds");
    }
    return tileY * this.width + tileX;
  }

  get(tileX: number, tileY: number): number {
    return this.cells[this.index(tileX, tileY)] as number;
  }

  isWalkable(tileX: number, tileY: number): boolean {
    return (
      this.inBounds(tileX, tileY) && this.cells[tileY * this.width + tileX] !== COST_IMPASSABLE
    );
  }

  setCostForSyntheticEdit(tileX: number, tileY: number, cost: number): void {
    if (!Number.isInteger(cost) || cost < 0 || cost > 0xff) {
      throw new RangeError("cost must be a u8");
    }
    const cellIndex = this.index(tileX, tileY);
    if (this.cells[cellIndex] === cost) return;
    this.cells[cellIndex] = cost;
    this.version = (this.version + 1) >>> 0;
  }

  minWalkableCost(): number {
    let minimum = COST_IMPASSABLE;
    for (const cost of this.cells) {
      if (cost !== COST_IMPASSABLE && cost < minimum) minimum = cost;
    }
    return minimum === COST_IMPASSABLE ? COST_GRASS : minimum;
  }
}

export function terrainCost(tileId: number): number {
  switch (tileId) {
    case TILE_WATER:
      return COST_IMPASSABLE;
    case TILE_GRASS:
      return COST_GRASS;
    case TILE_SAND:
      return COST_SAND;
    case TILE_FOREST:
      return COST_FOREST;
    case TILE_SNOW:
      return COST_SNOW;
    case TILE_MARSH:
      return COST_MARSH;
    case TILE_ROAD:
      return COST_ROAD;
    case TILE_PATH:
      return COST_PATH;
    default:
      return COST_GRASS;
  }
}

export function createCostGrid(terrain: Terrain): CostGrid {
  const cells = new Uint8Array(terrain.width * terrain.height);
  for (let tileY = 0; tileY < terrain.height; tileY++) {
    for (let tileX = 0; tileX < terrain.width; tileX++) {
      cells[tileY * terrain.width + tileX] = terrainCost(terrain.get(tileX, tileY));
    }
  }
  return new CostGrid({ width: terrain.width, height: terrain.height }, cells);
}
