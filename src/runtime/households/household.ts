import type { BuildingSnapshot } from "../buildings";
import {
  type DietEntrySnapshot,
  dietGroupsSince,
  foodVarietyBonus,
  missingDietGroups,
  normalizeDietHistory,
  type NutritionGroup,
  recordDietEntry,
} from "../happiness/diet";

export const HOUSEHOLD_INVENTORY_SLOTS = 8;

export interface HouseholdAddress {
  readonly buildingId: number;
}

export interface HouseholdInventoryStack {
  readonly resourceId: string;
  readonly count: number;
}

export interface HouseholdGriefSnapshot {
  readonly citizenId: number;
  readonly startedAt: number;
  readonly remaining: number;
}

export interface HouseholdSnapshot {
  readonly id: number;
  readonly address: HouseholdAddress;
  readonly memberIds: readonly number[];
  readonly inventory: readonly HouseholdInventoryStack[];
  readonly happiness: number;
  readonly grief: readonly HouseholdGriefSnapshot[];
  readonly diet: readonly DietEntrySnapshot[];
  readonly aleHappinessUntil: number | null;
}

interface MutableHousehold {
  id: number;
  address: HouseholdAddress;
  memberIds: number[];
  inventory: HouseholdInventoryStack[];
  happiness: number;
  grief: HouseholdGriefSnapshot[];
  diet: DietEntrySnapshot[];
  aleHappinessUntil: number | null;
}

export const HOUSEHOLD_BASE_HAPPINESS = 10;
export const GRIEF_LOSS_POINTS = 4;

export class HouseholdRegistry {
  private nextHouseholdId = 1;
  private readonly householdsById = new Map<number, MutableHousehold>();
  private readonly householdIdByBuildingId = new Map<number, number>();

  ensureForBuilding(buildingId: number, preferredHouseholdId?: number | null): HouseholdSnapshot {
    const existingId = this.householdIdByBuildingId.get(buildingId);
    if (existingId !== undefined) return snapshotHousehold(this.householdsById.get(existingId)!);

    const householdId = preferredHouseholdId ?? this.nextHouseholdId;
    if (!Number.isInteger(householdId) || householdId <= 0 || householdId > 0xffffffff) {
      throw new RangeError("household id must be a positive u32 (got " + householdId + ")");
    }

    const household: MutableHousehold = {
      id: householdId >>> 0,
      address: { buildingId: buildingId >>> 0 },
      memberIds: [],
      inventory: [],
      happiness: HOUSEHOLD_BASE_HAPPINESS,
      grief: [],
      diet: [],
      aleHappinessUntil: null,
    };
    this.householdsById.set(household.id, household);
    this.householdIdByBuildingId.set(buildingId, household.id);
    if (household.id >= this.nextHouseholdId) this.nextHouseholdId = (household.id + 1) >>> 0;
    return snapshotHousehold(household);
  }

  get(householdId: number): HouseholdSnapshot | null {
    const household = this.householdsById.get(householdId);
    return household ? snapshotHousehold(household) : null;
  }

  getByBuildingId(buildingId: number): HouseholdSnapshot | null {
    const householdId = this.householdIdByBuildingId.get(buildingId);
    return householdId === undefined ? null : (this.get(householdId) ?? null);
  }

  all(): HouseholdSnapshot[] {
    return Array.from(this.householdsById.values())
      .sort((left, right) => left.id - right.id)
      .map(snapshotHousehold);
  }

  addMember(householdId: number, citizenId: number): boolean {
    const household = this.householdsById.get(householdId);
    if (!household) return false;
    if (!household.memberIds.includes(citizenId)) household.memberIds.push(citizenId >>> 0);
    household.memberIds.sort((left, right) => left - right);
    return true;
  }

  removeMember(householdId: number, citizenId: number): void {
    const household = this.householdsById.get(householdId);
    if (!household) return;
    household.memberIds = household.memberIds.filter((memberId) => memberId !== citizenId);
  }

  removeCitizen(citizenId: number): void {
    for (const household of this.householdsById.values()) {
      household.memberIds = household.memberIds.filter((memberId) => memberId !== citizenId);
    }
  }

  addGrief(householdId: number, citizenId: number, tick: number): void {
    const household = this.householdsById.get(householdId);
    if (!household) return;
    household.grief.push({
      citizenId: citizenId >>> 0,
      startedAt: Math.max(0, Math.trunc(tick)),
      remaining: GRIEF_LOSS_POINTS,
    });
    household.grief.sort((left, right) => left.startedAt - right.startedAt || left.citizenId - right.citizenId);
    recomputeHappiness(household);
  }

  recordFoodConsumption(householdId: number, tick: number, group: NutritionGroup | null): void {
    if (group === null) return;
    const household = this.householdsById.get(householdId);
    if (!household) return;
    household.diet = recordDietEntry(household.diet, tick, group);
  }

  dietGroups(householdId: number, tick: number): readonly NutritionGroup[] {
    const household = this.householdsById.get(householdId);
    return household ? dietGroupsSince(household.diet, tick) : [];
  }

  foodVarietyBonus(householdId: number, tick: number): number {
    return foodVarietyBonus(this.dietGroups(householdId, tick).length);
  }

