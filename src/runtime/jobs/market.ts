import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import { type BuildingRegistry, stockpileSlotHasResource } from "../buildings";
import { Carry, Home } from "../citizens/components";
import { isNightTick } from "../citizens/home";
import { Identity } from "../citizens/identity";
import { Movement } from "../citizens/movement";
import { HUNGRY_THRESHOLD, Needs } from "../citizens/needs";
import { Position } from "../citizens/position";
import type { LooseItemRegistry } from "../items";
import type { ResourceCatalog } from "../resources";
import { RESOURCE_BERRY, RESOURCE_LOG } from "../resources";
import type { CostGrid, ResourceNodeRegistry } from "../world";
import { nearestResourceNode } from "../world";
import type { StockpileRegistry } from "../zones";
import { enqueueChopJob, enqueueGatherJob } from "./commands";
import type { JobQueue } from "./queue";
import {
  buildingLaborSlotReservationKey,
  buildingMaterialReservationKey,
  createReservationLedger,
  looseItemReservationKey,
  nodeReservationKey,
  type ReservationLedger,
  slotReservationKey,
} from "./reservations";
import type { JobSnapshot } from "./types";
import { Work } from "./work";

export interface JobMarketSystemOptions {
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly nodes: ResourceNodeRegistry;
  readonly looseItems: LooseItemRegistry;
  readonly stockpiles: StockpileRegistry;
  readonly resourceCatalog: ResourceCatalog;
  readonly costGrid: CostGrid;
  readonly getTick: () => number;
  readonly enableAutonomousStarterJobs?: boolean;
  readonly buildings?: BuildingRegistry;
}

const BUILD_HAUL_PRIORITY = 80;
const LABOR_PRIORITY = 70;
const MAX_LABOR_SLOTS = 2;

export class JobMarketSystem extends EntitySystem {
  private readonly jobs: JobQueue;
  private readonly reservations: ReservationLedger;
  private readonly nodes: ResourceNodeRegistry;
  private readonly looseItems: LooseItemRegistry;
  private readonly stockpiles: StockpileRegistry;
  private readonly resourceCatalog: ResourceCatalog;
  private readonly costGrid: CostGrid;
  private readonly getTick: () => number;
  private readonly enableAutonomousStarterJobs: boolean;
  private readonly buildings: BuildingRegistry | null;

