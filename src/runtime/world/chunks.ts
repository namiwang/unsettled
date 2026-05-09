export const WORLD_CHUNK_SIZE = 32;

export interface ChunkCoord {
  readonly id: number;
  readonly chunkX: number;
  readonly chunkY: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface ChunkGridDimensions {
  readonly width: number;
  readonly height: number;
  readonly chunkSize?: number;
}

export class ChunkGrid {
  readonly width: number;
  readonly height: number;
  readonly chunkSize: number;
  readonly columns: number;
  readonly rows: number;
  readonly count: number;
  readonly dirtyBits: Uint8Array;

  private dirtyRevision = 0;
  private readonly dirtyRevisions: Uint32Array;

  constructor(dims: ChunkGridDimensions) {
    if (!Number.isInteger(dims.width) || dims.width <= 0) {
      throw new RangeError(`chunk grid width must be a positive integer (got ${dims.width})`);
    }
    if (!Number.isInteger(dims.height) || dims.height <= 0) {
      throw new RangeError(`chunk grid height must be a positive integer (got ${dims.height})`);
    }
    const chunkSize = dims.chunkSize ?? WORLD_CHUNK_SIZE;
    if (!Number.isInteger(chunkSize) || chunkSize <= 0) {
      throw new RangeError(`chunk size must be a positive integer (got ${chunkSize})`);
    }
    this.width = dims.width;
    this.height = dims.height;
    this.chunkSize = chunkSize;
    this.columns = Math.ceil(this.width / this.chunkSize);
    this.rows = Math.ceil(this.height / this.chunkSize);
    this.count = this.columns * this.rows;
    this.dirtyBits = new Uint8Array(Math.ceil(this.count / 8));
    this.dirtyRevisions = new Uint32Array(this.count);
  }

  get revision(): number {
    return this.dirtyRevision >>> 0;
  }

  inBounds(tileX: number, tileY: number): boolean {
    return tileX >= 0 && tileY >= 0 && tileX < this.width && tileY < this.height;
  }

  chunkIdForTile(tileX: number, tileY: number): number {
    if (!this.inBounds(tileX, tileY)) {
      throw new RangeError(`tile (${tileX}, ${tileY}) is outside ${this.width}×${this.height}`);
    }
    return this.chunkId(Math.trunc(tileX / this.chunkSize), Math.trunc(tileY / this.chunkSize));
  }

  chunkId(chunkX: number, chunkY: number): number {
    if (!this.chunkInBounds(chunkX, chunkY)) {
      throw new RangeError(`chunk (${chunkX}, ${chunkY}) is outside ${this.columns}×${this.rows}`);
    }
    return chunkY * this.columns + chunkX;
  }

  chunkInBounds(chunkX: number, chunkY: number): boolean {
    return chunkX >= 0 && chunkY >= 0 && chunkX < this.columns && chunkY < this.rows;
  }

  chunk(id: number): ChunkCoord {
    if (!Number.isInteger(id) || id < 0 || id >= this.count) {
      throw new RangeError(`chunk id ${id} is outside 0..${this.count - 1}`);
    }
    const chunkX = id % this.columns;
    const chunkY = Math.trunc(id / this.columns);
    return this.chunkAt(chunkX, chunkY);
  }

  chunkAt(chunkX: number, chunkY: number): ChunkCoord {
    const id = this.chunkId(chunkX, chunkY);
    const minX = chunkX * this.chunkSize;
    const minY = chunkY * this.chunkSize;
    return {
      id,
      chunkX,
      chunkY,
      minX,
      minY,
      maxX: Math.min(this.width, minX + this.chunkSize),
      maxY: Math.min(this.height, minY + this.chunkSize),
    };
  }

  allChunks(): ChunkCoord[] {
    const chunks: ChunkCoord[] = [];
    for (let chunkY = 0; chunkY < this.rows; chunkY += 1) {
      for (let chunkX = 0; chunkX < this.columns; chunkX += 1) {
        chunks.push(this.chunkAt(chunkX, chunkY));
      }
    }
    return chunks;
  }

  markTileDirty(tileX: number, tileY: number): void {
    this.markChunkDirty(this.chunkIdForTile(tileX, tileY));
  }

  markChunkDirty(chunkId: number): void {
    if (!Number.isInteger(chunkId) || chunkId < 0 || chunkId >= this.count) {
      throw new RangeError(`chunk id ${chunkId} is outside 0..${this.count - 1}`);
    }
    const byteIndex = chunkId >>> 3;
    const mask = 1 << (chunkId & 7);
    if (!((this.dirtyBits[byteIndex] ?? 0) & mask)) {
      this.dirtyBits[byteIndex] = (this.dirtyBits[byteIndex] ?? 0) | mask;
    }
    this.dirtyRevision = (this.dirtyRevision + 1) >>> 0;
    this.dirtyRevisions[chunkId] = this.dirtyRevision;
  }

  isChunkDirty(chunkId: number): boolean {
    if (!Number.isInteger(chunkId) || chunkId < 0 || chunkId >= this.count) return false;
    return Boolean((this.dirtyBits[chunkId >>> 3] ?? 0) & (1 << (chunkId & 7)));
  }

  dirtyChunks(): ChunkCoord[] {
    const chunks: ChunkCoord[] = [];
    for (let chunkId = 0; chunkId < this.count; chunkId += 1) {
      if (this.isChunkDirty(chunkId)) chunks.push(this.chunk(chunkId));
    }
    return chunks;
  }

  dirtyChunksWithRevisions(): Array<ChunkCoord & { readonly revision: number }> {
    const chunks: Array<ChunkCoord & { readonly revision: number }> = [];
    for (let chunkId = 0; chunkId < this.count; chunkId += 1) {
      const revision = this.dirtyRevisions[chunkId] ?? 0;
      if (revision > 0) chunks.push({ ...this.chunk(chunkId), revision });
    }
    return chunks;
  }

  drainDirtyChunks(): ChunkCoord[] {
    const chunks = this.dirtyChunks();
    if (chunks.length > 0) this.clearDirty();
    return chunks;
  }

  clearDirty(): void {
    this.dirtyBits.fill(0);
  }
}

export function createChunkGrid(dims: ChunkGridDimensions): ChunkGrid {
  return new ChunkGrid(dims);
}