  missingDietGroups(householdId: number, tick: number): readonly NutritionGroup[] {
    const household = this.householdsById.get(householdId);
    return household ? missingDietGroups(household.diet, tick) : [];
  }

  activateAleBonus(householdId: number, untilTick: number): void {
    const household = this.householdsById.get(householdId);
    if (!household) return;
    household.aleHappinessUntil = Math.max(0, Math.trunc(untilTick));
  }

  recoverGrief(tick: number | null = null): void {
    for (const household of this.householdsById.values()) {
      if (household.grief.length === 0) {
        if (household.happiness < HOUSEHOLD_BASE_HAPPINESS) household.happiness += 1;
        continue;
      }
      household.grief = household.grief
        .map((grief) => ({
          ...grief,
          remaining: tick !== null && grief.startedAt >= tick ? grief.remaining : Math.max(0, grief.remaining - 1),
        }))
        .filter((grief) => grief.remaining > 0);
      recomputeHappiness(household);
    }
  }

  removeByBuildingId(buildingId: number): void {
    const householdId = this.householdIdByBuildingId.get(buildingId);
    if (householdId === undefined) return;
    this.householdIdByBuildingId.delete(buildingId);
    this.householdsById.delete(householdId);
  }

  restore(households: readonly HouseholdSnapshot[]): void {
    this.clear();
    let maxHouseholdId = 0;
    for (const snapshot of [...households].sort((left, right) => left.id - right.id)) {
      const household: MutableHousehold = {
        id: snapshot.id >>> 0,
        address: { buildingId: snapshot.address.buildingId >>> 0 },
        memberIds: normalizeMemberIds(snapshot.memberIds),
        inventory: normalizeInventory(snapshot.inventory),
        happiness: clampHappiness(snapshot.happiness),
        grief: normalizeGrief(snapshot.grief ?? []),
        diet: normalizeDietHistory(snapshot.diet ?? []),
        aleHappinessUntil:
          snapshot.aleHappinessUntil === null || snapshot.aleHappinessUntil === undefined
            ? null
            : Math.max(0, Math.trunc(snapshot.aleHappinessUntil)),
      };
      recomputeHappiness(household);
      this.householdsById.set(household.id, household);
      this.householdIdByBuildingId.set(household.address.buildingId, household.id);
      maxHouseholdId = Math.max(maxHouseholdId, household.id);
    }
    this.nextHouseholdId = maxHouseholdId + 1;
  }

  clear(): void {
    this.nextHouseholdId = 1;
    this.householdsById.clear();
    this.householdIdByBuildingId.clear();
  }
}

export function createHouseholdRegistry(): HouseholdRegistry {
  return new HouseholdRegistry();
}

export function homeCapacity(building: BuildingSnapshot): number {
  return Math.max(0, Math.trunc(building.capacity));
}

function snapshotHousehold(household: MutableHousehold): HouseholdSnapshot {
  return {
    id: household.id,
    address: { ...household.address },
    memberIds: normalizeMemberIds(household.memberIds),
    inventory: normalizeInventory(household.inventory),
    happiness: clampHappiness(household.happiness),
    grief: normalizeGrief(household.grief),
    diet: normalizeDietHistory(household.diet),
    aleHappinessUntil: household.aleHappinessUntil,
  };
}

function normalizeMemberIds(memberIds: readonly number[]): number[] {
  return Array.from(new Set(memberIds.map((memberId) => memberId >>> 0)))
    .filter((memberId) => memberId > 0)
    .sort((left, right) => left - right);
}

function normalizeInventory(inventory: readonly HouseholdInventoryStack[]): HouseholdInventoryStack[] {
  const counts = new Map<string, number>();
  for (const stack of inventory) {
    if (!stack || stack.resourceId.length === 0 || stack.count <= 0) continue;
    counts.set(stack.resourceId, (counts.get(stack.resourceId) ?? 0) + Math.trunc(stack.count));
  }
  return Array.from(counts.entries())
    .map(([resourceId, count]) => ({ resourceId, count }))
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId))
    .slice(0, HOUSEHOLD_INVENTORY_SLOTS);
}

function clampHappiness(value: number): number {
  if (!Number.isFinite(value)) return HOUSEHOLD_BASE_HAPPINESS;
  return Math.min(HOUSEHOLD_BASE_HAPPINESS, Math.max(0, Math.trunc(value)));
}

function normalizeGrief(grief: readonly HouseholdGriefSnapshot[]): HouseholdGriefSnapshot[] {
  return grief
    .map((entry) => ({
      citizenId: entry.citizenId >>> 0,
      startedAt: Math.max(0, Math.trunc(entry.startedAt)),
      remaining: Math.max(0, Math.trunc(entry.remaining)),
    }))
    .filter((entry) => entry.citizenId > 0 && entry.remaining > 0)
    .sort((left, right) => left.startedAt - right.startedAt || left.citizenId - right.citizenId);
}

function recomputeHappiness(household: MutableHousehold): void {
  const griefPenalty = household.grief.reduce((sum, grief) => sum + grief.remaining, 0);
  household.happiness = clampHappiness(HOUSEHOLD_BASE_HAPPINESS - griefPenalty);
}