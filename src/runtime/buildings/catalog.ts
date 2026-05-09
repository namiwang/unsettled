import type { BuildingDef, ContentBundle } from "../../engine/content/schema";

export const BUILDING_TIMBER_COTTAGE = "building.timber_cottage";
export const BUILDING_DIRT_ROAD = "building.dirt_road";
export const BUILDING_WOODCUTTER = "building.woodcutter";
export const BUILDING_FORAGER = "building.forager";
export const BUILDING_FISHER = "building.fisher";
export const BUILDING_HUNTER = "building.hunter";
export const BUILDING_FORESTER = "building.forester";
export const BUILDING_CROP_FIELD = "building.crop_field";
export const BUILDING_GRANARY = "building.granary";
export const BUILDING_SAWMILL = "building.sawmill";
export const BUILDING_BLACKSMITH = "building.blacksmith";
export const BUILDING_TOOLMAKER = "building.toolmaker";
export const BUILDING_MARKET = "building.market";
export const BUILDING_TAILOR = "building.tailor";
export const BUILDING_SCHOOL = "building.school";
export const BUILDING_CHAPEL = "building.chapel";
export const BUILDING_BREWER = "building.brewer";
export const BUILDING_HERBALIST_HUT = "building.herbalist_hut";
export const BUILDING_HEALER_HOUSE = "building.healer_house";

export type BuildingRotation = 0 | 90 | 180 | 270;

export interface FootprintTile {
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface OrientedFootprint {
  readonly w: number;
  readonly h: number;
  readonly tiles: readonly FootprintTile[];
}

export interface BuildingCostLine {
  readonly resourceId: string;
  readonly count: number;
}

export interface BuildingRecipeLine {
  readonly resourceId: string;
  readonly count: number;
}

export interface BuildingRecipeDefinition {
  readonly recipeId: string;
  readonly inputs: readonly BuildingRecipeLine[];
  readonly outputs: readonly BuildingRecipeLine[];
  readonly workTicks: number;
  readonly professionId: string | null;
}

export class BuildingCatalog {
  private readonly definitionsById = new Map<string, BuildingDef>();

  constructor(definitions: readonly BuildingDef[] = []) {
    for (const definition of definitions) this.definitionsById.set(definition.id, definition);
  }

  get(defId: string): BuildingDef | null {
    return this.definitionsById.get(defId) ?? null;
  }

  all(): readonly BuildingDef[] {
    return Array.from(this.definitionsById.values()).sort((left, right) =>
      left.id.localeCompare(right.id),
    );
  }

  footprint(definition: BuildingDef, rotation = 0): OrientedFootprint {
    const baseWidth = definition.footprint?.w ?? 1;
    const baseHeight = definition.footprint?.h ?? 1;
    const baseTiles = normalizeFootprintTiles(definition);
    const normalizedRotation = normalizeRotation(rotation);
    const rotatedTiles = baseTiles.map((tile) =>
      rotateTile(tile.offsetX, tile.offsetY, baseWidth, baseHeight, normalizedRotation),
    );
    return {
      w: normalizedRotation === 90 || normalizedRotation === 270 ? baseHeight : baseWidth,
      h: normalizedRotation === 90 || normalizedRotation === 270 ? baseWidth : baseHeight,
      tiles: rotatedTiles.sort(compareFootprintTiles),
    };
  }

  buildCost(definition: BuildingDef): readonly BuildingCostLine[] {
    return (definition.build?.buildRequirement ?? [])
      .map((line) => ({ resourceId: line.resource, count: line.count }))
      .sort((left, right) => left.resourceId.localeCompare(right.resourceId));
  }

  laborTime(definition: BuildingDef): number {
    return definition.build?.workRequired ?? 0;
  }

  capacity(definition: BuildingDef): number {
    return definition.capacity ?? 0;
  }

  workerCapacity(definition: BuildingDef): number {
    return definition.work?.max ?? definition.work?.default ?? 0;
  }

