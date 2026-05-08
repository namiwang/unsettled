import type { Camera } from "./camera";
import { TILE_SIZE } from "./constants";
import type { RenderSurface } from "./types";

export interface TileCullBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface TileCullOptions {
  readonly camera: Camera;
  readonly surface: Pick<RenderSurface, "width" | "height">;
  readonly mapWidth: number;
  readonly mapHeight: number;
  readonly marginTiles?: number;
}

const DEFAULT_MARGIN_TILES = 4;

export function tileCullBounds(options: TileCullOptions): TileCullBounds {
  const margin = Math.max(0, Math.trunc(options.marginTiles ?? DEFAULT_MARGIN_TILES));
  const zoom = Math.max(0.001, options.camera.zoom);
  const worldWidth = options.surface.width / zoom;
  const worldHeight = options.surface.height / zoom;
  return {
    minX: clamp(Math.floor(options.camera.x / TILE_SIZE) - margin, 0, options.mapWidth),
    minY: clamp(Math.floor(options.camera.y / TILE_SIZE) - margin, 0, options.mapHeight),
    maxX: clamp(
      Math.ceil((options.camera.x + worldWidth) / TILE_SIZE) + margin,
      0,
      options.mapWidth,
    ),
    maxY: clamp(
      Math.ceil((options.camera.y + worldHeight) / TILE_SIZE) + margin,
      0,
      options.mapHeight,
    ),
  };
}

export function pointInCullBounds(
  bounds: TileCullBounds | null,
  tileX: number,
  tileY: number,
): boolean {
  if (!bounds) return true;
  return tileX >= bounds.minX && tileY >= bounds.minY && tileX < bounds.maxX && tileY < bounds.maxY;
}

export function rectIntersectsCullBounds(
  bounds: TileCullBounds | null,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  if (!bounds) return true;
  const minX = Math.trunc(x);
  const minY = Math.trunc(y);
  const maxX = minX + Math.max(1, Math.trunc(w));
  const maxY = minY + Math.max(1, Math.trunc(h));
  return minX < bounds.maxX && maxX > bounds.minX && minY < bounds.maxY && maxY > bounds.minY;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
