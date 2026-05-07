import type { BuildingSnapshot } from "../buildings";

export const HOUSEHOLD_INVENTORY_SLOTS = 8;

export interface HouseholdAddress {
  readonly buildingId: number;
}

export interface HouseholdInventoryStack {
  readonly resourceId: string;
  readonly count: number;
}

export interface HouseholdSnapshot {
  readonly id: number;
  readonly address: HouseholdAddress;
  readonly memberIds: readonly number[];
  readonly inventory: readonly HouseholdInventoryStack[];
  readonly happiness: number;
}

interface MutableHousehold {
  id: number;
  address: HouseholdAddress;
  memberIds: number[];
  inventory: HouseholdInventoryStack[];
  happiness: number;
}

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
      happiness: 10,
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
      };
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
  if (!Number.isFinite(value)) return 10;
  return Math.min(10, Math.max(0, Math.trunc(value)));
}