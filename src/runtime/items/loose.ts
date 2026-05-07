import { type Carry } from "../citizens/components";

export interface LooseItemSnapshot {
  readonly id: number;
  readonly resourceId: string;
  readonly count: number;
  readonly tileX: number;
  readonly tileY: number;
}

export class LooseItemRegistry {
  private nextLooseItemId = 1;
  private readonly itemsById = new Map<number, LooseItemSnapshot>();

  create(resourceId: string, count: number, tileX: number, tileY: number): LooseItemSnapshot {
    if (resourceId.length === 0) throw new RangeError("resourceId is required");
    if (!Number.isInteger(count) || count <= 0 || count > 0xff) {
      throw new RangeError("loose item count must be 1..255");
    }
    const item: LooseItemSnapshot = {
      id: this.nextLooseItemId++,
      resourceId,
      count,
      tileX,
      tileY,
    };
    this.itemsById.set(item.id, item);
    return item;
  }

  get(itemId: number): LooseItemSnapshot | null {
    return this.itemsById.get(itemId) ?? null;
  }

  remove(itemId: number): LooseItemSnapshot | null {
    const item = this.itemsById.get(itemId) ?? null;
    if (!item) return null;
    this.itemsById.delete(itemId);
    return item;
  }

  decrement(itemId: number, count: number): LooseItemSnapshot | null {
    const item = this.itemsById.get(itemId) ?? null;
    if (!item || !Number.isInteger(count) || count <= 0) return null;
    const nextCount = item.count - count;
    if (nextCount <= 0) return this.remove(itemId);
    const next = { ...item, count: nextCount };
    this.itemsById.set(itemId, next);
    return next;
  }

  atTile(tileX: number, tileY: number): LooseItemSnapshot[] {
    return this.all().filter((item) => item.tileX === tileX && item.tileY === tileY);
  }

  all(): LooseItemSnapshot[] {
    return Array.from(this.itemsById.values()).sort(
      (leftItem, rightItem) => leftItem.id - rightItem.id,
    );
  }

  restore(items: readonly LooseItemSnapshot[]): void {
    this.clear();
    let maxItemId = 0;
    for (const item of [...items].sort((left, right) => left.id - right.id)) {
      this.itemsById.set(item.id, { ...item });
      maxItemId = Math.max(maxItemId, item.id);
    }
    this.nextLooseItemId = maxItemId + 1;
  }

  countResource(resourceId: string): number {
    let count = 0;
    for (const item of this.itemsById.values()) {
      if (item.resourceId === resourceId) count += item.count;
    }
    return count;
  }

  clear(): void {
    this.nextLooseItemId = 1;
    this.itemsById.clear();
  }
}

export function createLooseItemRegistry(): LooseItemRegistry {
  return new LooseItemRegistry();
}

export function pickupLooseItem(carry: Carry, items: LooseItemRegistry, itemId: number): boolean {
  const item = items.get(itemId);
  if (!item) return false;
  const count = Math.min(item.count, carry.capacity);
  if (!carry.take(item.resourceId, count)) return false;
  items.decrement(itemId, count);
  return true;
}

export function dropCarryAt(
  carry: Carry,
  items: LooseItemRegistry,
  tileX: number,
  tileY: number,
): LooseItemSnapshot | null {
  if (carry.isEmpty() || carry.resourceId === null) return null;
  const item = items.create(carry.resourceId, carry.count, tileX, tileY);
  carry.clear();
  return item;
}
