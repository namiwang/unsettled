import type { BuildingSnapshot } from "../buildings";
import type { Identity } from "../citizens";
import {
  createStaffedServiceBuildings,
  type ServiceCitizenSnapshot,
  type ServiceDefinition,
} from "./services";

export const BUILDING_SCHOOL = "building.school";
export const TEACHER_PROFESSION_ID = "profession.teacher";
export const SCHOOL_CAPACITY_PER_TEACHER = 8;
export const SCHOOL_SERVICE: ServiceDefinition = {
  buildingDefId: BUILDING_SCHOOL,
  professionId: TEACHER_PROFESSION_ID,
  capacityPerWorker: SCHOOL_CAPACITY_PER_TEACHER,
};

export interface EducationStatusSnapshot {
  readonly attendanceDays: number;
  readonly eligibleDays: number;
  readonly attendanceRate: number;
  readonly educated: boolean;
}

export function hasActiveSchool(
  buildings: readonly BuildingSnapshot[],
  citizens: readonly ServiceCitizenSnapshot[] = [],
): boolean {
  return createStaffedServiceBuildings(buildings, citizens, SCHOOL_SERVICE).length > 0;
}

export function recordSchoolDay(identity: Identity, activeSchool: boolean): void {
  if (identity.lifeStage !== "child") return;
  identity.schoolEligibleDays = Math.max(0, Math.trunc(identity.schoolEligibleDays)) + 1;
  if (activeSchool) {
    identity.schoolAttendanceDays = Math.max(0, Math.trunc(identity.schoolAttendanceDays)) + 1;
    identity.professionId = "profession.student";
  } else if (identity.professionId === "profession.student") {
    identity.professionId = null;
  }
}

export function resolveEducationAtAdultTransition(identity: Identity): void {
  const eligible = Math.max(0, Math.trunc(identity.schoolEligibleDays));
  const attended = Math.max(0, Math.trunc(identity.schoolAttendanceDays));
  identity.educated = eligible > 0 && attended * 2 >= eligible;
  if (identity.professionId === "profession.student") identity.professionId = null;
}

export function educationStatus(identity: Pick<Identity, "schoolAttendanceDays" | "schoolEligibleDays" | "educated">): EducationStatusSnapshot {
  const eligibleDays = Math.max(0, Math.trunc(identity.schoolEligibleDays));
  const attendanceDays = Math.max(0, Math.trunc(identity.schoolAttendanceDays));
  return {
    attendanceDays,
    eligibleDays,
    attendanceRate: eligibleDays <= 0 ? 0 : attendanceDays / eligibleDays,
    educated: identity.educated,
  };
}
