import type { BuildingRegistry } from "../buildings";
import type { Identity } from "../citizens";
import type { Position } from "../citizens/position";
import type { ResourceCatalog } from "../resources";
import { RESOURCE_CLOTHING } from "../resources";
import type { StockpileRegistry } from "../zones";

export const MAX_CLOTHING_DURABILITY = 48;
export const LOW_CLOTHING_THRESHOLD = 6;

export interface ClothingFetchContext {
  readonly stockpiles: StockpileRegistry;
  readonly buildings: BuildingRegistry;
  readonly resourceCatalog: ResourceCatalog;
}

export function clampClothingDurability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_CLOTHING_DURABILITY, Math.max(0, Math.trunc(value)));
}

export function decayClothing(identity: Identity, season: string): void {
  const amount = season === "Winter" ? 2 : 1;
  identity.clothingDurability = clampClothingDurability(identity.clothingDurability - amount);
}

export function needsClothing(identity: Pick<Identity, "clothingDurability">): boolean {
  return clampClothingDurability(identity.clothingDurability) <= LOW_CLOTHING_THRESHOLD;
}

export function tryFetchFreshClothing(
  identity: Identity,
  position: Position,
  context: ClothingFetchContext,
): boolean {
  if (!needsClothing(identity)) return false;
  const source = findClothingSource(context, { x: position.tileX, y: position.tileY });
  if (!source) return false;
  if (source.kind === "stockpile") {
    const taken = context.stockpiles.take(source.zoneId, source.slotIndex, 1);
    if (!taken || taken.resourceId !== RESOURCE_CLOTHING || taken.count !== 1) return false;
  } else {
    const taken = context.buildings.takeInternal(source.buildingId, RESOURCE_CLOTHING, 1);
    if (!taken || taken.resourceId !== RESOURCE_CLOTHING || taken.count !== 1) return false;
  }
  identity.clothingDurability = MAX_CLOTHING_DURABILITY;
  return true;
}

export function winterClothingColdPenalty(identity: Pick<Identity, "clothingDurability">, season: string): number {
  return season === "Winter" && clampClothingDurability(identity.clothingDurability) <= 0 ? 1 : 0;
}

function findClothingSource(
  context: ClothingFetchContext,
  origin: { readonly x: number; readonly y: number },
):
  | { readonly kind: "stockpile"; readonly zoneId: number; readonly slotIndex: number; readonly distance: number }
  | { readonly kind: "building"; readonly buildingId: number; readonly distance: number }
  | null {
  let best:
    | { kind: "stockpile"; zoneId: number; slotIndex: number; distance: number }
    | { kind: "building"; buildingId: number; distance: number }
    | null = null;

  for (const building of context.buildings.all()) {
    const held = building.internalInventory.find(
      (line) => line.resourceId === RESOURCE_CLOTHING && line.count > 0,
    );
    if (!held) continue;
    const distance = Math.abs(building.deliveryTileX - origin.x) + Math.abs(building.deliveryTileY - origin.y);
    if (
      !best ||
      distance < best.distance ||
      (distance === best.distance && sourceOrder({ kind: "building", buildingId: building.id, distance }, best) < 0)
    ) {
      best = { kind: "building", buildingId: building.id, distance };
    }
  }

  for (const zone of context.stockpiles.all()) {
    for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex += 1) {
      const slot = zone.slots[slotIndex];
      if (!slot || slot.resourceId !== RESOURCE_CLOTHING || slot.count <= 0) continue;
      if (!context.resourceCatalog.hasAnyFlag(slot.resourceId, ["Clothing"])) continue;
      const tileX = zone.x + (slotIndex % zone.w);
      const tileY = zone.y + Math.trunc(slotIndex / zone.w);
      const distance = Math.abs(tileX - origin.x) + Math.abs(tileY - origin.y);
      const candidate = { kind: "stockpile" as const, zoneId: zone.id, slotIndex, distance };
      if (!best || distance < best.distance || (distance === best.distance && sourceOrder(candidate, best) < 0)) {
        best = candidate;
      }
    }
  }

  return best;
}

function sourceOrder(
  left:
    | { readonly kind: "stockpile"; readonly zoneId: number; readonly slotIndex: number; readonly distance: number }
    | { readonly kind: "building"; readonly buildingId: number; readonly distance: number },
  right:
    | { readonly kind: "stockpile"; readonly zoneId: number; readonly slotIndex: number; readonly distance: number }
    | { readonly kind: "building"; readonly buildingId: number; readonly distance: number },
): number {
  if (left.kind !== right.kind) return left.kind === "building" ? -1 : 1;
  if (left.kind === "building" && right.kind === "building") return left.buildingId - right.buildingId;
  if (left.kind === "stockpile" && right.kind === "stockpile") {
    return left.zoneId - right.zoneId || left.slotIndex - right.slotIndex;
  }
  return 0;
}
