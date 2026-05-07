import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry, BuildingSnapshot } from "../buildings";
import { TICKS_PER_MONTH } from "../calendar";
import { Home } from "../citizens/components";
import { Identity } from "../citizens/identity";
import type { NotificationCenter } from "../citizens/notifications";
import type { HouseholdRegistry } from "./household";

export interface MarriageSystemOptions {
  readonly buildings: BuildingRegistry;
  readonly households: HouseholdRegistry;
  readonly notifications: NotificationCenter;
  readonly getTick: () => number;
}

interface AdultCandidate {
  readonly entity: Entity;
  readonly identity: Identity;
  readonly home: Home;
}

interface PairCandidate {
  readonly left: AdultCandidate;
  readonly right: AdultCandidate;
}

interface PairHomeChoice {
  readonly building: BuildingSnapshot;
  readonly householdId: number;
}

export class MarriageSystem extends EntitySystem {
  private readonly buildings: BuildingRegistry;
  private readonly households: HouseholdRegistry;
  private readonly notifications: NotificationCenter;
  private readonly getTick: () => number;
  private lastCapacityWarningMonth = -1;

  constructor(options: MarriageSystemOptions) {
    super(Matcher.all(Identity, Home));
    this.buildings = options.buildings;
    this.households = options.households;
    this.notifications = options.notifications;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    if (nextTick === 0 || nextTick % TICKS_PER_MONTH !== 0) return;

    const candidates = sortAdults(entities.map(toAdultCandidate).filter(isAdultCandidate));
    const pairs = eligiblePairs(candidates);
    for (const pair of pairs) {
      const choice = this.chooseHome(pair.left, pair.right);
      if (!choice) continue;
      this.marry(pair.left, pair.right, choice, nextTick);
      return;
    }

    if (pairs.length > 0) this.emitCapacityWarning(nextTick);
  }

  private chooseHome(left: AdultCandidate, right: AdultCandidate): PairHomeChoice | null {
    if (left.home.householdId !== null && left.home.householdId === right.home.householdId) {
      const building = left.home.homeId === null ? null : this.buildings.get(left.home.homeId);
      const household = this.households.get(left.home.householdId);
      if (building && building.householdId === left.home.householdId) {
        return household && household.memberIds.length <= building.capacity
          ? { building, householdId: left.home.householdId }
          : null;
      }
    }

    const preferred = [left, right]
      .map((candidate) => this.homeChoiceForCandidate(candidate, otherCitizenId(candidate, left, right)))
      .filter((choice): choice is PairHomeChoice => choice !== null)
      .sort(compareHomeChoices)[0];
    if (preferred) return preferred;

    return this.buildings
      .all()
      .filter((building) => building.state === "built" && building.capacity >= 2)
      .map((building) => this.ensureChoiceForBuilding(building))
      .filter((choice): choice is PairHomeChoice => choice !== null)
      .filter((choice) => availableCapacity(choice.building, this.households) >= 2)
      .sort(compareHomeChoices)[0] ?? null;
  }

  private homeChoiceForCandidate(candidate: AdultCandidate, incomingCitizenId: number): PairHomeChoice | null {
    if (candidate.home.homeId === null || candidate.home.householdId === null) return null;
    const building = this.buildings.get(candidate.home.homeId);
    if (!building || building.householdId !== candidate.home.householdId) return null;
    const household = this.households.get(candidate.home.householdId);
    const incomingAlreadyMember = household?.memberIds.includes(incomingCitizenId) ?? false;
    return availableCapacity(building, this.households) + (incomingAlreadyMember ? 1 : 0) >= 1
      ? { building, householdId: candidate.home.householdId }
      : null;
  }

  private ensureChoiceForBuilding(building: BuildingSnapshot): PairHomeChoice | null {
    if (building.capacity <= 0) return null;
    const household = this.households.ensureForBuilding(building.id, building.householdId);
    if (building.householdId !== household.id) this.buildings.setHouseholdId(building.id, household.id);
    const updated = this.buildings.get(building.id);
    return updated ? { building: updated, householdId: household.id } : null;
  }