  storageCapacity(definition: BuildingDef): number {
    return definition.storage?.volumeLimit ?? 0;
  }

  storageFlags(definition: BuildingDef): readonly string[] {
    return definition.storage?.flags ?? [];
  }

  recipe(definition: BuildingDef): BuildingRecipeDefinition | null {
    const produce = definition.produce;
    if (!produce) return null;
    return {
      recipeId: produce.recipe,
      inputs: produce.inputs
        .map((line) => ({ resourceId: line.resource, count: line.count }))
        .sort(compareRecipeLines),
      outputs: produce.outputs
        .map((line) => ({ resourceId: line.resource, count: line.count }))
        .sort(compareRecipeLines),
      workTicks: produce.workTicks,
      professionId: produce.profession ?? null,
    };
  }

  serviceRadius(definition: BuildingDef): number {
    return definition.serviceRadius ?? 0;
  }

  hasTag(definition: BuildingDef, tag: string): boolean {
    return definition.tags.includes(tag);
  }

  isRoad(definition: BuildingDef): boolean {
    return definition.tags.includes("road") || definition.id === BUILDING_DIRT_ROAD;
  }
}

export function createBuildingCatalog(contentBundle?: ContentBundle): BuildingCatalog {
  return new BuildingCatalog(contentBundle?.buildings ?? []);
}

export function normalizeRotation(rotation: number): 0 | 90 | 180 | 270 {
  const normalized = ((Math.trunc(rotation) % 360) + 360) % 360;
  if (normalized < 45 || normalized >= 315) return 0;
  if (normalized < 135) return 90;
  if (normalized < 225) return 180;
  return 270;
}

function normalizeFootprintTiles(definition: BuildingDef): readonly FootprintTile[] {
  const explicitTiles = definition.footprint?.tiles ?? [];
  if (explicitTiles.length > 0) {
    return explicitTiles
      .filter((tile) => tile.length >= 2)
      .map((tile) => ({ offsetX: Math.trunc(tile[0] ?? 0), offsetY: Math.trunc(tile[1] ?? 0) }))
      .sort(compareFootprintTiles);
  }

  const bitmap = definition.footprint?.placeBitmap;
  if (bitmap) {
    const rows = bitmap.split("\n");
    const tiles: FootprintTile[] = [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
      const row = rows[rowIndex] ?? "";
      for (let columnIndex = 0; columnIndex < row.length; columnIndex++) {
        const marker = row[columnIndex];
        if (marker && marker !== "." && marker !== "0") {
          tiles.push({ offsetX: columnIndex, offsetY: rowIndex });
        }
      }
    }
    if (tiles.length > 0) return tiles.sort(compareFootprintTiles);
  }

  const width = definition.footprint?.w ?? 1;
  const height = definition.footprint?.h ?? 1;
  const tiles: FootprintTile[] = [];
  for (let offsetY = 0; offsetY < height; offsetY++) {
    for (let offsetX = 0; offsetX < width; offsetX++) tiles.push({ offsetX, offsetY });
  }
  return tiles;
}

function rotateTile(
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  rotation: 0 | 90 | 180 | 270,
): FootprintTile {
  switch (rotation) {
    case 90:
      return { offsetX: height - 1 - offsetY, offsetY: offsetX };
    case 180:
      return { offsetX: width - 1 - offsetX, offsetY: height - 1 - offsetY };
    case 270:
      return { offsetX: offsetY, offsetY: width - 1 - offsetX };
    case 0:
      return { offsetX, offsetY };
  }
}

function compareFootprintTiles(left: FootprintTile, right: FootprintTile): number {
  return left.offsetY - right.offsetY || left.offsetX - right.offsetX;
}

function compareRecipeLines(left: BuildingRecipeLine, right: BuildingRecipeLine): number {
  return left.resourceId.localeCompare(right.resourceId);
}
