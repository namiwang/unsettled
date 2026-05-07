import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry } from "../buildings";
import { Carry } from "../citizens/components";
import { Identity } from "../citizens/identity";
import { Movement } from "../citizens/movement";
import { HUNGRY_THRESHOLD, Needs } from "../citizens/needs";
import { Position } from "../citizens/position";
import type { LooseItemRegistry } from "../items";
import { pickupLooseItem } from "../items";
import type { PathfindingService } from "../pathfinding";
import type { ResourceCatalog } from "../resources";
import type { ResourceNodeRegistry } from "../world";
import type { StockpileRegistry } from "../zones";
import type { JobQueue } from "./queue";
import type { ReservationLedger } from "./reservations";
import type { JobSnapshot } from "./types";
import { Work } from "./work";

export interface WorkSystemOptions {
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly nodes: ResourceNodeRegistry;
  readonly looseItems: LooseItemRegistry;
  readonly stockpiles: StockpileRegistry;
  readonly resourceCatalog: ResourceCatalog;
  readonly pathfinding: PathfindingService;
  readonly getTick: () => number;
  readonly buildings?: BuildingRegistry;
}

const CHOP_TICKS_PER_HIT = 4;
const GATHER_TICKS_PER_HIT = 2;
const EAT_HUNGER_RECOVERY = 13;
const PATH_REQUEST_TIMEOUT_TICKS = 24;

export class WorkSystem extends EntitySystem {
  private readonly jobs: JobQueue;
  private readonly reservations: ReservationLedger;
  private readonly nodes: ResourceNodeRegistry;
  private readonly looseItems: LooseItemRegistry;
  private readonly stockpiles: StockpileRegistry;
  private readonly resourceCatalog: ResourceCatalog;
  private readonly pathfinding: PathfindingService;
  private readonly getTick: () => number;
  private readonly buildings: BuildingRegistry | null;

