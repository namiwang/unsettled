import type { Entity } from "@esengine/ecs-framework";

export class CitizenRegistry {
  private nextCitizenId = 1;
  private readonly entityByCitizenId = new Map<number, Entity>();
  private readonly citizenIdByEntityId = new Map<number, number>();

  allocate(entity: Entity, preferredCitizenId?: number): number {
    const existing = this.citizenIdByEntityId.get(entity.id);
    if (existing !== undefined) return existing;

    const citizenId = preferredCitizenId ?? this.nextCitizenId;
    if (!Number.isInteger(citizenId) || citizenId <= 0 || citizenId > 0xffffffff) {
      throw new RangeError("citizen id must be a positive u32 (got " + citizenId + ")");
    }

    this.entityByCitizenId.set(citizenId, entity);
    this.citizenIdByEntityId.set(entity.id, citizenId);
    if (citizenId >= this.nextCitizenId) this.nextCitizenId = (citizenId + 1) >>> 0;
    return citizenId >>> 0;
  }

  release(entity: Entity): number | null {
    const citizenId = this.citizenIdByEntityId.get(entity.id);
    if (citizenId === undefined) return null;
    this.citizenIdByEntityId.delete(entity.id);
    this.entityByCitizenId.delete(citizenId);
    return citizenId;
  }

  getEntity(citizenId: number): Entity | null {
    return this.entityByCitizenId.get(citizenId) ?? null;
  }

  hasCitizen(citizenId: number): boolean {
    return this.entityByCitizenId.has(citizenId);
  }

  ids(): number[] {
    return Array.from(this.entityByCitizenId.keys()).sort((leftId, rightId) => leftId - rightId);
  }

  clear(): void {
    this.entityByCitizenId.clear();
    this.citizenIdByEntityId.clear();
    this.nextCitizenId = 1;
  }
}

export function createCitizenRegistry(): CitizenRegistry {
  return new CitizenRegistry();
}
