import type { RawMaterialFlag } from "../../engine/content/schema";
import { RAW_MATERIAL_FLAGS } from "../../engine/content/schema";
import type { NutritionGroup } from "../happiness/diet";
import type { ResourceCatalog } from "../resources";

export interface StockpileSlotSnapshot {
  readonly resourceId: string | null;
  readonly count: number;
}

export interface StockpileZoneSnapshot {
  readonly id: number;
  readonly kind: "stockpile";
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly acceptFlags: readonly RawMaterialFlag[];
  readonly reservedCount: number;
  readonly occupancy: number;
  readonly slots: readonly StockpileSlotSnapshot[];
}

export interface StockpileCreateInput {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly acceptFlags?: readonly RawMaterialFlag[] | undefined;
}

export class StockpileRegistry {
  private nextZoneId = 1;
  private readonly zonesById = new Map<number, MutableStockpileZone>();

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  create(input: StockpileCreateInput): StockpileZoneSnapshot | null {
    const rect = normalizeRect(input);
    if (!this.canPlace(rect.x, rect.y, rect.w, rect.h)) return null;
    const slotCount = rect.w * rect.h;
    const zone: MutableStockpileZone = {
      id: this.nextZoneId++,
      kind: "stockpile",
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      acceptFlags: [...(input.acceptFlags ?? DEFAULT_STOCKPILE_FLAGS)],
      slots: Array.from({ length: slotCount }, () => ({ resourceId: null, count: 0 })),
    };
    this.zonesById.set(zone.id, zone);
    return snapshotZone(zone, 0);
  }

  delete(zoneId: number): boolean {
    return this.zonesById.delete(zoneId);
  }

  setAcceptFlags(zoneId: number, acceptFlags: readonly RawMaterialFlag[]): boolean {
    const zone = this.zonesById.get(zoneId);
    if (!zone) return false;
    zone.acceptFlags = [...acceptFlags].sort();
    return true;
  }

  get(zoneId: number, reservedCount = 0): StockpileZoneSnapshot | null {
    const zone = this.zonesById.get(zoneId);
    return zone ? snapshotZone(zone, reservedCount) : null;
  }

  peekSlot(zoneId: number, slotIndex: number): StockpileSlotSnapshot | null {
    const zone = this.zonesById.get(zoneId);
    const slot = zone?.slots[slotIndex];
    return slot ? { resourceId: slot.resourceId, count: slot.count } : null;
  }

  atTile(
    tileX: number,
    tileY: number,
    reservedCountForZone?: (zoneId: number) => number,
  ): StockpileZoneSnapshot | null {
    for (const zone of this.sortedMutableZones()) {
      if (
        tileX >= zone.x &&
        tileY >= zone.y &&
        tileX < zone.x + zone.w &&
        tileY < zone.y + zone.h
      ) {
        return snapshotZone(zone, reservedCountForZone?.(zone.id) ?? 0);
      }
    }
    return null;
  }

  all(reservedCountForZone?: (zoneId: number) => number): StockpileZoneSnapshot[] {
    return this.sortedMutableZones().map((zone) =>
      snapshotZone(zone, reservedCountForZone?.(zone.id) ?? 0),
    );
  }

  restore(zones: readonly StockpileZoneSnapshot[]): void {
    this.clear();
    let maxZoneId = 0;
    for (const zone of [...zones].sort((left, right) => left.id - right.id)) {
      this.zonesById.set(zone.id, {
        id: zone.id,
        kind: "stockpile",
        x: zone.x,
        y: zone.y,
        w: zone.w,
        h: zone.h,
        acceptFlags: [...zone.acceptFlags].sort(),
        slots: zone.slots.map((slot) => ({ resourceId: slot.resourceId, count: slot.count })),
      });
      maxZoneId = Math.max(maxZoneId, zone.id);
    }
    this.nextZoneId = maxZoneId + 1;
  }