  private marry(left: AdultCandidate, right: AdultCandidate, choice: PairHomeChoice, tick: number): void {
    left.identity.partnerId = right.identity.citizenId;
    right.identity.partnerId = left.identity.citizenId;
    this.moveIntoHousehold(left, choice);
    this.moveIntoHousehold(right, choice);
    this.notifications.emit({
      kind: "wedding",
      eventKind: "wedding",
      severity: "info",
      citizenId: left.identity.citizenId,
      buildingId: choice.building.id,
      tileX: choice.building.deliveryTileX,
      tileY: choice.building.deliveryTileY,
      tick,
      message: left.identity.name + " and " + right.identity.name + " were married",
    });
  }

  private moveIntoHousehold(candidate: AdultCandidate, choice: PairHomeChoice): void {
    if (candidate.home.homeId !== choice.building.id) {
      if (candidate.home.homeId !== null) this.buildings.unassignOccupant(candidate.home.homeId, candidate.identity.citizenId);
      if (candidate.home.householdId !== null) this.households.removeMember(candidate.home.householdId, candidate.identity.citizenId);
      this.buildings.assignOccupant(choice.building.id, candidate.identity.citizenId);
    }
    this.households.addMember(choice.householdId, candidate.identity.citizenId);
    candidate.home.homeId = choice.building.id;
    candidate.home.householdId = choice.householdId;
    candidate.identity.householdId = choice.householdId;
  }

  private emitCapacityWarning(tick: number): void {
    const month = Math.trunc(tick / TICKS_PER_MONTH);
    if (this.lastCapacityWarningMonth === month) return;
    this.lastCapacityWarningMonth = month;
    this.notifications.emit({
      kind: "housing-full",
      eventKind: "warning",
      warningKind: "housing-full",
      severity: "orange",
      tick,
      message: "no household capacity for marriage",
    });
  }
}

function toAdultCandidate(entity: Entity): AdultCandidate | null {
  const identity = entity.getComponent(Identity);
  const home = entity.getComponent(Home);
  if (!identity || !home) return null;
  if (identity.lifeStage !== "adult" || identity.partnerId !== null) return null;
  if (identity.ageYears < 2) return null;
  return { entity, identity, home };
}

function isAdultCandidate(candidate: AdultCandidate | null): candidate is AdultCandidate {
  return candidate !== null;
}

function sortAdults(candidates: readonly AdultCandidate[]): AdultCandidate[] {
  return [...candidates].sort((left, right) => left.identity.citizenId - right.identity.citizenId);
}

function eligiblePairs(candidates: readonly AdultCandidate[]): PairCandidate[] {
  const pairs: PairCandidate[] = [];
  for (let leftIndex = 0; leftIndex < candidates.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < candidates.length; rightIndex += 1) {
      const left = candidates[leftIndex];
      const right = candidates[rightIndex];
      if (!left || !right) continue;
      if (areSiblings(left.identity, right.identity)) continue;
      pairs.push({ left, right });
    }
  }
  return pairs.sort(
    (left, right) =>
      left.left.identity.citizenId + left.right.identity.citizenId -
        (right.left.identity.citizenId + right.right.identity.citizenId) ||
      left.left.identity.citizenId - right.left.identity.citizenId ||
      left.right.identity.citizenId - right.right.identity.citizenId,
  );
}

function areSiblings(left: Identity, right: Identity): boolean {
  if (!left.parentIds || !right.parentIds) return false;
  return left.parentIds.some((parentId) => right.parentIds?.includes(parentId));
}

function otherCitizenId(candidate: AdultCandidate, left: AdultCandidate, right: AdultCandidate): number {
  return candidate.identity.citizenId === left.identity.citizenId
    ? right.identity.citizenId
    : left.identity.citizenId;
}

function availableCapacity(building: BuildingSnapshot, households: HouseholdRegistry): number {
  const household = building.householdId === null ? null : households.get(building.householdId);
  const members = household?.memberIds.length ?? building.occupants;
  return Math.max(0, building.capacity - members);
}

function compareHomeChoices(left: PairHomeChoice, right: PairHomeChoice): number {
  return right.building.capacity - left.building.capacity || left.building.id - right.building.id;
}