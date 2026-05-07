import type { BuildingDef } from "../../engine/content/schema";
import type { ResourceNodeRegistry, ResourceNodeSnapshot, Terrain } from "../world";
import { type CostGrid,TILE_FOREST, TILE_GRASS, TILE_WATER } from "../world";
import { TILE_PATH, TILE_ROAD, TILE_SAND } from "../world/costGrid";
import type { StockpileRegistry, StockpileZoneSnapshot } from "../zones";
import type { BuildingCatalog, BuildingRotation } from "./catalog";
import type { BuildingRegistry, BuildingSnapshot } from "./registry";

export interface BuildingPlacementInput {
  readonly defId: string;
  readonly x: number;
  readonly y: number;
  readonly rotation: BuildingRotation;
}

export type BuildingPlacementErrorCode =
  | "unknown-definition"
  | "out-of-bounds"
  | "terrain-blocked"
  | "obstacle"
  | "adjacency-blocked"
  | "landlocked";

export type BuildingPlacementValidation =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: BuildingPlacementErrorCode;
      readonly reason: string;
    };

export interface PlacementValidationContext {
  readonly catalog: BuildingCatalog;
  readonly terrain: Terrain;
  readonly costGrid: CostGrid;
  readonly buildings: Pick<BuildingRegistry, "getAtTile"> | readonly BuildingSnapshot[];
  readonly stockpiles?: Pick<StockpileRegistry, "atTile"> | readonly StockpileZoneSnapshot[];
  readonly resourceNodes?: Pick<ResourceNodeRegistry, "getAtTile"> | readonly ResourceNodeSnapshot[];
}

export function validateBuildingPlacement(
  input: BuildingPlacementInput,
  context: PlacementValidationContext,
): BuildingPlacementValidation {
  const definition = context.catalog.get(input.defId);
  if (!definition) {
    return { ok: false, code: "unknown-definition", reason: "blocked: unknown building" };
  }

  const footprint = context.catalog.footprint(definition, input.rotation);
  for (const tile of footprint.tiles) {
    const tileX = Math.trunc(input.x) + tile.offsetX;
    const tileY = Math.trunc(input.y) + tile.offsetY;
    if (!context.terrain.inBounds(tileX, tileY)) {
      return { ok: false, code: "out-of-bounds", reason: "blocked: outside map" };
    }
    if (!isAllowedTerrain(definition, context.terrain.get(tileX, tileY))) {
      return { ok: false, code: "terrain-blocked", reason: "blocked: requires grass tiles" };
    }
    if (hasBuildingAt(context.buildings, tileX, tileY)) {
      return { ok: false, code: "obstacle", reason: "blocked: overlaps building" };
    }
    if (hasStockpileAt(context.stockpiles, tileX, tileY)) {
      return { ok: false, code: "obstacle", reason: "blocked: overlaps stockpile" };
    }
    if (hasResourceNodeAt(context.resourceNodes, tileX, tileY)) {
      return { ok: false, code: "obstacle", reason: "blocked: overlaps resource" };
    }
  }

  if (definition.tags.includes("requires-water-adjacent") && !hasAdjacentTerrain(input, footprint.tiles, context.terrain, "water")) {
    return { ok: false, code: "adjacency-blocked", reason: "blocked: requires adjacent water" };
  }

  if (!hasAdjacentWalkableTile(input, footprint.tiles, context.costGrid)) {
    return { ok: false, code: "landlocked", reason: "blocked: no adjacent access" };
  }

  return { ok: true };
}

export function placementFootprintTiles(
  input: BuildingPlacementInput,
  catalog: BuildingCatalog,
): readonly { readonly x: number; readonly y: number }[] {
  const definition = catalog.get(input.defId);
  if (!definition) return [];
  return catalog.footprint(definition, input.rotation).tiles.map((tile) => ({
    x: Math.trunc(input.x) + tile.offsetX,
    y: Math.trunc(input.y) + tile.offsetY,
  }));
}

export function findDeliveryTile(
  input: BuildingPlacementInput,
  catalog: BuildingCatalog,
  costGrid: CostGrid,
): { readonly x: number; readonly y: number } | null {
  const definition = catalog.get(input.defId);
  if (!definition) return null;
  const footprint = catalog.footprint(definition, input.rotation);
  const occupied = new Set(
    footprint.tiles.map((tile) => input.x + tile.offsetX + ":" + (input.y + tile.offsetY)),
  );
  const candidates: { x: number; y: number; order: number }[] = [];
  let order = 0;
  for (const tile of footprint.tiles) {
    const tileX = Math.trunc(input.x) + tile.offsetX;
    const tileY = Math.trunc(input.y) + tile.offsetY;
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
      for (let offsetX = -1; offsetX <= 1; offsetX++) {
        if (Math.abs(offsetX) + Math.abs(offsetY) !== 1) continue;
        const candidateX = tileX + offsetX;
        const candidateY = tileY + offsetY;
        const key = candidateX + ":" + candidateY;
        if (occupied.has(key)) continue;
        if (!costGrid.isWalkable(candidateX, candidateY)) continue;
        candidates.push({ x: candidateX, y: candidateY, order });
        order += 1;
      }
    }
  }
  candidates.sort((left, right) => left.y - right.y || left.x - right.x || left.order - right.order);
  const chosen = candidates[0];
  return chosen ? { x: chosen.x, y: chosen.y } : null;
}

