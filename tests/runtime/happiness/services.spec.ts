import { describe, expect, it } from "vitest";

import type { BuildingSnapshot } from "../../../src/runtime/buildings";
import { Identity, Needs } from "../../../src/runtime/citizens";
import {
  CHAPEL_SERVICE,
  createStaffedServiceBuildings,
  educationStatus,
  hasActiveChapel,
  hasActiveSchool,
  recomputeCitizenHappiness,
  recordSchoolDay,
  recordWeeklyWorshipVisit,
  resolveEducationAtAdultTransition,
  SCHOOL_SERVICE,
  serviceCandidateIds,
  type ServiceCitizenSnapshot,
  shouldVisitChapel,
} from "../../../src/runtime/happiness";

describe("education and worship services", () => {
  it("grants educated when child attendance reaches half of eligible days", () => {
    const identity = new Identity(1, "Ada", 1, "child");
    recordSchoolDay(identity, true);
    recordSchoolDay(identity, false);
    identity.lifeStage = "adult";
    resolveEducationAtAdultTransition(identity);

    expect(identity.educated).toBe(true);
    expect(educationStatus(identity).attendanceRate).toBe(0.5);
  });

  it("stagger worship visits by citizen id mod 7", () => {
    const identity = new Identity(9, "Niko", 3, "adult");
    const needs = new Needs();

    expect(shouldVisitChapel(identity.citizenId, 1)).toBe(false);
    recordWeeklyWorshipVisit(identity, needs, 1, true);
    expect(needs.spiritualSatisfaction).toBe(0);

    expect(shouldVisitChapel(identity.citizenId, 2)).toBe(true);
    recordWeeklyWorshipVisit(identity, needs, 2, true);
    expect(needs.spiritualSatisfaction).toBe(1);
  });

  it("requires an actual teacher profession citizen for school service", () => {
    const buildings = [serviceBuilding(1, "building.school", 10, 10, 16, 1)];
    const children = [citizen(1, "child", null, 10, 10)];

    expect(hasActiveSchool(buildings, children)).toBe(false);
    expect(
      serviceCandidateIds(
        createStaffedServiceBuildings(buildings, children, SCHOOL_SERVICE),
        children,
        (candidate) => candidate.lifeStage === "child",
      ).has(1),
    ).toBe(false);

    const staffed = [...children, citizen(2, "adult", "profession.teacher", 10, 10)];
    expect(hasActiveSchool(buildings, staffed)).toBe(true);
    const attendees = serviceCandidateIds(
      createStaffedServiceBuildings(buildings, staffed, SCHOOL_SERVICE),
      staffed,
      (candidate) => candidate.lifeStage === "child",
    );
    expect(attendees.has(1)).toBe(true);
  });

  it("applies school service locally with stable capacity ordering", () => {
    const buildings = [serviceBuilding(1, "building.school", 10, 10, 4, 1)];
    const citizens = [
      citizen(1, "child", null, 10, 10),
      citizen(2, "child", null, 9, 10),
      citizen(3, "child", null, 8, 10),
      citizen(4, "child", null, 20, 20),
      citizen(5, "adult", "profession.teacher", 10, 10),
    ];

    const attendees = serviceCandidateIds(
      createStaffedServiceBuildings(buildings, citizens, {
        ...SCHOOL_SERVICE,
        capacityPerWorker: 2,
      }),
      citizens,
      (candidate) => candidate.lifeStage === "child",
    );

    expect([...attendees]).toEqual([1, 2]);
  });

  it("requires an actual priest and local weekly capacity for worship", () => {
    const buildings = [serviceBuilding(1, "building.chapel", 10, 10, 4, 1)];
    const unstaffed = [citizen(1, "adult", null, 10, 10), citizen(8, "adult", null, 10, 10)];
    expect(hasActiveChapel(buildings, unstaffed)).toBe(false);

    const staffed = [...unstaffed, citizen(9, "adult", "profession.priest", 10, 10)];
    expect(hasActiveChapel(buildings, staffed)).toBe(true);
    const visitors = serviceCandidateIds(
      createStaffedServiceBuildings(buildings, staffed, {
        ...CHAPEL_SERVICE,
        capacityPerWorker: 1,
      }),
      staffed,
      (candidate) => candidate.lifeStage !== "dead" && shouldVisitChapel(candidate.citizenId, 1),
    );

    expect([...visitors]).toEqual([1]);
  });

  it("feeds profession-backed service access into happiness drivers", () => {
    const identity = new Identity(1, "Cora", 1, "child");
    const needs = new Needs(0, 0, 0, 0, 0, 8, [], false, null, 0, null, 0, 5, [], 5);

    const breakdown = recomputeCitizenHappiness({
      identity,
      needs,
      home: null,
      household: null,
      buildings: [],
      serviceAccess: { education: true, worship: true },
      tick: 0,
      season: "Spring",
    });

    expect(breakdown.drivers.map((driver) => driver.kind)).toEqual(
      expect.arrayContaining(["services_education", "services_worship"]),
    );
  });
});

function citizen(
  citizenId: number,
  lifeStage: ServiceCitizenSnapshot["lifeStage"],
  professionId: string | null,
  tileX: number,
  tileY: number,
): ServiceCitizenSnapshot {
  return { citizenId, lifeStage, professionId, tileX, tileY };
}

function serviceBuilding(
  id: number,
  defId: string,
  tileX: number,
  tileY: number,
  radius: number,
  assignedWorkers: number,
): BuildingSnapshot {
  return {
    id,
    defId,
    name: defId,
    x: tileX,
    y: tileY,
    rotation: 0,
    w: 3,
    h: 3,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: assignedWorkers,
    assignedWorkers,
    internalInventory: [],
    internalCapacity: 0,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: tileX,
    deliveryTileY: tileY,
    footprintTiles: [{ x: tileX, y: tileY }],
    buildCost: [],
    reservations: [],
  };
}