  constructor(options: JobMarketSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Carry, Work, Needs));
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.nodes = options.nodes;
    this.looseItems = options.looseItems;
    this.stockpiles = options.stockpiles;
    this.resourceCatalog = options.resourceCatalog;
    this.costGrid = options.costGrid;
    this.getTick = options.getTick;
    this.enableAutonomousStarterJobs = options.enableAutonomousStarterJobs ?? false;
    this.buildings = options.buildings ?? null;
  }

  protected override process(entities: readonly Entity[]): void {
    const sortedEntities = sortCitizenEntities(entities);
    this.buildings?.reserveAvailableMaterials(this.stockpiles);
    this.emitHaulJobs();
    this.emitBuildHaulJobs();
    this.emitLaborJobs();
    this.emitEatJobs(sortedEntities);
    if (this.enableAutonomousStarterJobs) this.emitStarterJobs(sortedEntities);
    this.assignJobs(sortedEntities);
  }

  private emitHaulJobs(): void {
    for (const item of this.looseItems.all()) {
      if (this.jobs.hasActive((job) => job.kind === "haul" && job.looseItemId === item.id)) continue;
      if (this.reservations.isReserved(looseItemReservationKey(item.id))) continue;
      const slot = this.stockpiles.findStorageSlot(
        item.resourceId,
        this.resourceCatalog,
        (zoneId, slotIndex) => this.reservations.isReserved(slotReservationKey(zoneId, slotIndex)),
        { x: item.tileX, y: item.tileY },
      );
      if (!slot) continue;
      this.jobs.enqueue({
        kind: "haul",
        priority: 60,
        createdTick: this.getTick(),
        looseItemId: item.id,
        zoneId: slot.zoneId,
        slotIndex: slot.slotIndex,
        resourceId: item.resourceId,
        fromTileX: item.tileX,
        fromTileY: item.tileY,
        toTileX: slot.tileX,
        toTileY: slot.tileY,
      });
    }
  }

  private emitBuildHaulJobs(): void {
    if (!this.buildings) return;
    for (const reservation of this.buildings.availableBuildHaulReservations()) {
      if (
        this.jobs.hasActive(
          (job) =>
            job.kind === "buildHaul" &&
            job.buildingId === reservation.buildingId &&
            job.reservationId === reservation.reservationId,
        )
      ) {
        continue;
      }
      this.jobs.enqueue({
        kind: "buildHaul",
        priority: BUILD_HAUL_PRIORITY,
        createdTick: this.getTick(),
        buildingId: reservation.buildingId,
        reservationId: reservation.reservationId,
        zoneId: reservation.sourceZoneId,
        slotIndex: reservation.sourceSlotIndex,
        resourceId: reservation.resourceId,
        fromTileX: reservation.sourceTileX,
        fromTileY: reservation.sourceTileY,
        toTileX: reservation.deliveryTileX,
        toTileY: reservation.deliveryTileY,
      });
    }
  }

  private emitLaborJobs(): void {
    if (!this.buildings) return;
    for (const building of this.buildings.all()) {
      if (!this.buildings.canLabor(building.id)) continue;
      for (let laborSlot = 0; laborSlot < MAX_LABOR_SLOTS; laborSlot++) {
        if (
          this.jobs.hasActive(
            (job) => job.kind === "labor" && job.buildingId === building.id && job.laborSlot === laborSlot,
          )
        ) {
          continue;
        }
        this.jobs.enqueue({
          kind: "labor",
          priority: LABOR_PRIORITY,
          createdTick: this.getTick(),
          buildingId: building.id,
          laborSlot,
          workTileX: building.deliveryTileX,
          workTileY: building.deliveryTileY,
        });
      }
    }
  }

  private emitEatJobs(entities: readonly Entity[]): void {
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const position = entity.getComponent(Position);
      if (!identity || !needs || !position || needs.hunger < HUNGRY_THRESHOLD) continue;
      if (this.jobs.hasActive((job) => job.kind === "eat" && job.citizenId === identity.citizenId)) {
        continue;
      }
      const slot = this.stockpiles.findEdibleSlot(
        this.resourceCatalog,
        (zoneId, slotIndex) => this.reservations.isReserved(slotReservationKey(zoneId, slotIndex)),
        { x: position.tileX, y: position.tileY },
      );
      if (!slot) continue;
      this.jobs.enqueue({
        kind: "eat",
        priority: 100,
        createdTick: this.getTick(),
        citizenId: identity.citizenId,
        zoneId: slot.zoneId,
        slotIndex: slot.slotIndex,
        resourceId: slot.resourceId,
        fromTileX: slot.tileX,
        fromTileY: slot.tileY,
      });
    }
  }

  private emitStarterJobs(entities: readonly Entity[]): void {
    const origin = firstCitizenPosition(entities);
    if (!origin || this.stockpiles.all().length === 0) return;

    const storedLogs = this.stockpiles.countResource(RESOURCE_LOG) + this.looseItems.countResource(RESOURCE_LOG);
    if (storedLogs === 0 && !this.jobs.hasActive((job) => job.kind === "chop" || job.kind === "haul")) {
      const tree = nearestResourceNode(
        this.nodes.byKind("tree").filter((node) => !this.reservations.isReserved(nodeReservationKey(node.id))),
        origin,
      );
      if (tree) enqueueChopJob(this.jobs, this.nodes, this.costGrid, tree.id, origin, this.getTick(), 35);
    }

    const storedFood = this.stockpiles.countEdible(this.resourceCatalog);
    const looseFood = this.looseItems.all().filter((item) => this.resourceCatalog.isEdible(item.resourceId)).length;
    if (
      storedFood + looseFood === 0 &&
      !this.jobs.hasActive((job) => job.kind === "gather" || (job.kind === "haul" && job.resourceId === RESOURCE_BERRY))
    ) {
      const bush = nearestResourceNode(
        this.nodes.byKind("berryBush").filter((node) => !this.reservations.isReserved(nodeReservationKey(node.id))),
        origin,
      );
      if (bush) enqueueGatherJob(this.jobs, this.nodes, this.costGrid, bush.id, origin, this.getTick(), 45);
    }
  }

  private assignJobs(entities: readonly Entity[]): void {
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      const movement = entity.getComponent(Movement);
      const carry = entity.getComponent(Carry);
      const home = entity.getComponent(Home);
      const work = entity.getComponent(Work);
      if (!identity || !movement || !carry || !work) continue;
      if (work.currentJobId !== null || movement.state !== "idle") continue;
      if (home?.homeId !== null && isNightTick(this.getTick())) continue;

      for (const job of this.jobs.pending()) {
        if (!this.canClaim(job, identity.citizenId, carry)) continue;
        if (!this.reserveJob(job)) continue;
        const claimed = this.jobs.claim(job.id, identity.citizenId);
        if (!claimed) {
          this.reservations.releaseOwner(job.id);
          continue;
        }
        work.assign(claimed.id, initialStage(claimed));
        break;
      }
    }
  }

  private canClaim(job: JobSnapshot, citizenId: number, carry: Carry): boolean {
    if (job.kind === "eat" && job.citizenId !== citizenId) return false;
    if ((job.kind === "haul" || job.kind === "eat" || job.kind === "buildHaul") && !carry.isEmpty()) return false;
    if (job.kind === "chop" || job.kind === "gather") return this.nodes.get(job.nodeId) !== null;
    if (job.kind === "haul") return this.looseItems.get(job.looseItemId) !== null;
    if (job.kind === "buildHaul") {
      return Boolean(
        this.buildings?.hasReservation(job.buildingId, job.reservationId) &&
          stockpileSlotHasResource(this.stockpiles, job.zoneId, job.slotIndex, job.resourceId),
      );
    }
    if (job.kind === "labor") return Boolean(this.buildings?.canLabor(job.buildingId));
    if (job.kind === "eat") {
      const slot = this.stockpiles.peekSlot(job.zoneId, job.slotIndex);
      return Boolean(slot?.resourceId && slot.count > 0 && this.resourceCatalog.isEdible(slot.resourceId));
    }
    return false;
  }

  private reserveJob(job: JobSnapshot): boolean {
    const reservedKeys: string[] = [];
    const reserve = (key: string): boolean => {
      if (!this.reservations.reserve(key, job.id)) return false;
      reservedKeys.push(key);
      return true;
    };

    let ok = false;
    if (job.kind === "chop" || job.kind === "gather") ok = reserve(nodeReservationKey(job.nodeId));
    else if (job.kind === "haul") {
      ok = reserve(looseItemReservationKey(job.looseItemId)) && reserve(slotReservationKey(job.zoneId, job.slotIndex));
    } else if (job.kind === "buildHaul") {
      ok =
        reserve(buildingMaterialReservationKey(job.buildingId, job.reservationId)) &&
        reserve(slotReservationKey(job.zoneId, job.slotIndex));
    } else if (job.kind === "labor") {
      ok = reserve(buildingLaborSlotReservationKey(job.buildingId, job.laborSlot));
    } else {
      ok = reserve(slotReservationKey(job.zoneId, job.slotIndex));
    }

    if (!ok) {
      for (const key of reservedKeys) this.reservations.release(key, job.id);
    }
    return ok;
  }
}

export function createJobMarketDependencies(): { reservations: ReservationLedger } {
  return { reservations: createReservationLedger() };
}

function initialStage(job: JobSnapshot): Work["stage"] {
  switch (job.kind) {
    case "chop":
    case "gather":
      return "toNode";
    case "haul":
    case "buildHaul":
      return "toSource";
    case "eat":
      return "toFood";
    case "labor":
      return "toDest";
  }
}

function sortCitizenEntities(entities: readonly Entity[]): Entity[] {
  return [...entities].sort((leftEntity, rightEntity) => {
    const leftIdentity = leftEntity.getComponent(Identity);
    const rightIdentity = rightEntity.getComponent(Identity);
    return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
  });
}

function firstCitizenPosition(entities: readonly Entity[]): { x: number; y: number } | null {
  const entity = entities[0];
  const position = entity?.getComponent(Position);
  return position ? { x: position.tileX, y: position.tileY } : null;
}