function isAllowedTerrain(definition: BuildingDef, terrainId: number): boolean {
  const allowed = definition.footprint?.allowedTerrain ?? ["grass", "forest"];
  const terrainName = terrainNameForId(terrainId);
  if (terrainName === "water") return false;
  return allowed.includes(terrainName);
}

function terrainNameForId(terrainId: number): "grass" | "sand" | "forest" | "road" | "path" | "water" {
  switch (terrainId) {
    case TILE_GRASS:
      return "grass";
    case TILE_FOREST:
      return "forest";
    case TILE_SAND:
      return "sand";
    case TILE_ROAD:
      return "road";
    case TILE_PATH:
      return "path";
    case TILE_WATER:
      return "water";
    default:
      return "grass";
  }
}

function hasAdjacentTerrain(
  input: BuildingPlacementInput,
  footprintTiles: readonly { readonly offsetX: number; readonly offsetY: number }[],
  terrain: Terrain,
  terrainName: ReturnType<typeof terrainNameForId>,
): boolean {
  const occupied = new Set(
    footprintTiles.map((tile) => input.x + tile.offsetX + ":" + (input.y + tile.offsetY)),
  );
  for (const tile of footprintTiles) {
    const tileX = Math.trunc(input.x) + tile.offsetX;
    const tileY = Math.trunc(input.y) + tile.offsetY;
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
      for (let offsetX = -1; offsetX <= 1; offsetX++) {
        if (Math.abs(offsetX) + Math.abs(offsetY) !== 1) continue;
        const candidateX = tileX + offsetX;
        const candidateY = tileY + offsetY;
        if (occupied.has(candidateX + ":" + candidateY)) continue;
        if (!terrain.inBounds(candidateX, candidateY)) continue;
        if (terrainNameForId(terrain.get(candidateX, candidateY)) === terrainName) return true;
      }
    }
  }
  return false;
}

function hasAdjacentWalkableTile(
  input: BuildingPlacementInput,
  footprintTiles: readonly { readonly offsetX: number; readonly offsetY: number }[],
  costGrid: CostGrid,
): boolean {
  const occupied = new Set(
    footprintTiles.map((tile) => input.x + tile.offsetX + ":" + (input.y + tile.offsetY)),
  );
  for (const tile of footprintTiles) {
    const tileX = Math.trunc(input.x) + tile.offsetX;
    const tileY = Math.trunc(input.y) + tile.offsetY;
    for (let offsetY = -1; offsetY <= 1; offsetY++) {
      for (let offsetX = -1; offsetX <= 1; offsetX++) {
        if (Math.abs(offsetX) + Math.abs(offsetY) !== 1) continue;
        const candidateX = tileX + offsetX;
        const candidateY = tileY + offsetY;
        if (occupied.has(candidateX + ":" + candidateY)) continue;
        if (costGrid.isWalkable(candidateX, candidateY)) return true;
      }
    }
  }
  return false;
}

function hasBuildingAt(
  buildings: PlacementValidationContext["buildings"],
  tileX: number,
  tileY: number,
): boolean {
  if ("getAtTile" in buildings) return buildings.getAtTile(tileX, tileY) !== null;
  return buildings.some((building: BuildingSnapshot) =>
    building.footprintTiles.some((tile) => tile.x === tileX && tile.y === tileY),
  );
}

function hasStockpileAt(
  stockpiles: PlacementValidationContext["stockpiles"],
  tileX: number,
  tileY: number,
): boolean {
  if (!stockpiles) return false;
  if ("atTile" in stockpiles) return stockpiles.atTile(tileX, tileY) !== null;
  return stockpiles.some(
    (zone: StockpileZoneSnapshot) =>
      tileX >= zone.x && tileY >= zone.y && tileX < zone.x + zone.w && tileY < zone.y + zone.h,
  );
}

function hasResourceNodeAt(
  nodes: PlacementValidationContext["resourceNodes"],
  tileX: number,
  tileY: number,
): boolean {
  if (!nodes) return false;
  if ("getAtTile" in nodes) return nodes.getAtTile(tileX, tileY) !== null;
  return nodes.some((node: ResourceNodeSnapshot) => node.tileX === tileX && node.tileY === tileY);
}
