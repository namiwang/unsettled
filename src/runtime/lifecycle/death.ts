import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { Rng } from "../../engine/rng";
import type { BuildingRegistry } from "../buildings";
import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../calendar";
import { ensureLifecycleMetadata, recomputeAge } from "../citizens/aging";
import { Carry, Home } from "../citizens/components";
import { type DeathCause, Identity } from "../citizens/identity";
import { FREEZING_THRESHOLD, HUNGER_MAX, Needs } from "../citizens/needs";
import type { NotificationCenter } from "../citizens/notifications";
import { Position } from "../citizens/position";
import type { CitizenRegistry } from "../citizens/registry";
import { resolveEducationAtAdultTransition } from "../happiness";
import type { HouseholdRegistry } from "../households";
import type { LooseItemRegistry } from "../items";
import type { JobQueue, ReservationLedger } from "../jobs";
import { Work } from "../jobs";
import type { PopulationStatsRegistry } from "../stats";

export const QUARTER_TICKS = TICKS_PER_MONTH * 3;
export const TERMINAL_QUARTERS = 4;

export interface LifecycleSystemOptions {
  readonly rng: Rng;
  readonly citizens: CitizenRegistry;
  readonly households: HouseholdRegistry;
  readonly buildings: BuildingRegistry;
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly looseItems: LooseItemRegistry;
  readonly notifications: NotificationCenter;
  readonly populationStats: PopulationStatsRegistry;
  readonly getTick: () => number;
}

export class LifecycleSystem extends EntitySystem {
  private readonly rng: Rng;
  private readonly citizens: CitizenRegistry;
  private readonly households: HouseholdRegistry;
  private readonly buildings: BuildingRegistry;
  private readonly jobs: JobQueue;
  private readonly reservations: ReservationLedger;
  private readonly looseItems: LooseItemRegistry;
  private readonly notifications: NotificationCenter;
  private readonly populationStats: PopulationStatsRegistry;
  private readonly getTick: () => number;

  constructor(options: LifecycleSystemOptions) {
    super(Matcher.all(Identity, Needs, Position, Carry, Work, Home));
    this.rng = options.rng;
    this.citizens = options.citizens;
    this.households = options.households;
    this.buildings = options.buildings;
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.looseItems = options.looseItems;
    this.notifications = options.notifications;
    this.populationStats = options.populationStats;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    const sorted = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });

    const byCitizenId = new Map<number, Entity>();
    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      if (identity) byCitizenId.set(identity.citizenId, entity);
    }

    for (const entity of sorted) this.processCitizen(entity, byCitizenId, nextTick);
  }

  private processCitizen(entity: Entity, byCitizenId: ReadonlyMap<number, Entity>, tick: number): void {
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    if (!identity || !needs) return;

    if (identity.lifeStage === "dead") {
      if (identity.corpseUntil !== null && tick >= identity.corpseUntil) this.removeCorpse(entity);
      return;
    }

    ensureLifecycleMetadata(identity, tick, this.rng);
    const previousStage = identity.lifeStage;
    recomputeAge(identity, tick);
    if (previousStage === "child" && identity.lifeStage === "adult") {
      resolveEducationAtAdultTransition(identity);
    }

    const oldAgeDeath = this.oldAgeCause(identity, tick);
    if (oldAgeDeath) {
      this.markDead(entity, byCitizenId, oldAgeDeath, tick);
      return;
    }

    const needCause = tick !== 0 && tick % QUARTER_TICKS === 0 ? updateQuarterlyDeathRisk(needs) : null;
    if (needCause) this.markDead(entity, byCitizenId, needCause, tick);
  }

  private oldAgeCause(identity: Identity, tick: number): DeathCause | null {
    if (identity.bornAt === null || identity.lifespanYears === null) return null;
    return tick - identity.bornAt >= identity.lifespanYears * TICKS_PER_YEAR ? "oldAge" : null;
  }

  private markDead(
    entity: Entity,
    byCitizenId: ReadonlyMap<number, Entity>,
    cause: DeathCause,
    tick: number,
  ): void {
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    const position = entity.getComponent(Position);
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    const home = entity.getComponent(Home);
    if (!identity || !needs) return;

    identity.lifeStage = "dead";
    identity.deathCause = cause;
    identity.deceasedAt = tick;
    identity.corpseUntil = Math.min(0xffffffff, tick + TICKS_PER_MONTH);
    identity.pregnant = false;
    identity.gestationStart = null;
    identity.followCitizenId = null;

    if (work?.currentJobId !== null && work?.currentJobId !== undefined) {
      const job = this.jobs.get(work.currentJobId);
      if (job?.kind === "buildHaul") this.buildings.cancelReservation(job.buildingId, job.reservationId);
      this.jobs.fail(work.currentJobId);
      this.reservations.releaseOwner(work.currentJobId);
      work.clear();
    }

    if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
      this.looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
      carry.clear();
    }

    const householdId = home?.householdId ?? identity.householdId;
    if (home?.homeId !== null && home?.homeId !== undefined) {
      this.buildings.unassignOccupant(home.homeId, identity.citizenId);
    }
    if (householdId !== null && householdId !== undefined) {
      this.households.removeMember(householdId, identity.citizenId);
      this.households.addGrief(householdId, identity.citizenId, tick);
      identity.householdId = householdId;
    }
    if (home) {
      home.atHome = false;
      home.householdId = householdId ?? null;
    }

    if (identity.partnerId !== null) {
      const partner = byCitizenId.get(identity.partnerId)?.getComponent(Identity);
      if (partner?.partnerId === identity.citizenId) partner.partnerId = null;
      identity.partnerId = null;
    }

    this.populationStats.recordDeath(cause);
    this.notifications.emit({
      kind: "citizen-died",
      eventKind: "citizen-died",
      severity: "red",
      citizenId: identity.citizenId,
      tileX: position?.tileX ?? null,
      tileY: position?.tileY ?? null,
      tick,
      message: deathMessage(identity, needs, cause),
    });
  }

  private removeCorpse(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    if (!identity) return;
    this.citizens.release(entity);
    entity.destroy();
  }
}

function updateQuarterlyDeathRisk(needs: Needs): DeathCause | null {
  needs.starvationQuarters = needs.hunger === HUNGER_MAX ? needs.starvationQuarters + 1 : 0;
  needs.coldQuarters = needs.cold >= FREEZING_THRESHOLD ? needs.coldQuarters + 1 : 0;
  if (needs.starvationQuarters >= TERMINAL_QUARTERS) return "starvation";
  if (needs.coldQuarters >= TERMINAL_QUARTERS) return "cold";
  return null;
}

function deathMessage(identity: Identity, needs: Needs, cause: DeathCause): string {
  const age = Math.floor(identity.ageYears);
  if (cause === "oldAge") return identity.name + " (" + age + ") died of old age";
  if (cause === "starvation") {
    return (
      identity.name +
      " (" +
      age +
      ") died of starvation; hunger " +
      needs.hunger +
      "/25 for " +
      needs.starvationQuarters +
      " quarters"
    );
  }
  if (cause === "cold") {
    return (
      identity.name +
      " (" +
      age +
      ") froze to death; cold " +
      needs.cold +
      "/20 for " +
      needs.coldQuarters +
      " quarters"
    );
  }
  return identity.name + " (" + age + ") died";
}