import { type ChunkCoord, type ChunkGrid, createChunkGrid } from "./chunks";

/**
 * Terrain — packed `Uint8Array` over a fixed grid. Tile-type ids are u8
 * (0..255). Field is row-major: `index = y * width + x`. Snapshot/replay
 * (phases 1.3/1.4) treat this buffer as authoritative, so all writes go
 * through `set` to keep accounting and chunk dirtiness consistent.
 */

export interface TerrainDimensions {
  width: number;
  height: number;
}

export class Terrain {
  readonly width: number;
  readonly height: number;
  /** raw row-major byte buffer; consumers must not mutate it directly */
  readonly cells: Uint8Array;
  readonly chunks: ChunkGrid;

  constructor(dims: TerrainDimensions, cells?: Uint8Array) {
    if (!Number.isInteger(dims.width) || dims.width <= 0) {
      throw new RangeError(`Terrain width must be a positive integer (got ${dims.width})`);
    }
    if (!Number.isInteger(dims.height) || dims.height <= 0) {
      throw new RangeError(`Terrain height must be a positive integer (got ${dims.height})`);
    }
    this.width = dims.width;
    this.height = dims.height;
    this.chunks = createChunkGrid({ width: this.width, height: this.height });
    if (cells) {
      if (cells.length !== this.width * this.height) {
        throw new RangeError(
          `Terrain cells length (${cells.length}) ≠ width*height (${this.width * this.height})`,
        );
      }
      this.cells = cells;
    } else {
      this.cells = new Uint8Array(this.width * this.height);
    }
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x: number, y: number): number {
    if (!this.inBounds(x, y)) {
      throw new RangeError(`Terrain.get(${x},${y}) out of bounds (${this.width}×${this.height})`);
    }
    return this.cells[y * this.width + x] as number;
  }

  set(x: number, y: number, id: number): void {
    if (!this.inBounds(x, y)) {
      throw new RangeError(`Terrain.set(${x},${y}) out of bounds (${this.width}×${this.height})`);
    }
    if (!Number.isInteger(id) || id < 0 || id > 0xff) {
      throw new RangeError(`Terrain tile id must be a u8 (0..255), got ${id}`);
    }
    const index = y * this.width + x;
    if (this.cells[index] === id) return;
    this.cells[index] = id;
    this.markTileDirty(x, y);
  }

  markTileDirty(x: number, y: number): void {
    this.chunks.markTileDirty(x, y);
  }

  applyChunkCells(chunk: ChunkCoord, cells: Uint8Array): void {
    if (
      chunk.minX < 0 ||
      chunk.minY < 0 ||
      chunk.maxX > this.width ||
      chunk.maxY > this.height ||
      chunk.maxX < chunk.minX ||
      chunk.maxY < chunk.minY
    ) {
      throw new RangeError("terrain chunk bounds do not fit terrain dimensions");
    }
    const chunkWidth = chunk.maxX - chunk.minX;
    const chunkHeight = chunk.maxY - chunk.minY;
    if (cells.length !== chunkWidth * chunkHeight) {
      throw new RangeError(
        `terrain chunk cell length ${cells.length} does not match ${chunkWidth}×${chunkHeight}`,
      );
    }
    let sourceOffset = 0;
    for (let tileY = chunk.minY; tileY < chunk.maxY; tileY += 1) {
      const targetOffset = tileY * this.width + chunk.minX;
      this.cells.set(cells.subarray(sourceOffset, sourceOffset + chunkWidth), targetOffset);
      sourceOffset += chunkWidth;
    }
    this.chunks.markChunkDirty(chunk.id);
  }

  drainDirtyChunks(): ChunkCoord[] {
    return this.chunks.drainDirtyChunks();
  }

  clearDirtyChunks(): void {
    this.chunks.clearDirty();
  }

  forEach(visitor: (x: number, y: number, id: number) => void): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        visitor(x, y, this.cells[y * this.width + x] as number);
      }
    }
  }
}
