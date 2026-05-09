import type { ChunkCoord } from "../runtime/world";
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

export interface ChunkCullOptions {
  readonly bounds: TileCullBounds | null;
  readonly chunks: ChunkGridLike;
}

export interface ChunkGridLike {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: number;
  readonly columns: number;
  readonly rows: number;
  readonly count: number;
  allChunks?(): ChunkCoord[];
  chunkAt?(chunkX: number, chunkY: number): ChunkCoord;
  chunkIdForTile?(tileX: number, tileY: number): number;
  inBounds?(tileX: number, tileY: number): boolean;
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

export function visibleChunksForBounds(options: ChunkCullOptions): ChunkCoord[] {
  const { bounds, chunks } = options;
  if (!bounds) return allChunks(chunks);
  const minChunkX = clamp(Math.floor(bounds.minX / chunks.chunkSize), 0, chunks.columns);
  const minChunkY = clamp(Math.floor(bounds.minY / chunks.chunkSize), 0, chunks.rows);
  const maxChunkX = clamp(Math.ceil(bounds.maxX / chunks.chunkSize), 0, chunks.columns);
  const maxChunkY = clamp(Math.ceil(bounds.maxY / chunks.chunkSize), 0, chunks.rows);
  const visible: ChunkCoord[] = [];
  for (let chunkY = minChunkY; chunkY < maxChunkY; chunkY += 1) {
    for (let chunkX = minChunkX; chunkX < maxChunkX; chunkX += 1) {
      visible.push(chunkAt(chunks, chunkX, chunkY));
    }
  }
  return visible;
}

export function compareEntityChunkDrawOrder(
  left: { readonly tileX: number; readonly tileY: number; readonly id: number },
  right: { readonly tileX: number; readonly tileY: number; readonly id: number },
  chunks: ChunkGridLike,
): number {
  const leftChunk = chunkInBounds(chunks, left.tileX, left.tileY)
    ? chunkIdForTile(chunks, left.tileX, left.tileY)
    : Number.MAX_SAFE_INTEGER;
  const rightChunk = chunkInBounds(chunks, right.tileX, right.tileY)
    ? chunkIdForTile(chunks, right.tileX, right.tileY)
    : Number.MAX_SAFE_INTEGER;
  return (
    leftChunk - rightChunk ||
    left.tileY + left.tileX - (right.tileY + right.tileX) ||
    left.tileY - right.tileY ||
    left.tileX - right.tileX ||
    left.id - right.id
  );
}

export function allChunks(chunks: ChunkGridLike): ChunkCoord[] {
  if (chunks.allChunks) return chunks.allChunks();
  const all: ChunkCoord[] = [];
  for (let chunkY = 0; chunkY < chunks.rows; chunkY += 1) {
    for (let chunkX = 0; chunkX < chunks.columns; chunkX += 1) {
      all.push(chunkAt(chunks, chunkX, chunkY));
    }
  }
  return all;
}

export function chunkAt(chunks: ChunkGridLike, chunkX: number, chunkY: number): ChunkCoord {
  if (chunks.chunkAt) return chunks.chunkAt(chunkX, chunkY);
  if (chunkX < 0 || chunkY < 0 || chunkX >= chunks.columns || chunkY >= chunks.rows) {
    throw new RangeError(`chunk (${chunkX}, ${chunkY}) is outside ${chunks.columns}×${chunks.rows}`);
  }
  const minX = chunkX * chunks.chunkSize;
  const minY = chunkY * chunks.chunkSize;
  return {
    id: chunkY * chunks.columns + chunkX,
    chunkX,
    chunkY,
    minX,
    minY,
    maxX: Math.min(chunks.width, minX + chunks.chunkSize),
    maxY: Math.min(chunks.height, minY + chunks.chunkSize),
  };
}

export function chunkIdForTile(chunks: ChunkGridLike, tileX: number, tileY: number): number {
  if (chunks.chunkIdForTile) return chunks.chunkIdForTile(tileX, tileY);
  if (!chunkInBounds(chunks, tileX, tileY)) {
    throw new RangeError(`tile (${tileX}, ${tileY}) is outside ${chunks.width}×${chunks.height}`);
  }
  return (
    Math.trunc(tileY / chunks.chunkSize) * chunks.columns +
    Math.trunc(tileX / chunks.chunkSize)
  );
}

export function chunkInBounds(chunks: ChunkGridLike, tileX: number, tileY: number): boolean {
  if (chunks.inBounds) return chunks.inBounds(tileX, tileY);
  return tileX >= 0 && tileY >= 0 && tileX < chunks.width && tileY < chunks.height;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
