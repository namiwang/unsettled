import type { Entity } from "@esengine/ecs-framework";

import type { SnapshotCitizen } from "../../engine/snapshot";
import type { HappinessDriverSnapshot } from "../happiness";
import type { HealthDriverSnapshot } from "../health";
import { Work } from "../jobs/work";
import { Carry, Home } from "./components";
import { type DeathCause, Identity, type LifeStage } from "./identity";
import { Movement } from "./movement";
import { Needs } from "./needs";
import { Position } from "./position";

export interface CitizenRenderSnapshot extends SnapshotCitizen {
  readonly name: string;
  readonly ageYears: number;
  readonly lifeStage: LifeStage;
  readonly professionId: string | null;
  readonly partnerId: number | null;
  readonly householdId: number | null;
  readonly parentIds: readonly [number, number] | null;
  readonly bornAt: number | null;
  readonly lifespanYears: number | null;
  readonly deceasedAt: number | null;
  readonly deathCause: DeathCause | null;
  readonly corpseUntil: number | null;
  readonly pregnant: boolean;
  readonly gestationStart: number | null;
  readonly lastBirth: number | null;
  readonly followCitizenId: number | null;
  readonly toolDurability: number;
  readonly clothingDurability: number;
  readonly schoolAttendanceDays: number;
  readonly schoolEligibleDays: number;
  readonly educated: boolean;
  readonly hunger: number;
  readonly cold: number;
  readonly hungerAccumulator: number;
  readonly starvationQuarters: number;
  readonly coldQuarters: number;
  readonly health: number;
  readonly healthDrivers: readonly HealthDriverSnapshot[];
  readonly sick: boolean;
  readonly sickStart: number | null;
  readonly sickDurationTicks: number;
  readonly treatedAt: number | null;
  readonly treatmentsReceived: number;
  readonly happiness: number;
  readonly happinessDrivers: readonly HappinessDriverSnapshot[];
  readonly spiritualSatisfaction: number;
  readonly carryResourceId: string | null;
  readonly carryCount: number;
  readonly currentJobId: number | null;
  readonly homeId: number | null;
  readonly atHome: boolean;
}

export function citizenSnapshotFromEntity(entity: Entity): CitizenRenderSnapshot | null {
  const identity = entity.getComponent(Identity);
  const position = entity.getComponent(Position);
  const movement = entity.getComponent(Movement);
  const needs = entity.getComponent(Needs);
  const carry = entity.getComponent(Carry);
  const work = entity.getComponent(Work);
  const home = entity.getComponent(Home);
  if (!identity || !position || !movement || !needs || !carry || !work || !home) return null;
  return {
    id: identity.citizenId,
    name: identity.name,
    ageYears: identity.ageYears,
    lifeStage: identity.lifeStage,
    professionId: identity.professionId,
    partnerId: identity.partnerId,
    householdId: home.householdId ?? identity.householdId,
    parentIds: identity.parentIds ? ([...identity.parentIds] as [number, number]) : null,
    bornAt: identity.bornAt,
    lifespanYears: identity.lifespanYears,
    deceasedAt: identity.deceasedAt,
    deathCause: identity.deathCause,
    corpseUntil: identity.corpseUntil,
    pregnant: identity.pregnant,
    gestationStart: identity.gestationStart,
    lastBirth: identity.lastBirth,
    followCitizenId: identity.followCitizenId,
    toolDurability: identity.toolDurability,
    clothingDurability: identity.clothingDurability,
    schoolAttendanceDays: identity.schoolAttendanceDays,
    schoolEligibleDays: identity.schoolEligibleDays,
    educated: identity.educated,
    tileX: position.tileX,
    tileY: position.tileY,
    prevTileX: movement.prevTileX,
    prevTileY: movement.prevTileY,
    state: movementStateToByte(movement.state),
    facing: movement.facing,
    pathStep: movement.step,
    targetTileX: movement.targetTileX,
    targetTileY: movement.targetTileY,
    stuckCount: movement.stuckCount,
    ticksAtLastTile: movement.ticksAtLastTile,
    path: movement.path,
    hunger: needs.hunger,
    cold: needs.cold,
    hungerAccumulator: needs.hungerAccumulator,
    starvationQuarters: needs.starvationQuarters,
    coldQuarters: needs.coldQuarters,
    health: needs.health,
    healthDrivers: needs.healthDrivers.map((driver) => ({ ...driver })),
    sick: needs.sick,
    sickStart: needs.sickStart,
    sickDurationTicks: needs.sickDurationTicks,
    treatedAt: needs.treatedAt,
    treatmentsReceived: needs.treatmentsReceived,
    happiness: needs.happiness,
    happinessDrivers: needs.happinessDrivers.map((driver) => ({ ...driver })),
    spiritualSatisfaction: needs.spiritualSatisfaction,
    carryResourceId: carry.resourceId,
    carryCount: carry.count,
    currentJobId: work.currentJobId,
    homeId: home.homeId,
    atHome: home.atHome,
  };
}

export function movementStateToByte(state: Movement["state"]): number {
  switch (state) {
    case "idle":
      return 0;
    case "moving":
      return 1;
    case "stuck":
      return 2;
    default:
      return 0;
  }
}

export function movementStateFromByte(state: number): Movement["state"] {
  switch (state) {
    case 1:
      return "moving";
    case 2:
      return "stuck";
    default:
      return "idle";
  }
}
