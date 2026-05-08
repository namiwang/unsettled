import type { BuildingInventorySnapshot, BuildingSnapshot } from "../buildings";
import type { ResourceCatalog } from "../resources";

export type DistributionCategory = "food" | "fuel";

export interface DistributionSource {
  readonly buildingId: number;
  readonly resourceId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly distance: number;
  readonly source: "market" | "building";
}

export interface StockBreakdownLine {
  readonly category: string;
  readonly count: number;
}

export function selectHouseholdPullSource(
  buildings: readonly BuildingSnapshot[],
  catalog: ResourceCatalog,
  origin: { readonly x: number; readonly y: number },
  category: DistributionCategory,
): DistributionSource | null {
  return (
    selectMarketSource(buildings, catalog, origin, category) ??
    selectFallbackBuildingSource(buildings, catalog, origin, category)
  );
}

export function selectMarketSource(
  buildings: readonly BuildingSnapshot[],
  catalog: ResourceCatalog,
  origin: { readonly x: number; readonly y: number },
  category: DistributionCategory,
): DistributionSource | null {
  return selectBuildingSource(buildings, catalog, origin, category, "market");
}

export function selectFallbackBuildingSource(
  buildings: readonly BuildingSnapshot[],
  catalog: ResourceCatalog,
  origin: { readonly x: number; readonly y: number },
  category: DistributionCategory,
): DistributionSource | null {
  return selectBuildingSource(buildings, catalog, origin, category, "building");
}

export function stockBreakdownForInventory(
  inventory: readonly BuildingInventorySnapshot[],
  catalog: ResourceCatalog,
): readonly StockBreakdownLine[] {
  const counts = new Map<string, number>();
  for (const line of inventory) {
    if (line.count <= 0) continue;
    const category = categoryForResource(line.resourceId, catalog);
    counts.set(category, (counts.get(category) ?? 0) + Math.trunc(line.count));
  }
  return Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => left.category.localeCompare(right.category));
}

export function isMarketBuilding(building: Pick<BuildingSnapshot, "defId" | "state">): boolean {
  return building.state === "built" && building.defId === "building.market";
}

function selectBuildingSource(
  buildings: readonly BuildingSnapshot[],
  catalog: ResourceCatalog,
  origin: { readonly x: number; readonly y: number },
  category: DistributionCategory,
  source: "market" | "building",
): DistributionSource | null {
  let best: DistributionSource | null = null;
  for (const building of buildings) {
    if (building.state !== "built") continue;
    const isMarket = isMarketBuilding(building);
    if (source === "market" && !isMarket) continue;
    if (source === "building" && isMarket) continue;
    const distance = Math.abs(building.deliveryTileX - origin.x) + Math.abs(building.deliveryTileY - origin.y);
    if (source === "market" && building.radius > 0 && distance > building.radius) continue;
    const resourceId = firstMatchingResource(building.internalInventory, catalog, category);
    if (!resourceId) continue;
    if (!best || distance < best.distance || (distance === best.distance && building.id < best.buildingId)) {
      best = {
        buildingId: building.id,
        resourceId,
        tileX: building.deliveryTileX,
        tileY: building.deliveryTileY,
        distance,
        source,
      };
    }
  }
  return best;
}

function firstMatchingResource(
  inventory: readonly BuildingInventorySnapshot[],
  catalog: ResourceCatalog,
  category: DistributionCategory,
): string | null {
  for (const line of [...inventory].sort((left, right) => left.resourceId.localeCompare(right.resourceId))) {
    if (line.count <= 0) continue;
    if (category === "food" && catalog.isEdible(line.resourceId)) return line.resourceId;
    if (category === "fuel" && catalog.isFuel(line.resourceId)) return line.resourceId;
  }
  return null;
}

function categoryForResource(resourceId: string, catalog: ResourceCatalog): string {
  const flags = catalog.flagsFor(resourceId);
  if (flags.includes("Edible")) return "Food";
  if (flags.includes("Fuel")) return "Fuel";
  if (flags.includes("Tool")) return "Tools";
  if (flags.includes("Health")) return "Health";
  if (flags.includes("Wood")) return "Wood";
  if (flags.includes("Iron")) return "Iron";
  if (flags.includes("Construction")) return "Construction";
  return "Goods";
}