  constructor(options: WorkSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Carry, Work, Needs));
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.nodes = options.nodes;
    this.looseItems = options.looseItems;
    this.stockpiles = options.stockpiles;
    this.resourceCatalog = options.resourceCatalog;
    this.pathfinding = options.pathfinding;
    this.getTick = options.getTick;
    this.buildings = options.buildings ?? null;
  }

  protected override process(entities: readonly Entity[]): void {
    const sortedEntities = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });
    for (const entity of sortedEntities) this.processCitizen(entity);
  }

  private processCitizen(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    const work = entity.getComponent(Work);
    if (!identity || !work || work.currentJobId === null) return;
    const job = this.jobs.get(work.currentJobId);
    if (!job || job.status !== "claimed" || job.claimedBy !== identity.citizenId) {
      work.clear();
      return;
    }

    if (job.kind === "labor" && needs && needs.hunger >= HUNGRY_THRESHOLD) {
      this.completeJob(entity, job);
      return;
    }

    switch (job.kind) {
      case "chop":
        this.processNodeJob(entity, job, CHOP_TICKS_PER_HIT);
        return;
      case "gather":
        this.processNodeJob(entity, job, GATHER_TICKS_PER_HIT);
        return;
      case "haul":
        this.processHaulJob(entity, job);
        return;
      case "buildHaul":
        this.processBuildHaulJob(entity, job);
        return;
      case "labor":
        this.processLaborJob(entity, job);
        return;
      case "eat":
        this.processEatJob(entity, job);
        return;
    }
  }

  private processNodeJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "chop" | "gather" }>,
    ticksPerHit: number,
  ): void {
    const work = entity.getComponent(Work);
    if (!work) return;
    const node = this.nodes.get(job.nodeId);
    if (!node) {
      this.failJob(entity, job);
      return;
    }
    if (!this.ensureAt(entity, job.workTileX, job.workTileY)) return;

    work.stage = "working";
    if (work.workTicksRemaining <= 0) work.workTicksRemaining = ticksPerHit;
    work.workTicksRemaining -= 1;
    if (work.workTicksRemaining > 0) return;

    const damaged = this.nodes.damage(node.id, 1);
    if (!damaged || damaged.hits > 0) {
      work.workTicksRemaining = ticksPerHit;
      return;
    }

    const depleted = this.nodes.remove(node.id);
    if (depleted) {
      this.looseItems.create(depleted.dropResource, depleted.dropCount, depleted.tileX, depleted.tileY);
    }
    this.completeJob(entity, job);
  }

  private processHaulJob(entity: Entity, job: Extract<JobSnapshot, { kind: "haul" }>): void {
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (!carry || !work) return;

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
      if (!pickupLooseItem(carry, this.looseItems, job.looseItemId)) {
        this.failJob(entity, job);
        return;
      }
      work.stage = "toDest";
      work.clearPathRequest();
    }

    if (work.stage === "toDest") {
      if (!this.ensureAt(entity, job.toTileX, job.toTileY)) return;
      if (carry.resourceId === null || carry.count <= 0) {
        this.failJob(entity, job);
        return;
      }
      const stored = this.stockpiles.store(
        job.zoneId,
        job.slotIndex,
        carry.resourceId,
        carry.count,
        this.resourceCatalog,
      );
      if (!stored) {
        this.failJob(entity, job);
        return;
      }
      carry.clear();
      this.completeJob(entity, job);
    }
  }

  private processBuildHaulJob(entity: Entity, job: Extract<JobSnapshot, { kind: "buildHaul" }>): void {
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (!carry || !work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
      const slot = this.stockpiles.peekSlot(job.zoneId, job.slotIndex);
      if (!slot || slot.resourceId !== job.resourceId || slot.count <= 0 || !carry.canTake(job.resourceId, 1)) {
        this.buildings.cancelReservation(job.buildingId, job.reservationId);
        this.failJob(entity, job);
        return;
      }
      const taken = this.stockpiles.take(job.zoneId, job.slotIndex, 1);
      if (!taken || taken.resourceId !== job.resourceId || taken.count !== 1 || !carry.take(job.resourceId, 1)) {
        carry.clear();
        this.buildings.cancelReservation(job.buildingId, job.reservationId);
        this.failJob(entity, job);
        return;
      }
      if (!this.buildings.claimReservation(job.buildingId, job.reservationId)) {
        this.failJob(entity, job);
        return;
      }
      work.stage = "toDest";
      work.clearPathRequest();
    }

    if (work.stage === "toDest") {
      if (!this.ensureAt(entity, job.toTileX, job.toTileY)) return;
      if (carry.resourceId !== job.resourceId || carry.count <= 0) {
        this.failJob(entity, job);
        return;
      }
      if (!this.buildings.deliverReservation(job.buildingId, job.reservationId)) {
        this.failJob(entity, job);
        return;
      }
      carry.clear();
      this.completeJob(entity, job);
    }
  }

  private processLaborJob(entity: Entity, job: Extract<JobSnapshot, { kind: "labor" }>): void {
    const work = entity.getComponent(Work);
    if (!work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }
    if (!this.buildings.canLabor(job.buildingId)) {
      this.completeJob(entity, job);
      return;
    }
    if (!this.ensureAt(entity, job.workTileX, job.workTileY)) return;

    work.stage = "working";
    const updated = this.buildings.addLabor(job.buildingId, 1);
    if (!updated) {
      this.failJob(entity, job);
      return;
    }
    if (updated.state === "built" || !this.buildings.canLabor(job.buildingId)) {
      this.completeJob(entity, job);
    }
  }

  private processEatJob(entity: Entity, job: Extract<JobSnapshot, { kind: "eat" }>): void {
    const needs = entity.getComponent(Needs);
    if (!needs) return;
    if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
    const taken = this.stockpiles.take(job.zoneId, job.slotIndex, 1);
    if (!taken || !this.resourceCatalog.isEdible(taken.resourceId)) {
      this.failJob(entity, job);
      return;
    }
    needs.eat(EAT_HUNGER_RECOVERY);
    this.completeJob(entity, job);
  }

  private ensureAt(entity: Entity, targetTileX: number, targetTileY: number): boolean {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const movement = entity.getComponent(Movement);
    const work = entity.getComponent(Work);
    if (!identity || !position || !movement || !work) return false;

    if (position.tileX === targetTileX && position.tileY === targetTileY) {
      work.clearPathRequest();
      return true;
    }

    if (movement.state === "moving") return false;

    const currentTick = this.getTick();
    if (
      work.pathTargetX === targetTileX &&
      work.pathTargetY === targetTileY &&
      work.pathRequestedTick !== 0 &&
      currentTick - work.pathRequestedTick < PATH_REQUEST_TIMEOUT_TICKS
    ) {
      return false;
    }

    this.pathfinding.clearCitizen(identity.citizenId);
    movement.clearPath();
    movement.state = "idle";
    movement.targetTileX = targetTileX;
    movement.targetTileY = targetTileY;
    this.pathfinding.requestPath(
      identity.citizenId,
      { x: position.tileX, y: position.tileY },
      { x: targetTileX, y: targetTileY },
      "command",
    );
    work.rememberPathRequest(targetTileX, targetTileY, currentTick === 0 ? 1 : currentTick);
    return false;
  }

  private completeJob(entity: Entity, job: JobSnapshot): void {
    const work = entity.getComponent(Work);
    this.jobs.complete(job.id);
    this.reservations.releaseOwner(job.id);
    work?.clear();
  }

  private failJob(entity: Entity, job: JobSnapshot): void {
    const position = entity.getComponent(Position);
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (job.kind === "buildHaul") this.buildings?.cancelReservation(job.buildingId, job.reservationId);
    if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
      this.looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
      carry.clear();
    }
    this.jobs.fail(job.id);
    this.reservations.releaseOwner(job.id);
    work?.clear();
  }
}
