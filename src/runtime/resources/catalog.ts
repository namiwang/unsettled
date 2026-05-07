import type { ContentBundle, RawMaterialFlag, ResourceDef } from "../../engine/content/schema";

export const RESOURCE_LOG = "resource.log";
export const RESOURCE_BERRY = "resource.berry";

const FALLBACK_RESOURCES: readonly ResourceDef[] = [
  {
    id: RESOURCE_LOG,
    schemaVersion: 1,
    contentVersion: "0.5.8",
    name: "Log",
    flags: ["Wood", "Construction"],
    subFlags: [],
    stackSize: 50,
    weight: 5,
  },
  {
    id: RESOURCE_BERRY,
    schemaVersion: 1,
    contentVersion: "0.5.8",
    name: "Berry",
    flags: ["Edible", "Fruit"],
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
