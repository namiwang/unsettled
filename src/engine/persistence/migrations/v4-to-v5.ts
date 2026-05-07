import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

interface MutableBuildingRecord extends Record<string, unknown> {
  id: number;
  capacity?: number;
  occupantIds?: readonly number[];
  householdId?: number | null;
  overcrowded?: boolean;
}

interface HouseholdRecord {
  readonly id: number;
  readonly address: { readonly buildingId: number };
  readonly memberIds: readonly number[];
  readonly inventory: readonly { readonly resourceId: string; readonly count: number }[];
  readonly happiness: number;
  readonly grief: readonly { readonly citizenId: number; readonly startedAt: number; readonly remaining: number }[];
}

export const migrationV4ToV5: Migration = {
  from: 4,
  to: 5,
  message: "v4 -> v5 household records",
  apply: (body) => applyHouseholdDefaults(body),
};

export function applyHouseholdDefaults(body: SerializedSaveBody): SerializedSaveBody {
  const buildings = body.buildings.map((building) => ({ ...(building as Record<string, unknown>) })) as MutableBuildingRecord[];
  const existingHouseholds = normalizeHouseholds(body.households ?? []);
  const householdByBuildingId = new Map(existingHouseholds.map((household) => [household.address.buildingId, household]));
  const citizenHomeMembers = membersByHome(body);
  const households: HouseholdRecord[] = [...existingHouseholds];
  let nextHouseholdId = households.reduce((maxId, household) => Math.max(maxId, household.id), 0) + 1;

  for (const building of buildings.sort((left, right) => left.id - right.id)) {
    const capacity = readCapacity(building);
    if (capacity <= 0) continue;
    let household = householdByBuildingId.get(building.id);
    if (!household) {
      const preferredId = readHouseholdId(building.householdId);
      const householdId = preferredId ?? nextHouseholdId++;
      household = {
        id: householdId,
        address: { buildingId: building.id },
        memberIds: [],
        inventory: [],
        happiness: 10,
        grief: [],
      };
      households.push(household);
      householdByBuildingId.set(building.id, household);
    }

    const members = normalizeMemberIds([
      ...(household.memberIds ?? []),
      ...(building.occupantIds ?? []),
      ...(citizenHomeMembers.get(building.id) ?? []),
    ]);
    household = { ...household, memberIds: members };
    householdByBuildingId.set(building.id, household);
    const index = households.findIndex((candidate) => candidate.id === household!.id);
    if (index >= 0) households[index] = household;
    building.householdId = household.id;
    building.overcrowded = members.length > capacity;
  }

  const householdIdByBuildingId = new Map(households.map((household) => [household.address.buildingId, household.id]));

  return {
    ...body,
    rngDraws: body.rngDraws ?? 0,
    buildings: buildings.sort((left, right) => left.id - right.id),
    households: households.sort((left, right) => left.id - right.id),
    citizenHomes: body.citizenHomes
      .map((home) => ({
        ...home,
        householdId: home.homeId === null ? null : householdIdByBuildingId.get(home.homeId) ?? null,
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: body.citizenNeeds
      .map((needs) => ({ ...needs, hungerAccumulator: needs.hungerAccumulator ?? 0 }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: body.citizenIdentities
      .map((identity) => ({
        ...identity,
        partnerId: identity.partnerId ?? null,
        householdId: identity.householdId ?? householdIdByCitizen(body, householdIdByBuildingId).get(identity.citizenId) ?? null,
        parentIds: identity.parentIds ?? null,
        bornAt: identity.bornAt ?? null,
        pregnant: identity.pregnant ?? false,
        gestationStart: identity.gestationStart ?? null,
        lastBirth: identity.lastBirth ?? null,
        followCitizenId: identity.followCitizenId ?? null,
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
  };
}

function normalizeHouseholds(value: SerializedSaveBody["households"]): HouseholdRecord[] {
  return value
    .map((household) => ({
      id: household.id >>> 0,
      address: { buildingId: household.address.buildingId >>> 0 },
      memberIds: normalizeMemberIds(household.memberIds),
      inventory: household.inventory
        .filter((stack) => stack.resourceId.length > 0 && stack.count > 0)
        .map((stack) => ({ resourceId: stack.resourceId, count: Math.trunc(stack.count) }))
        .slice(0, 8),
      happiness: clampHappiness(household.happiness),
      grief: household.grief ?? [],
    }))
    .filter((household) => household.id > 0 && household.address.buildingId > 0)
    .sort((left, right) => left.id - right.id);
}

function membersByHome(body: SerializedSaveBody): Map<number, number[]> {
  const members = new Map<number, number[]>();
  for (const home of body.citizenHomes) {
    if (home.homeId === null) continue;
    const current = members.get(home.homeId) ?? [];
    current.push(home.citizenId);
    members.set(home.homeId, current);
  }
  for (const citizen of body.citizens) {
    if (citizen.homeId === null || citizen.homeId === undefined) continue;
    const current = members.get(citizen.homeId) ?? [];
    current.push(citizen.id);
    members.set(citizen.homeId, current);
  }
  return members;
}

function householdIdByCitizen(
  body: SerializedSaveBody,
  householdIdByBuildingId: ReadonlyMap<number, number>,
): Map<number, number> {
  const result = new Map<number, number>();
  for (const home of body.citizenHomes) {
    if (home.homeId === null) continue;
    const householdId = householdIdByBuildingId.get(home.homeId);
    if (householdId !== undefined) result.set(home.citizenId, householdId);
  }
  return result;
}

function normalizeMemberIds(memberIds: readonly number[]): number[] {
  return Array.from(new Set(memberIds.map((memberId) => memberId >>> 0)))
    .filter((memberId) => memberId > 0)
    .sort((left, right) => left - right);
}

function readCapacity(building: MutableBuildingRecord): number {
  return typeof building.capacity === "number" ? Math.max(0, Math.trunc(building.capacity)) : 0;
}

function readHouseholdId(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value >>> 0 : null;
}

function clampHappiness(value: number): number {
  if (!Number.isFinite(value)) return 10;
  return Math.min(10, Math.max(0, Math.trunc(value)));
}