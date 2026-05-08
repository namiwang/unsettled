import type { BuildingSnapshot } from "../buildings";
import type { Identity } from "../citizens";
import type { Home, Needs } from "../citizens";
import type { HouseholdSnapshot } from "../households";
import { dietGroupsSince, foodVarietyBonus } from "./diet";

export const HAPPINESS_MAX = 10;
export const HAPPINESS_BASELINE = 5;
export const HAPPINESS_SMOOTHING = 0.5;

export const HAPPINESS_DRIVER_KINDS = [
  "food_variety",
  "housing",
  "services_health",
  "services_education",
  "services_worship",
  "grief",
] as const;
export type HappinessDriverKind = (typeof HAPPINESS_DRIVER_KINDS)[number];

export interface HappinessDriverSnapshot {
  readonly kind: HappinessDriverKind;
  readonly label: string;
  readonly value: number;
}

export interface HappinessInputs {
  readonly previous: number;
  readonly foodGroupCount: number;
  readonly housed: boolean;
  readonly overcrowded: boolean;
  readonly hasHealthService: boolean;
  readonly hasEducationService: boolean;
  readonly educated: boolean;
  readonly spiritualSatisfaction: number;
  readonly hasWorshipService: boolean;
  readonly griefPenalty: number;
  readonly noWinterClothing: boolean;
  readonly aleBonusActive: boolean;
}

export interface HappinessBreakdown {
  readonly happiness: number;
  readonly target: number;
  readonly drivers: readonly HappinessDriverSnapshot[];
}

export function computeHappinessBreakdown(input: HappinessInputs): HappinessBreakdown {
  const drivers: HappinessDriverSnapshot[] = [];
  addDriver(drivers, {
    kind: "food_variety",
    label: input.foodGroupCount + " food groups",
    value: foodVarietyBonus(input.foodGroupCount),
  });
  if (input.aleBonusActive) {
    drivers.push({ kind: "food_variety", label: "ale", value: 1 });
  }
  addDriver(drivers, housingDriver(input.housed, input.overcrowded));
  if (input.noWinterClothing) {
    drivers.push({ kind: "housing", label: "no winter clothing", value: -1 });
  }
  if (input.hasHealthService) {
    drivers.push({ kind: "services_health", label: "healer access", value: 1 });
  }
  if (input.hasEducationService || input.educated) {
    drivers.push({
      kind: "services_education",
      label: input.educated ? "educated" : "school access",
      value: 1,
    });
  }
  addDriver(drivers, worshipDriver(input.spiritualSatisfaction, input.hasWorshipService));
  if (input.griefPenalty > 0) {
    drivers.push({
      kind: "grief",
      label: "recent loss",
      value: -Math.min(4, Math.max(0, Math.trunc(input.griefPenalty))),
    });
  }

  const target = clampHappiness(drivers.reduce((sum, driver) => sum + driver.value, HAPPINESS_BASELINE));
  const previous = clampHappiness(input.previous);
  const happiness = clampHappiness(previous * (1 - HAPPINESS_SMOOTHING) + target * HAPPINESS_SMOOTHING);
  return { happiness, target, drivers };
}

