import type { BuildingSnapshot } from "../buildings";
import type { LifeStage } from "../citizens";

export interface ServiceCitizenSnapshot {
  readonly citizenId: number;
  readonly lifeStage: LifeStage;
  readonly professionId: string | null;
  readonly tileX: number;
  readonly tileY: number;
}

export interface ServiceDefinition {
  readonly buildingDefId: string;
  readonly professionId: string;
  readonly capacityPerWorker: number;
}

export interface StaffedServiceBuilding {
  readonly buildingId: number;
  readonly defId: string;
  readonly tileX: number;
  readonly tileY: number;
  readonly radius: number;
  readonly staffCitizenIds: readonly number[];
  readonly capacity: number;
}

export function createStaffedServiceBuildings(
  buildings: readonly BuildingSnapshot[],
  citizens: readonly ServiceCitizenSnapshot[],
  definition: ServiceDefinition,
): readonly StaffedServiceBuilding[] {
  const staff = citizens
    .filter(
      (citizen) =>
        citizen.professionId === definition.professionId &&
        citizen.lifeStage !== "child" &&
        citizen.lifeStage !== "dead",
    )
    .sort((left, right) => left.citizenId - right.citizenId);
  let staffIndex = 0;
  const services: StaffedServiceBuilding[] = [];
  for (const building of [...buildings].sort((left, right) => left.id - right.id)) {
    if (
      building.defId !== definition.buildingDefId ||
      building.state !== "built" ||
      building.assignedWorkers <= 0
    ) {
      continue;
    }
    const staffCount = Math.min(
      Math.max(0, Math.trunc(building.assignedWorkers)),
      staff.length - staffIndex,
    );
    if (staffCount <= 0) continue;
    const staffCitizenIds = staff
      .slice(staffIndex, staffIndex + staffCount)
      .map((citizen) => citizen.citizenId);
    staffIndex += staffCount;
    services.push({
      buildingId: building.id,
      defId: building.defId,
      tileX: building.deliveryTileX,
      tileY: building.deliveryTileY,
      radius: Math.max(0, Math.trunc(building.radius)),
      staffCitizenIds,
      capacity: staffCitizenIds.length * Math.max(1, Math.trunc(definition.capacityPerWorker)),
    });
  }
  return services;
}

export function serviceCandidateIds(
  services: readonly StaffedServiceBuilding[],
  citizens: readonly ServiceCitizenSnapshot[],
  eligible: (citizen: ServiceCitizenSnapshot) => boolean,
): ReadonlySet<number> {
  const selected = new Set<number>();
  const candidates = citizens.filter(eligible).sort((left, right) => left.citizenId - right.citizenId);
  for (const service of services) {
    const local = candidates
      .filter(
        (citizen) =>
          !selected.has(citizen.citizenId) && citizenWithinServiceRadius(citizen, service),
      )
      .slice(0, service.capacity);
    for (const citizen of local) selected.add(citizen.citizenId);
  }
  return selected;
}

export function hasLocalStaffedService(
  services: readonly StaffedServiceBuilding[],
  citizen: ServiceCitizenSnapshot,
): boolean {
  return services.some((service) => citizenWithinServiceRadius(citizen, service));
}

export function citizenWithinServiceRadius(
  citizen: ServiceCitizenSnapshot,
  service: StaffedServiceBuilding,
): boolean {
  const distance = Math.abs(citizen.tileX - service.tileX) + Math.abs(citizen.tileY - service.tileY);
  return service.radius <= 0 || distance <= service.radius;
}