  canPlace(x: number, y: number, w: number, h: number): boolean {
    if (w <= 0 || h <= 0 || w > 10 || h > 10) return false;
    if (x < 0 || y < 0 || x + w > this.width || y + h > this.height) return false;
    for (const zone of this.zonesById.values()) {
      if (rectsOverlap({ x, y, w, h }, zone)) return false;
    }
    return true;
  }

  findStorageSlot(
    resourceId: string,
    catalog: ResourceCatalog,
    isSlotReserved: (zoneId: number, slotIndex: number) => boolean,
    origin: { readonly x: number; readonly y: number },
  ): { zoneId: number; slotIndex: number; tileX: number; tileY: number } | null {
    let best: {
      zoneId: number;
      slotIndex: number;
      tileX: number;
      tileY: number;
      distance: number;
    } | null = null;
    for (const zone of this.sortedMutableZones()) {
      if (!catalog.hasAnyFlag(resourceId, zone.acceptFlags)) continue;
      for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex++) {
        const slot = zone.slots[slotIndex];
        if (!slot || isSlotReserved(zone.id, slotIndex)) continue;
        if (slot.resourceId !== null && slot.resourceId !== resourceId) continue;
        if (slot.resourceId === resourceId && slot.count >= catalog.stackSize(resourceId)) continue;
        const tile = slotTile(zone, slotIndex);
        const distance = Math.abs(tile.x - origin.x) + Math.abs(tile.y - origin.y);
        if (
          !best ||
          distance < best.distance ||
          (distance === best.distance &&
            (zone.id < best.zoneId || (zone.id === best.zoneId && slotIndex < best.slotIndex)))
        ) {
          best = { zoneId: zone.id, slotIndex, tileX: tile.x, tileY: tile.y, distance };
        }
      }
    }
    return best
      ? { zoneId: best.zoneId, slotIndex: best.slotIndex, tileX: best.tileX, tileY: best.tileY }
      : null;
  }

  findEdibleSlot(
    catalog: ResourceCatalog,
    isSlotReserved: (zoneId: number, slotIndex: number) => boolean,
    origin: { readonly x: number; readonly y: number },
    preferredGroups: readonly NutritionGroup[] = [],
  ): {
    zoneId: number;
    slotIndex: number;
    tileX: number;
    tileY: number;
    resourceId: string;
  } | null {
    let best: {
      zoneId: number;
      slotIndex: number;
      tileX: number;
      tileY: number;
      resourceId: string;
      distance: number;
      preferred: boolean;
    } | null = null;
    const preferred = new Set(preferredGroups);
    for (const zone of this.sortedMutableZones()) {
      for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex++) {
        const slot = zone.slots[slotIndex];
        if (!slot?.resourceId || slot.count <= 0 || isSlotReserved(zone.id, slotIndex)) continue;
        if (!catalog.isEdible(slot.resourceId)) continue;
        const tile = slotTile(zone, slotIndex);
        const distance = Math.abs(tile.x - origin.x) + Math.abs(tile.y - origin.y);
        const isPreferred = preferred.has(catalog.nutritionGroup(slot.resourceId) as NutritionGroup);
        if (
          !best ||
          (isPreferred && !best.preferred) ||
          (isPreferred === best.preferred &&
            (distance < best.distance ||
              (distance === best.distance &&
                (zone.id < best.zoneId || (zone.id === best.zoneId && slotIndex < best.slotIndex)))))
        ) {
          best = {
            zoneId: zone.id,
            slotIndex,
            tileX: tile.x,
            tileY: tile.y,
            resourceId: slot.resourceId,
            distance,
            preferred: isPreferred,
          };
        }
      }
    }
    return best
      ? {
          zoneId: best.zoneId,
          slotIndex: best.slotIndex,
          tileX: best.tileX,
          tileY: best.tileY,
          resourceId: best.resourceId,
        }
      : null;
  }

  store(
    zoneId: number,
    slotIndex: number,
    resourceId: string,
    count: number,
    catalog: ResourceCatalog,
  ): boolean {
    const zone = this.zonesById.get(zoneId);
    const slot = zone?.slots[slotIndex];
    if (!zone || !slot || count <= 0) return false;
    if (!catalog.hasAnyFlag(resourceId, zone.acceptFlags)) return false;
    if (slot.resourceId !== null && slot.resourceId !== resourceId) return false;
    const nextCount = slot.count + count;
    if (nextCount > catalog.stackSize(resourceId)) return false;
    slot.resourceId = resourceId;
    slot.count = nextCount;
    return true;
  }

  take(
    zoneId: number,
    slotIndex: number,
    count: number,
  ): { resourceId: string; count: number } | null {
    const zone = this.zonesById.get(zoneId);
    const slot = zone?.slots[slotIndex];
    if (!slot?.resourceId || slot.count <= 0 || count <= 0) return null;
    const taken = Math.min(count, slot.count);
    const resourceId = slot.resourceId;
    slot.count -= taken;
    if (slot.count <= 0) {
      slot.resourceId = null;
      slot.count = 0;
    }
    return { resourceId, count: taken };
  }

  countResource(resourceId: string): number {
    let count = 0;
    for (const zone of this.zonesById.values()) {
      for (const slot of zone.slots) {
        if (slot.resourceId === resourceId) count += slot.count;
      }
    }
    return count;
  }

  countEdible(catalog: ResourceCatalog): number {
    let count = 0;
    for (const zone of this.zonesById.values()) {
      for (const slot of zone.slots) {
        if (slot.resourceId && catalog.isEdible(slot.resourceId)) count += slot.count;
      }
    }
    return count;
  }

  clear(): void {
    this.nextZoneId = 1;
    this.zonesById.clear();
  }

  private sortedMutableZones(): MutableStockpileZone[] {
    return Array.from(this.zonesById.values()).sort(
      (leftZone, rightZone) => leftZone.id - rightZone.id,
    );
  }
}

