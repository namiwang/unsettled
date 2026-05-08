import { MAX_CLOTHING_DURABILITY, normalizeHappinessDrivers } from "../../../runtime/happiness";
import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

export const migrationV9ToV10: Migration = {
  from: 9,
  to: 10,
  message: "v9 -> v10 happiness services",
  apply: (body) => applyHappinessServiceDefaults(body),
};

export function applyHappinessServiceDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    citizens: body.citizens
      .map((citizen) => ({
        ...citizen,
        happiness: clampHappiness(citizen.happiness ?? 7),
        happinessDrivers: normalizeHappinessDrivers(citizen.happinessDrivers),
        spiritualSatisfaction: clampTen(citizen.spiritualSatisfaction ?? 0),
        clothingDurability: clampClothing(citizen.clothingDurability),
        schoolAttendanceDays: clampDays(citizen.schoolAttendanceDays),
        schoolEligibleDays: clampDays(citizen.schoolEligibleDays),
        educated: citizen.educated ?? false,
      }))
      .sort((left, right) => left.id - right.id),
    citizenNeeds: body.citizenNeeds
      .map((needs) => ({
        ...needs,
        happiness: clampHappiness(needs.happiness ?? 7),
        happinessDrivers: normalizeHappinessDrivers(needs.happinessDrivers),
        spiritualSatisfaction: clampTen(needs.spiritualSatisfaction ?? 0),
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: body.citizenIdentities
      .map((identity) => ({
        ...identity,
        clothingDurability: clampClothing(identity.clothingDurability),
        schoolAttendanceDays: clampDays(identity.schoolAttendanceDays),
        schoolEligibleDays: clampDays(identity.schoolEligibleDays),
        educated: identity.educated ?? false,
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    households: body.households
      .map((household) => ({
        ...household,
        diet: household.diet ?? [],
        aleHappinessUntil: household.aleHappinessUntil ?? null,
      }))
      .sort((left, right) => left.id - right.id),
    graphStats: body.graphStats ?? emptyGraphStats(),
  };
}

function emptyGraphStats(): NonNullable<SerializedSaveBody["graphStats"]> {
  return { samples: [], lastSampleMonth: -1, lastGoodsByResource: null, lastDeathsByCause: null };
}

function clampHappiness(value: number): number {
  if (!Number.isFinite(value)) return 7;
  return Math.min(10, Math.max(0, Math.round(value)));
}

function clampTen(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(10, Math.max(0, Math.trunc(value)));
}

function clampClothing(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return MAX_CLOTHING_DURABILITY;
  return Math.min(MAX_CLOTHING_DURABILITY, Math.max(0, Math.trunc(value)));
}

function clampDays(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}
