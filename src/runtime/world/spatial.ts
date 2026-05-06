import { GridSpatialIndex } from "@esengine/spatial";

/**
 * Wraps `@esengine/spatial`'s `GridSpatialIndex` so the rest of the runtime
 * can swap implementations later (audit checklist item 3 — iteration order).
 * No entities exist in v0.1.2; the index is allocated empty for shape.
 */

export const DEFAULT_BUCKET_SIZE = 4;

export interface SpatialOptions {
  /** square grid bucket size in tiles */
  bucketSize?: number;
}

export interface Spatial<T> {
  readonly raw: GridSpatialIndex<T>;
  /** total inserted items */
  count(): number;
  /** find items within `radius` tiles of `(x, y)` */
  query(x: number, y: number, radius: number): T[];
  /** insert an item at `(x, y)` */
  insert(item: T, x: number, y: number): void;
  /** remove an item; returns true if it was present */
  remove(item: T): boolean;
  /** drop all items */
  clear(): void;
}

export function createSpatial<T>(opts: SpatialOptions = {}): Spatial<T> {
  const bucketSize = opts.bucketSize ?? DEFAULT_BUCKET_SIZE;
  if (!Number.isInteger(bucketSize) || bucketSize <= 0) {
    throw new RangeError(`bucketSize must be a positive integer (got ${bucketSize})`);
  }
  const raw = new GridSpatialIndex<T>({ cellSize: bucketSize });
  return {
    raw,
    count(): number {
      return raw.count;
    },
    query(x: number, y: number, radius: number): T[] {
      return raw.findInRadius({ x, y }, radius);
    },
    insert(item: T, x: number, y: number): void {
      raw.insert(item, { x, y });
    },
    remove(item: T): boolean {
      return raw.remove(item);
    },
    clear(): void {
      raw.clear();
    },
  };
}
