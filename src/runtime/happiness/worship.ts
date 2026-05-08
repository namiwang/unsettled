import type { BuildingSnapshot } from "../buildings";
import type { Identity } from "../citizens";
import type { Needs } from "../citizens";
import {
  createStaffedServiceBuildings,
  type ServiceCitizenSnapshot,
  type ServiceDefinition,
} from "./services";

export const BUILDING_CHAPEL = "building.chapel";
export const PRIEST_PROFESSION_ID = "profession.priest";
export const MAX_SPIRITUAL_SATISFACTION = 10;
export const CHAPEL_CAPACITY_PER_PRIEST = 12;
export const CHAPEL_SERVICE: ServiceDefinition = {
  buildingDefId: BUILDING_CHAPEL,
  professionId: PRIEST_PROFESSION_ID,
  capacityPerWorker: CHAPEL_CAPACITY_PER_PRIEST,
};

export function clampSpiritualSatisfaction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_SPIRITUAL_SATISFACTION, Math.max(0, Math.trunc(value)));
}

export function hasActiveChapel(
  buildings: readonly BuildingSnapshot[],
  citizens: readonly ServiceCitizenSnapshot[] = [],
): boolean {
  return createStaffedServiceBuildings(buildings, citizens, CHAPEL_SERVICE).length > 0;
}

export function shouldVisitChapel(citizenId: number, absoluteDay: number): boolean {
  return absoluteDay % 7 === citizenId % 7;
}

export function recordWeeklyWorshipVisit(identity: Identity, needs: Needs, absoluteDay: number, activeChapel: boolean): void {
  if (identity.lifeStage === "dead" || !activeChapel) return;
  if (!shouldVisitChapel(identity.citizenId, absoluteDay)) return;
  needs.spiritualSatisfaction = clampSpiritualSatisfaction(needs.spiritualSatisfaction + 1);
}

export function decaySpiritualSatisfaction(needs: Needs): void {
  needs.spiritualSatisfaction = clampSpiritualSatisfaction(needs.spiritualSatisfaction - 1);
}
