import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry } from "../buildings";
import { TICKS_PER_DAY } from "../calendar";
import { Carry, Home, Identity, Movement, Position } from "../citizens";
import type { LooseItemRegistry } from "../items";
import { isEmergencyJob } from "../jobs/priority";
import type { JobQueue } from "../jobs/queue";
import type { ReservationLedger } from "../jobs/reservations";
import type { JobSnapshot } from "../jobs/types";
import { Work } from "../jobs/work";
import type { PathfindingService } from "../pathfinding";

export const QUARANTINE_AUTO_END_TICKS = TICKS_PER_DAY * 7;

export interface QuarantineStateSnapshot {
  readonly active: boolean;
  readonly startedTick: number | null;
  readonly endedTick: number | null;
  readonly lastNewSickTick: number | null;
}

export interface QuarantineStatusSnapshot {
  readonly active: boolean;
  readonly startedTick: number | null;
  readonly endedTick: number | null;
  readonly lastNewSickTick: number | null;
  readonly autoEndTick: number | null;
  readonly daysUntilAutoEnd: number;
}

export interface QuarantineUpdateResult {
  readonly ended: boolean;
}

export interface QuarantineSystemOptions {
  readonly policy: QuarantinePolicy;
  readonly buildings: BuildingRegistry;
  readonly pathfinding: PathfindingService;
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly looseItems: LooseItemRegistry;
  readonly getTick: () => number;
}

export const EMPTY_QUARANTINE_STATE: QuarantineStateSnapshot = {
  active: false,
  startedTick: null,
  endedTick: null,
  lastNewSickTick: null,
};

export class QuarantinePolicy {
  private active = false;
  private startedTick: number | null = null;
  private endedTick: number | null = null;
  private lastNewSickTick: number | null = null;

  constructor(snapshot: QuarantineStateSnapshot | null | undefined = EMPTY_QUARANTINE_STATE) {
    this.restore(snapshot);
  }

  isActive(): boolean {
    return this.active;
  }

  setActive(active: boolean, tick: number): boolean {
    return active ? this.enable(tick) : this.disable(tick);
  }

  enable(tick: number): boolean {
    const normalizedTick = normalizeTick(tick);
    if (this.active) return false;
    this.active = true;
    this.startedTick = normalizedTick;
    this.endedTick = null;
    this.lastNewSickTick = normalizedTick;
    return true;
  }

  disable(tick: number): boolean {
    if (!this.active) return false;
    this.active = false;
    this.endedTick = normalizeTick(tick);
    return true;
  }

  recordNewSickness(tick: number): void {
    if (!this.active) return;
    this.lastNewSickTick = normalizeTick(tick);
  }

  update(tick: number): QuarantineUpdateResult {
    if (!this.active) return { ended: false };
    const currentTick = normalizeTick(tick);
    const baselineTick = this.lastNewSickTick ?? this.startedTick ?? currentTick;
    if (currentTick - baselineTick < QUARANTINE_AUTO_END_TICKS) return { ended: false };
    this.disable(currentTick);
    return { ended: true };
  }

  status(tick: number): QuarantineStatusSnapshot {
    const currentTick = normalizeTick(tick);
    const baselineTick = this.lastNewSickTick ?? this.startedTick;
    const autoEndTick =
      this.active && baselineTick !== null ? baselineTick + QUARANTINE_AUTO_END_TICKS : null;
    return {
      active: this.active,
      startedTick: this.startedTick,
      endedTick: this.endedTick,
      lastNewSickTick: this.lastNewSickTick,
      autoEndTick,
      daysUntilAutoEnd:
        autoEndTick === null
          ? 0
          : Math.max(0, Math.ceil((autoEndTick - currentTick) / TICKS_PER_DAY)),
    };
  }

  snapshot(): QuarantineStateSnapshot {
    return {
      active: this.active,
      startedTick: this.startedTick,
      endedTick: this.endedTick,
      lastNewSickTick: this.lastNewSickTick,
    };
  }

  restore(snapshot: QuarantineStateSnapshot | null | undefined): void {
    const normalized = normalizeQuarantineStateSnapshot(snapshot);
    this.active = normalized.active;
    this.startedTick = normalized.startedTick;
    this.endedTick = normalized.endedTick;
    this.lastNewSickTick = normalized.lastNewSickTick;
  }

  clear(): void {
    this.active = false;
    this.startedTick = null;
    this.endedTick = null;
    this.lastNewSickTick = null;
  }
}

export class QuarantineSystem extends EntitySystem {
  private readonly policy: QuarantinePolicy;
  private readonly buildings: BuildingRegistry;
  private readonly pathfinding: PathfindingService;
  private readonly jobs: JobQueue;
  private readonly reservations: ReservationLedger;
  private readonly looseItems: LooseItemRegistry;
  private readonly getTick: () => number;
  private readonly requestedHomeAt = new Map<number, number>();

