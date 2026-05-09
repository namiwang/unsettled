export interface ObjectPoolOptions<T> {
  readonly create: () => T;
  readonly reset?: (value: T) => void;
  readonly maxRetained?: number;
}

export interface ObjectPoolStats {
  readonly active: number;
  readonly retained: number;
  readonly created: number;
  readonly released: number;
}

const DEFAULT_MAX_RETAINED = 4096;

export class ObjectPool<T extends object> {
  private readonly retained: T[] = [];
  private readonly activeValues = new Set<T>();
  private createdCount = 0;
  private releasedCount = 0;

  constructor(private readonly options: ObjectPoolOptions<T>) {}

  acquire(): T {
    const value = this.retained.pop() ?? this.create();
    if (this.activeValues.has(value)) {
      throw new Error("pooled object was acquired while already active");
    }
    this.activeValues.add(value);
    return value;
  }

  release(value: T): void {
    if (!this.activeValues.delete(value)) {
      throw new Error("pooled object was released twice or did not come from this pool");
    }
    this.options.reset?.(value);
    this.releasedCount += 1;
    if (this.retained.length < (this.options.maxRetained ?? DEFAULT_MAX_RETAINED)) {
      this.retained.push(value);
    }
  }

  drain(): void {
    if (this.activeValues.size > 0) {
      throw new Error(`cannot drain pool with ${this.activeValues.size} active object(s)`);
    }
    this.retained.length = 0;
  }

  stats(): ObjectPoolStats {
    return {
      active: this.activeValues.size,
      retained: this.retained.length,
      created: this.createdCount,
      released: this.releasedCount,
    };
  }

  private create(): T {
    this.createdCount += 1;
    return this.options.create();
  }
}

export function createObjectPool<T extends object>(options: ObjectPoolOptions<T>): ObjectPool<T> {
  return new ObjectPool(options);
}