export function recomputeCitizenHappiness(options: {
  readonly identity: Identity;
  readonly needs: Needs;
  readonly home: Home | null;
  readonly household: HouseholdSnapshot | null;
  readonly buildings: readonly BuildingSnapshot[];
  readonly serviceAccess: {
    readonly education: boolean;
    readonly worship: boolean;
    readonly health?: boolean;
  };
  readonly tick: number;
  readonly season: string;
}): HappinessBreakdown {
  const homeBuilding = options.home?.homeId === null || options.home?.homeId === undefined
    ? null
    : options.buildings.find((building) => building.id === options.home?.homeId) ?? null;
  const serviceOrigin = homeBuilding ?? nearestCitizenBuilding(options.buildings, options.identity.householdId);
  const household = options.household;
  const dietGroups = household ? dietGroupsSince(household.diet ?? [], options.tick) : [];
  const griefPenalty = household?.grief.reduce((sum, grief) => sum + grief.remaining, 0) ?? 0;
  const hasHealthService =
    options.serviceAccess.health ?? hasTaggedStaffedService(options.buildings, "health", serviceOrigin);
  const breakdown = computeHappinessBreakdown({
    previous: options.needs.happiness,
    foodGroupCount: dietGroups.length,
    housed: options.home?.homeId !== null && options.home?.homeId !== undefined,
    overcrowded: homeBuilding?.overcrowded ?? false,
    hasHealthService,
    hasEducationService: options.serviceAccess.education,
    educated: options.identity.educated,
    spiritualSatisfaction: options.needs.spiritualSatisfaction,
    hasWorshipService: options.serviceAccess.worship,
    griefPenalty,
    noWinterClothing: options.season === "Winter" && options.identity.clothingDurability <= 0,
    aleBonusActive: household?.aleHappinessUntil !== null && household?.aleHappinessUntil !== undefined && options.tick < household.aleHappinessUntil,
  });
  options.needs.happiness = breakdown.happiness;
  options.needs.happinessDrivers = breakdown.drivers.map((driver) => ({ ...driver }));
  return breakdown;
}

export function clampHappiness(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(HAPPINESS_MAX, Math.max(0, Math.round(value)));
}

export function normalizeHappinessDrivers(
  drivers: readonly HappinessDriverSnapshot[] | null | undefined,
): readonly HappinessDriverSnapshot[] {
  return (drivers ?? [])
    .filter((driver) => HAPPINESS_DRIVER_KINDS.includes(driver.kind))
    .map((driver) => ({
      kind: driver.kind,
      label: driver.label,
      value: Math.max(-HAPPINESS_MAX, Math.min(HAPPINESS_MAX, Math.trunc(driver.value))),
    }));
}

export function happinessYieldModifier(happiness: number): number {
  return 0.8 + clampHappiness(happiness) * 0.03;
}

function housingDriver(housed: boolean, overcrowded: boolean): HappinessDriverSnapshot {
  if (!housed) return { kind: "housing", label: "homeless", value: -2 };
  if (overcrowded) return { kind: "housing", label: "overcrowded", value: -1 };
  return { kind: "housing", label: "housed", value: 1 };
}

function worshipDriver(satisfaction: number, hasService: boolean): HappinessDriverSnapshot {
  const normalized = Math.max(0, Math.trunc(satisfaction));
  if (normalized >= 4) return { kind: "services_worship", label: "spiritually satisfied", value: 1 };
  if (!hasService && normalized <= 0) return { kind: "services_worship", label: "no worship", value: -1 };
  return { kind: "services_worship", label: "worship steady", value: 0 };
}

function addDriver(drivers: HappinessDriverSnapshot[], driver: HappinessDriverSnapshot): void {
  if (driver.value !== 0) drivers.push(driver);
}

function hasTaggedStaffedService(
  buildings: readonly BuildingSnapshot[],
  tag: string,
  origin: BuildingSnapshot | null,
): boolean {
  return buildings.some(
    (building) =>
      building.state === "built" &&
      building.assignedWorkers > 0 &&
      serviceMatches(building, origin) &&
      (building.defId === "building.healer_house" ||
        building.defId === "building.herbalist_hut" ||
        building.status?.includes(tag) ||
        building.stockBreakdown.some((line) => line.category.toLowerCase() === tag)),
  );
}

function serviceMatches(building: BuildingSnapshot, origin: BuildingSnapshot | null): boolean {
  if (!origin) return true;
  const distance = Math.abs(building.deliveryTileX - origin.deliveryTileX) + Math.abs(building.deliveryTileY - origin.deliveryTileY);
  return building.radius <= 0 || distance <= building.radius;
}

function nearestCitizenBuilding(
  buildings: readonly BuildingSnapshot[],
  householdId: number | null,
): BuildingSnapshot | null {
  if (householdId === null) return null;
  return buildings.find((building) => building.householdId === householdId) ?? null;
}