interface MutableStockpileZone {
  id: number;
  kind: "stockpile";
  x: number;
  y: number;
  w: number;
  h: number;
  acceptFlags: RawMaterialFlag[];
  slots: MutableStockpileSlot[];
}

interface MutableStockpileSlot {
  resourceId: string | null;
  count: number;
}

export const DEFAULT_STOCKPILE_FLAGS: readonly RawMaterialFlag[] = RAW_MATERIAL_FLAGS;

export function createStockpileRegistry(width: number, height: number): StockpileRegistry {
  return new StockpileRegistry(width, height);
}

export function slotTile(
  zone: Pick<StockpileZoneSnapshot, "x" | "y" | "w">,
  slotIndex: number,
): { x: number; y: number } {
  return { x: zone.x + (slotIndex % zone.w), y: zone.y + Math.trunc(slotIndex / zone.w) };
}

function normalizeRect(input: StockpileCreateInput): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const x = Math.trunc(input.x);
  const y = Math.trunc(input.y);
  const w = Math.trunc(input.w);
  const h = Math.trunc(input.h);
  return { x, y, w, h };
}

function snapshotZone(zone: MutableStockpileZone, reservedCount: number): StockpileZoneSnapshot {
  return {
    id: zone.id,
    kind: zone.kind,
    x: zone.x,
    y: zone.y,
    w: zone.w,
    h: zone.h,
    acceptFlags: [...zone.acceptFlags],
    reservedCount,
    occupancy: zone.slots.filter((slot) => slot.resourceId !== null && slot.count > 0).length,
    slots: zone.slots.map((slot) => ({ resourceId: slot.resourceId, count: slot.count })),
  };
}

function rectsOverlap(
  leftRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  rightRect: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
): boolean {
  return (
    leftRect.x < rightRect.x + rightRect.w &&
    leftRect.x + leftRect.w > rightRect.x &&
    leftRect.y < rightRect.y + rightRect.h &&
    leftRect.y + leftRect.h > rightRect.y
  );
}
