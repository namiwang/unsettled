import type { PackedPathResult } from "./finder";

export interface PathCacheStats {
  readonly size: number;
  readonly hits: number;
  readonly misses: number;
  readonly hitRate: number;
}

export class PathCache {
  private readonly entries = new Map<string, PackedPathResult>();
  private readonly accessOrder: string[] = [];
  private hits = 0;
  private misses = 0;

  constructor(private readonly maxEntries: number) {}

  get(fromIndex: number, toIndex: number, costGridVersion: number): PackedPathResult | null {
    const key = cacheKey(fromIndex, toIndex, costGridVersion);
    const result = this.entries.get(key);
    if (!result) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    this.touch(key);
    return result;
  }

  set(fromIndex: number, toIndex: number, costGridVersion: number, result: PackedPathResult): void {
    const key = cacheKey(fromIndex, toIndex, costGridVersion);
    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      const oldest = this.accessOrder.shift();
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.set(key, result);
    this.touch(key);
  }

  clear(): void {
    this.entries.clear();
    this.accessOrder.length = 0;
    this.hits = 0;
    this.misses = 0;
  }

  stats(): PathCacheStats {
    const total = this.hits + this.misses;
    return {
      size: this.entries.size,
      hits: this.hits,
      misses: this.misses,
      hitRate: total === 0 ? 0 : this.hits / total,
    };
  }

  private touch(key: string): void {
    const existingIndex = this.accessOrder.indexOf(key);
    if (existingIndex >= 0) this.accessOrder.splice(existingIndex, 1);
    this.accessOrder.push(key);
  }
}

export function cacheKey(fromIndex: number, toIndex: number, costGridVersion: number): string {
  return fromIndex + ":" + toIndex + ":" + costGridVersion;
}
