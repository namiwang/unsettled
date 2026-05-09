import type { ContentBundle, RawMaterialFlag, ResourceDef } from "../../engine/content/schema";
import type { NutritionGroup } from "../happiness/diet";
import { isNutritionGroup } from "../happiness/diet";

export const RESOURCE_LOG = "resource.log";
export const RESOURCE_BERRY = "resource.berry";
export const RESOURCE_FIREWOOD = "resource.firewood";
export const RESOURCE_PLANK = "resource.plank";
export const RESOURCE_IRON_ORE = "resource.iron_ore";
export const RESOURCE_TOOL = "resource.tool";
export const RESOURCE_FISH = "resource.fish";
export const RESOURCE_VENISON = "resource.venison";
export const RESOURCE_GRAIN = "resource.grain";
export const RESOURCE_HERBS = "resource.herbs";
export const RESOURCE_VEGETABLE = "resource.vegetable";
export const RESOURCE_TEXTILE = "resource.textile";
export const RESOURCE_CLOTHING = "resource.clothing";
export const RESOURCE_ALE = "resource.ale";

const FALLBACK_RESOURCES: readonly ResourceDef[] = [
  {
    id: RESOURCE_LOG,
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Log",
    flags: ["Wood", "Construction"],
    subFlags: [],
    stackSize: 50,
    weight: 5,
  },
  {
    id: RESOURCE_BERRY,
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Berry",
    flags: ["Edible", "Fruit"],
    subFlags: ["Fruit"],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_FIREWOOD,
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Firewood",
    flags: ["Fuel", "WoodFuel"],
    subFlags: ["WoodFuel"],
    stackSize: 25,
    weight: 2,
  },
  {
    id: RESOURCE_PLANK,
    schemaVersion: 1,
    contentVersion: "0.13.0",
    name: "Planks",
    flags: ["Wood", "Construction"],
    subFlags: [],
    stackSize: 50,
    weight: 3,
  },
  {
    id: RESOURCE_IRON_ORE,
    schemaVersion: 1,
    contentVersion: "0.13.0",
    name: "Iron Ore",
    flags: ["Iron", "Construction"],
    subFlags: [],
    stackSize: 50,
    weight: 5,
  },
  {
    id: RESOURCE_TOOL,
    schemaVersion: 1,
    contentVersion: "0.13.1",
    name: "Tool",
    flags: ["Tool"],
    subFlags: [],
    stackSize: 25,
    weight: 2,
  },
  {
    id: RESOURCE_FISH,
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Fish",
    flags: ["Edible", "Protein"],
    subFlags: ["Protein"],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_VENISON,
    schemaVersion: 1,
    contentVersion: "0.25.0",
    name: "Venison",
    flags: ["Edible", "Protein"],
    subFlags: ["Protein"],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_GRAIN,
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Grain",
    flags: ["Edible", "Grain"],
    subFlags: ["Grain"],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_HERBS,
    schemaVersion: 1,
    contentVersion: "0.15.2",
    name: "Herbs",
    flags: ["Health"],
    subFlags: [],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_VEGETABLE,
    schemaVersion: 1,
    contentVersion: "0.16.1",
    name: "Vegetables",
    flags: ["Edible", "Vegetable"],
    subFlags: ["Vegetable"],
    stackSize: 25,
    weight: 1,
  },
  {
    id: RESOURCE_TEXTILE,
    schemaVersion: 1,
    contentVersion: "0.16.2",
    name: "Textile",
    flags: ["Textile"],
    subFlags: [],
    stackSize: 25,
    weight: 2,
  },
  {
    id: RESOURCE_CLOTHING,
    schemaVersion: 1,
    contentVersion: "0.16.2",
    name: "Clothing",
    flags: ["Clothing"],
    subFlags: [],
    stackSize: 25,
    weight: 2,
  },
  {
    id: RESOURCE_ALE,
    schemaVersion: 1,
    contentVersion: "0.16.6",
    name: "Ale",
    flags: ["Alcohol"],
    subFlags: [],
    stackSize: 25,
    weight: 1,
  },
];

export class ResourceCatalog {
  private readonly resourceById = new Map<string, ResourceDef>();

  constructor(resources: readonly ResourceDef[] = []) {
    for (const resource of FALLBACK_RESOURCES) this.resourceById.set(resource.id, resource);
    for (const resource of resources) this.resourceById.set(resource.id, resource);
  }

  get(resourceId: string): ResourceDef | null {
    return this.resourceById.get(resourceId) ?? null;
  }

  flagsFor(resourceId: string): readonly RawMaterialFlag[] {
    return this.get(resourceId)?.flags ?? [];
  }

  hasAnyFlag(resourceId: string, acceptedFlags: readonly RawMaterialFlag[]): boolean {
    const accepted = new Set<RawMaterialFlag>(acceptedFlags);
    return this.flagsFor(resourceId).some((flag) => accepted.has(flag));
  }

  isEdible(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Edible");
  }

  isFuel(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Fuel");
  }

  isTool(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Tool");
  }

  isHealth(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Health");
  }

  isClothing(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Clothing");
  }

  isAlcohol(resourceId: string): boolean {
    return this.flagsFor(resourceId).includes("Alcohol");
  }

  nutritionGroup(resourceId: string): NutritionGroup | null {
    const resource = this.get(resourceId);
    for (const flag of [...(resource?.subFlags ?? []), ...(resource?.flags ?? [])]) {
      if (isNutritionGroup(flag)) return flag;
    }
    return null;
  }

  stackSize(resourceId: string): number {
    return this.get(resourceId)?.stackSize ?? 1;
  }

  all(): readonly ResourceDef[] {
    return Array.from(this.resourceById.values()).sort((leftResource, rightResource) =>
      leftResource.id.localeCompare(rightResource.id),
    );
  }
}

export function createResourceCatalog(contentBundle?: ContentBundle): ResourceCatalog {
  return new ResourceCatalog(contentBundle?.resources ?? []);
}