  constructor(options: QuarantineSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Carry, Work, Home));
    this.policy = options.policy;
    this.buildings = options.buildings;
    this.pathfinding = options.pathfinding;
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.looseItems = options.looseItems;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    if (!this.policy.isActive()) {
      this.requestedHomeAt.clear();
      return;
    }
    for (const entity of sortCitizenEntities(entities)) this.processCitizen(entity);
  }

  private processCitizen(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const movement = entity.getComponent(Movement);
    const home = entity.getComponent(Home);
    const work = entity.getComponent(Work);
    if (!identity || !position || !movement || !home || !work || identity.lifeStage === "dead")
      return;

    const job = work.currentJobId === null ? null : this.jobs.get(work.currentJobId);
    if (job && !isQuarantineEssentialJob(job)) {
      this.cancelNonEssentialJob(entity, job);
    }
    if (job && isQuarantineEssentialJob(job)) return;

    if (home.homeId === null) {
      home.atHome = false;
      return;
    }
    const homeTile = this.buildings.homeTile(home.homeId);
    if (!homeTile) {
      home.atHome = false;
      return;
    }
    if (position.tileX === homeTile.x && position.tileY === homeTile.y) {
      home.atHome = true;
      this.pathfinding.clearCitizen(identity.citizenId);
      movement.clearPath();
      movement.state = "idle";
      movement.targetTileX = homeTile.x;
      movement.targetTileY = homeTile.y;
      return;
    }

    home.atHome = false;
    const tick = this.getTick();
    const lastRequestTick = this.requestedHomeAt.get(identity.citizenId) ?? -1;
    if (
      movement.targetTileX === homeTile.x &&
      movement.targetTileY === homeTile.y &&
      tick - lastRequestTick <= 1
    ) {
      return;
    }

    this.pathfinding.clearCitizen(identity.citizenId);
    movement.clearPath();
    movement.state = "idle";
    movement.targetTileX = homeTile.x;
    movement.targetTileY = homeTile.y;
    this.pathfinding.requestPath(
      identity.citizenId,
      { x: position.tileX, y: position.tileY },
      homeTile,
      "command",
    );
    this.requestedHomeAt.set(identity.citizenId, tick);
  }

  private cancelNonEssentialJob(entity: Entity, job: JobSnapshot): void {
    const position = entity.getComponent(Position);
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (job.kind === "buildHaul") this.buildings.cancelReservation(job.buildingId, job.reservationId);
    if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
      this.looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
      carry.clear();
    }
    this.jobs.fail(job.id);
    this.reservations.releaseOwner(job.id);
    work?.clear();
  }
}

export function createQuarantinePolicy(
  snapshot: QuarantineStateSnapshot | null | undefined = EMPTY_QUARANTINE_STATE,
): QuarantinePolicy {
  return new QuarantinePolicy(snapshot);
}

export function normalizeQuarantineStateSnapshot(
  snapshot: QuarantineStateSnapshot | null | undefined,
): QuarantineStateSnapshot {
  if (!snapshot) return EMPTY_QUARANTINE_STATE;
  return {
    active: snapshot.active === true,
    startedTick:
      snapshot.startedTick === null || snapshot.startedTick === undefined
        ? null
        : normalizeTick(snapshot.startedTick),
    endedTick:
      snapshot.endedTick === null || snapshot.endedTick === undefined
        ? null
        : normalizeTick(snapshot.endedTick),
    lastNewSickTick:
      snapshot.lastNewSickTick === null || snapshot.lastNewSickTick === undefined
        ? null
        : normalizeTick(snapshot.lastNewSickTick),
  };
}

export function isQuarantineEssentialJob(job: JobSnapshot): boolean {
  return (
    isEmergencyJob(job) ||
    job.kind === "eat" ||
    job.kind === "eatFromBuilding" ||
    job.kind === "treat" ||
    job.kind === "bucketBrigade" ||
    (job.kind === "buildingHaul" && job.mode === "fuel")
  );
}

export function quarantineStatusText(status: QuarantineStatusSnapshot): string | null {
  if (!status.active) return null;
  return "Quarantine " + Math.max(0, status.daysUntilAutoEnd) + "d";
}

function sortCitizenEntities(entities: readonly Entity[]): Entity[] {
  return [...entities].sort((leftEntity, rightEntity) => {
    const leftIdentity = leftEntity.getComponent(Identity);
    const rightIdentity = rightEntity.getComponent(Identity);
    return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
  });
}

function normalizeTick(tick: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.max(0, Math.trunc(tick));
}
