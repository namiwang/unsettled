import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry } from "../buildings";
import { TICKS_PER_YEAR } from "../calendar";
import type { WeatherEventState } from "../calendar/weather-events";
import { Carry } from "../citizens/components";
import { Identity } from "../citizens/identity";
import { Movement } from "../citizens/movement";
import { HUNGRY_THRESHOLD, Needs } from "../citizens/needs";
import type { NotificationCenter } from "../citizens/notifications";
import { Position } from "../citizens/position";
import type { CitizenRegistry } from "../citizens/registry";
import {
  consumeToolUse as degradeToolUse,
  resolveToolStateForWork,
  type ToolWorkState,
} from "../citizens/tools";
import { fireOutMessage, type FireState } from "../disasters/fire";
import { applyTreatment, recomputeHealthForCitizen } from "../health";
import type { HouseholdRegistry } from "../households";
import type { LooseItemRegistry } from "../items";
import { pickupLooseItem } from "../items";
import type { PathfindingService } from "../pathfinding";
import type { ResourceCatalog } from "../resources";
import { RESOURCE_FIREWOOD } from "../resources";
import {
  applyFaunaYield,
  type BiomeMap,
  type FishStockMap,
  type ResourceNodeRegistry,
} from "../world";
import type { StockpileRegistry } from "../zones";
import type { JobQueue } from "./queue";
import type { ReservationLedger } from "./reservations";
import type { JobSnapshot } from "./types";
import { Work } from "./work";
import { applyWorkYield, workYieldModifier } from "./yield";

export interface WorkSystemOptions {
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly nodes: ResourceNodeRegistry;
  readonly looseItems: LooseItemRegistry;
  readonly stockpiles: StockpileRegistry;
  readonly resourceCatalog: ResourceCatalog;
  readonly pathfinding: PathfindingService;
  readonly biome?: BiomeMap;
  readonly fishStocks?: FishStockMap;
  readonly weather?: WeatherEventState;
  readonly fires?: FireState;
  readonly getTick: () => number;
  readonly buildings?: BuildingRegistry;
  readonly citizens?: CitizenRegistry;
  readonly households?: HouseholdRegistry;
  readonly notifications?: NotificationCenter;
  readonly canProduceResource?: (resourceId: string, count: number) => boolean;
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
  private readonly biome: BiomeMap | null;
  private readonly fishStocks: FishStockMap | null;
  private readonly weather: WeatherEventState | null;
  private readonly fires: FireState | null;
  private readonly getTick: () => number;
  private readonly buildings: BuildingRegistry | null;
  private readonly citizens: CitizenRegistry | null;
  private readonly households: HouseholdRegistry | null;
  private readonly notifications: NotificationCenter | null;
  private readonly canProduceResource: ((resourceId: string, count: number) => boolean) | null;

  constructor(options: WorkSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Carry, Work, Needs));
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.nodes = options.nodes;
    this.looseItems = options.looseItems;
    this.stockpiles = options.stockpiles;
    this.resourceCatalog = options.resourceCatalog;
    this.pathfinding = options.pathfinding;
    this.biome = options.biome ?? null;
    this.fishStocks = options.fishStocks ?? null;
    this.weather = options.weather ?? null;
    this.fires = options.fires ?? null;
    this.getTick = options.getTick;
    this.buildings = options.buildings ?? null;
    this.citizens = options.citizens ?? null;
    this.households = options.households ?? null;
    this.notifications = options.notifications ?? null;
    this.canProduceResource = options.canProduceResource ?? null;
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
    if (identity.lifeStage === "dead") {
      const job = this.jobs.get(work.currentJobId);
      if (job) this.failJob(entity, job);
      return;
    }
    if (identity.lifeStage === "child") {
      const job = this.jobs.get(work.currentJobId);
      if (job) this.failJob(entity, job);
      return;
    }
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
      case "buildingHaul":
        this.processBuildingHaulJob(entity, job);
        return;
      case "workplaceWork":
        this.processWorkplaceWorkJob(entity, job);
        return;
      case "buildingGather":
        this.processBuildingGatherJob(entity, job);
        return;
      case "eatFromBuilding":
        this.processEatFromBuildingJob(entity, job);
        return;
      case "treat":
        this.processTreatJob(entity, job);
        return;
      case "bucketBrigade":
        this.processBucketBrigadeJob(entity, job);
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
    if (work.workTicksRemaining <= 0)
      work.workTicksRemaining = workTicksForCitizen(entity, ticksPerHit);
    work.workTicksRemaining -= 1;
    if (work.workTicksRemaining > 0) return;

    const damaged = this.nodes.damage(node.id, 1);
    if (!damaged || damaged.hits > 0) {
      work.workTicksRemaining = workTicksForCitizen(entity, ticksPerHit);
      return;
    }

    const depleted = this.nodes.remove(node.id);
    if (depleted) {
      const toolState = this.resolveToolState(entity, job.id, job.kind === "chop");
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const biomeAdjustedDropCount =
        job.kind === "gather" && this.biome
          ? applyFaunaYield(depleted.dropCount, this.biome.getFauna(depleted.tileX, depleted.tileY))
          : depleted.dropCount;
      const outputCount = applyWorkYield(
        biomeAdjustedDropCount,
        identity?.lifeStage ?? "adult",
        toolState,
        needs?.sick ?? false,
        needs?.happiness ?? null,
        identity?.educated ?? false,
      );
      if (outputCount > 0) {
        this.looseItems.create(depleted.dropResource, outputCount, depleted.tileX, depleted.tileY);
      }
      this.consumeToolUse(entity, toolState);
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

  private processBuildHaulJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "buildHaul" }>,
  ): void {
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (!carry || !work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
      const slot = this.stockpiles.peekSlot(job.zoneId, job.slotIndex);
      if (
        !slot ||
        slot.resourceId !== job.resourceId ||
        slot.count <= 0 ||
        !carry.canTake(job.resourceId, 1)
      ) {
        this.buildings.cancelReservation(job.buildingId, job.reservationId);
        this.failJob(entity, job);
        return;
      }
      const taken = this.stockpiles.take(job.zoneId, job.slotIndex, 1);
      if (
        !taken ||
        taken.resourceId !== job.resourceId ||
        taken.count !== 1 ||
        !carry.take(job.resourceId, 1)
      ) {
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
    const before = this.buildings.get(job.buildingId);
    const updated = this.buildings.addLabor(job.buildingId, 1);
    if (!updated) {
      this.failJob(entity, job);
      return;
    }
    if (updated.state === "built" || !this.buildings.canLabor(job.buildingId)) {
      if (before?.state !== "built" && updated.state === "built") {
        this.notifications?.emit({
          kind: "building-complete",
          eventKind: "building-complete",
          severity: "info",
          buildingId: updated.id,
          tileX: updated.deliveryTileX,
          tileY: updated.deliveryTileY,
          tick: this.getTick(),
          message: updated.name + " complete",
        });
      }
      this.completeJob(entity, job);
    }
  }

  private processBuildingHaulJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "buildingHaul" }>,
  ): void {
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (!carry || !work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
      if (job.fromEndpoint === "stockpile") {
        if (job.fromZoneId === null || job.fromSlotIndex === null) {
          this.failJob(entity, job);
          return;
        }
        const taken = this.stockpiles.take(job.fromZoneId, job.fromSlotIndex, job.amount);
        if (
          !taken ||
          taken.resourceId !== job.resourceId ||
          !carry.take(taken.resourceId, taken.count)
        ) {
          this.failJob(entity, job);
          return;
        }
      } else {
        if (job.fromBuildingId === null) {
          this.failJob(entity, job);
          return;
        }
        const taken = this.buildings.takeInternal(job.fromBuildingId, job.resourceId, job.amount);
        if (!taken || !carry.take(taken.resourceId, taken.count)) {
          this.failJob(entity, job);
          return;
        }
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
      let stored = false;
      if (job.toEndpoint === "stockpile") {
        stored =
          job.toZoneId !== null &&
          job.toSlotIndex !== null &&
          this.stockpiles.store(
            job.toZoneId,
            job.toSlotIndex,
            carry.resourceId,
            carry.count,
            this.resourceCatalog,
          );
      } else if (job.toEndpoint === "homeFuel") {
        stored = job.toBuildingId !== null && this.buildings.addFuel(job.toBuildingId, carry.count);
      } else {
        stored =
          job.toBuildingId !== null &&
          this.buildings.storeInternal(
            job.toBuildingId,
            carry.resourceId,
            carry.count,
            this.resourceCatalog,
          );
      }
      if (!stored) {
        this.failJob(entity, job);
        return;
      }
      carry.clear();
      this.completeJob(entity, job);
    }
  }

  private processWorkplaceWorkJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "workplaceWork" }>,
  ): void {
    const work = entity.getComponent(Work);
    if (!work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }
    if (!this.ensureAt(entity, job.workTileX, job.workTileY)) return;
    if (job.recipe === "fisher" && this.weather?.isFishingBlocked(this.getTick())) {
      this.buildings.setStatus(job.buildingId, "storm: fishing halted");
      this.failJob(entity, job);
      return;
    }

    work.stage = "working";
    if (work.workTicksRemaining <= 0) work.workTicksRemaining = Math.max(1, job.workTicks);
    work.workTicksRemaining -= 1;
    const doneTicks = Math.max(0, job.workTicks - work.workTicksRemaining);
    this.buildings.setProductionProgress(
      job.buildingId,
      Math.floor((doneTicks * 100) / Math.max(1, job.workTicks)),
    );
    this.buildings.setStatus(job.buildingId, "working");
    if (work.workTicksRemaining > 0) return;

    let completed = false;
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    const lifeStage = identity?.lifeStage ?? "adult";
    const sick = needs?.sick ?? false;
    const toolState = this.resolveToolState(entity, job.id, recipeRequiresTool(job.recipe));
    const outputModifier = workYieldModifier(
      lifeStage,
      toolState,
      sick,
      needs?.happiness ?? null,
      identity?.educated ?? false,
    );
    if (job.recipe === "woodcutter") {
      const outputCount = applyWorkYield(
        4,
        lifeStage,
        toolState,
        sick,
        needs?.happiness ?? null,
        identity?.educated ?? false,
      );
      if (!this.canCompleteOutput(job.buildingId, RESOURCE_FIREWOOD, outputCount)) {
        this.failJob(entity, job);
        return;
      }
      completed = this.buildings.completeWoodcutterRecipe(
        job.buildingId,
        this.resourceCatalog,
        outputCount,
      );
    } else if (job.recipe === "foresterPlant") completed = this.completeForesterPlant(job);
    else if (
      job.recipe === "sawmill" ||
      job.recipe === "smith" ||
      job.recipe === "toolmaker" ||
      job.recipe === "tailor" ||
      job.recipe === "brewer"
    ) {
      const outputCount = scaledOutputCount(job.outputCount, outputModifier);
      if (
        job.outputResourceId !== null &&
        !this.canCompleteOutput(job.buildingId, job.outputResourceId, outputCount)
      ) {
        this.failJob(entity, job);
        return;
      }
      completed = this.buildings.completeProductionRecipe(
        job.buildingId,
        this.resourceCatalog,
        outputModifier,
        recipeStatus(job.recipe),
      );
    } else if (job.outputResourceId !== null) {
      const outputCount = applyWorkYield(
        job.outputCount,
        lifeStage,
        toolState,
        sick,
        needs?.happiness ?? null,
        identity?.educated ?? false,
      );
      if (!this.canCompleteOutput(job.buildingId, job.outputResourceId, outputCount)) {
        this.failJob(entity, job);
        return;
      }
      completed = this.buildings.completeOutputRecipe(
        job.buildingId,
        job.outputResourceId,
        outputCount,
        this.resourceCatalog,
        job.recipe === "cropHarvest" ? "crop harvested" : "output ready",
      );
      if (completed && job.recipe === "cropHarvest")
        this.buildings.setCropPhase(job.buildingId, "fallow");
      if (completed && job.recipe === "cropHarvest") this.weather?.clearCropDamage(job.buildingId);
      if (completed && job.recipe === "fisher") this.depleteFishStock(job, outputCount);
    }

    if (!completed) {
      this.failJob(entity, job);
      return;
    }
    this.consumeToolUse(entity, toolState);
    this.completeJob(entity, job);
  }

  private processBuildingGatherJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "buildingGather" }>,
  ): void {
    const work = entity.getComponent(Work);
    if (!work || !this.buildings) {
      this.failJob(entity, job);
      return;
    }
    const node = this.nodes.get(job.nodeId);
    if (!node) {
      this.failJob(entity, job);
      return;
    }
    if (!this.ensureAt(entity, job.workTileX, job.workTileY)) return;

    work.stage = "working";
    if (work.workTicksRemaining <= 0) work.workTicksRemaining = GATHER_TICKS_PER_HIT;
    work.workTicksRemaining -= 1;
    if (work.workTicksRemaining > 0) return;

    const damaged = this.nodes.damage(node.id, 1);
    if (!damaged || damaged.hits > 0) {
      work.workTicksRemaining = GATHER_TICKS_PER_HIT;
      return;
    }

    this.nodes.remove(node.id);
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    const toolState = this.resolveToolState(entity, job.id, true);
    const outputCount = applyWorkYield(
      job.outputCount,
      identity?.lifeStage ?? "adult",
      toolState,
      needs?.sick ?? false,
      needs?.happiness ?? null,
      identity?.educated ?? false,
    );
    if (!this.canCompleteOutput(job.buildingId, job.outputResourceId, outputCount)) {
      this.failJob(entity, job);
      return;
    }
    if (
      !this.buildings.storeInternal(
        job.buildingId,
        job.outputResourceId,
        outputCount,
        this.resourceCatalog,
      )
    ) {
      this.failJob(entity, job);
      return;
    }
    this.consumeToolUse(entity, toolState);
    this.buildings.setStatus(job.buildingId, "food gathered");
    this.completeJob(entity, job);
  }

  private canCompleteOutput(buildingId: number, resourceId: string, count: number): boolean {
    if (count <= 0 || !this.canProduceResource) return true;
    if (this.canProduceResource(resourceId, count)) return true;
    this.buildings?.setStatus(buildingId, "at limit: " + resourceLabel(resourceId));
    return false;
  }

  private processEatFromBuildingJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "eatFromBuilding" }>,
  ): void {
    const needs = entity.getComponent(Needs);
    if (!needs || !this.buildings) return;
    if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
    const taken = this.buildings.takeInternal(job.buildingId, job.resourceId, 1);
    if (!taken || !this.resourceCatalog.isEdible(taken.resourceId)) {
      this.failJob(entity, job);
      return;
    }
    needs.eat(EAT_HUNGER_RECOVERY);
    this.recordDietConsumption(entity, taken.resourceId);
    this.completeJob(entity, job);
  }

  private processTreatJob(entity: Entity, job: Extract<JobSnapshot, { kind: "treat" }>): void {
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (!carry || !work || !this.buildings || !this.citizens) {
      this.failJob(entity, job);
      return;
    }

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.fromTileX, job.fromTileY)) return;
      const taken =
        job.fromEndpoint === "stockpile"
          ? this.takeTreatmentHerbFromStockpile(job)
          : this.takeTreatmentHerbFromBuilding(job);
      if (!taken || !carry.take(taken.resourceId, taken.count)) {
        this.failJob(entity, job);
        return;
      }
      work.stage = "toDest";
      work.clearPathRequest();
    }

    const patient = this.citizens.getEntity(job.patientCitizenId);
    const patientIdentity = patient?.getComponent(Identity) ?? null;
    const patientNeeds = patient?.getComponent(Needs) ?? null;
    const patientPosition = patient?.getComponent(Position) ?? null;
    if (!patientIdentity || !patientNeeds || !patientPosition || !patientNeeds.sick) {
      this.failJob(entity, job);
      return;
    }

    if (!this.ensureAt(entity, patientPosition.tileX, patientPosition.tileY)) return;
    if (carry.resourceId !== job.resourceId || carry.count <= 0) {
      this.failJob(entity, job);
      return;
    }
    if (!applyTreatment(patientNeeds, this.getTick())) {
      this.failJob(entity, job);
      return;
    }
    recomputeHealthForCitizen(patientIdentity, patientNeeds);
    carry.clear();
    this.buildings.setStatus(job.buildingId, "treated " + patientIdentity.name);
    this.completeJob(entity, job);
  }

  private processBucketBrigadeJob(
    entity: Entity,
    job: Extract<JobSnapshot, { kind: "bucketBrigade" }>,
  ): void {
    const work = entity.getComponent(Work);
    if (!work || !this.fires) {
      this.failJob(entity, job);
      return;
    }
    if (!this.fires.get(job.fireId)) {
      this.completeJob(entity, job);
      return;
    }

    if (work.stage === "toSource") {
      if (!this.ensureAt(entity, job.sourceTileX, job.sourceTileY)) return;
      work.stage = "toDest";
      work.clearPathRequest();
    }

    if (work.stage === "toDest") {
      if (!this.ensureAt(entity, job.workTileX, job.workTileY)) return;
      const result = this.fires.applyBucket(job.fireId, this.getTick());
      if (result.extinguished) {
        if (result.extinguished.buildingId !== null && this.buildings) {
          const building = this.buildings.get(result.extinguished.buildingId);
          if (building && building.progress < 100) {
            this.buildings.setStatus(building.id, "fire damaged");
          } else if (building?.status === "burning") {
            this.buildings.setStatus(building.id, null);
          }
        }
        this.notifications?.emit({
          kind: "fire",
          eventKind: "fire",
          severity: "info",
          fireId: result.extinguished.id,
          tileX: result.extinguished.tileX,
          tileY: result.extinguished.tileY,
          tick: this.getTick(),
          message: fireOutMessage(result.extinguished),
        });
      }
      this.completeJob(entity, job);
    }
  }

  private takeTreatmentHerbFromStockpile(
    job: Extract<JobSnapshot, { kind: "treat" }>,
  ): { resourceId: string; count: number } | null {
    if (job.fromZoneId === null || job.fromSlotIndex === null) return null;
    const taken = this.stockpiles.take(job.fromZoneId, job.fromSlotIndex, 1);
    return taken?.resourceId === job.resourceId && taken.count === 1 ? taken : null;
  }

  private takeTreatmentHerbFromBuilding(
    job: Extract<JobSnapshot, { kind: "treat" }>,
  ): { resourceId: string; count: number } | null {
    if (!this.buildings || job.fromBuildingId === null) return null;
    const taken = this.buildings.takeInternal(job.fromBuildingId, job.resourceId, 1);
    return taken?.resourceId === job.resourceId && taken.count === 1 ? taken : null;
  }

  private completeForesterPlant(job: Extract<JobSnapshot, { kind: "workplaceWork" }>): boolean {
    if (job.plantTileX === null || job.plantTileY === null) return false;
    if (this.nodes.getAtTile(job.plantTileX, job.plantTileY)) return false;
    this.nodes.create({
      kind: "sapling",
      tileX: job.plantTileX,
      tileY: job.plantTileY,
      hits: 1,
      maxHits: 1,
      dropResource: RESOURCE_FIREWOOD,
      dropCount: 0,
      createdTick: this.getTick(),
      matureTick: this.getTick() + TICKS_PER_YEAR,
    });
    this.buildings?.setProductionProgress(job.buildingId, 0);
    this.buildings?.setStatus(job.buildingId, "sapling planted");
    return true;
  }

  private depleteFishStock(
    job: Extract<JobSnapshot, { kind: "workplaceWork" }>,
    outputCount: number,
  ): void {
    if (!this.fishStocks || !this.buildings || outputCount <= 0) return;
    const building = this.buildings.get(job.buildingId);
    if (!building) return;
    this.fishStocks.depleteAdjacent(building.footprintTiles, outputCount);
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
    this.recordDietConsumption(entity, taken.resourceId);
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

  private resolveToolState(
    entity: Entity,
    ownerJobId: number,
    requiresTool: boolean,
  ): ToolWorkState {
    if (!requiresTool) return "notRequired";
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    if (!identity || !position) return "missingTool";
    return resolveToolStateForWork(identity, position, {
      stockpiles: this.stockpiles,
      resourceCatalog: this.resourceCatalog,
      reservations: this.reservations,
      ownerJobId,
    });
  }

  private consumeToolUse(entity: Entity, toolState: ToolWorkState): void {
    if (toolState !== "equipped") return;
    const identity = entity.getComponent(Identity);
    if (identity) degradeToolUse(identity);
  }

  private recordDietConsumption(entity: Entity, resourceId: string): void {
    if (!this.households) return;
    const identity = entity.getComponent(Identity);
    if (!identity || identity.householdId === null) return;
    this.households.recordFoodConsumption(
      identity.householdId,
      this.getTick(),
      this.resourceCatalog.nutritionGroup(resourceId),
    );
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
    if (job.kind === "buildHaul")
      this.buildings?.cancelReservation(job.buildingId, job.reservationId);
    if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
      this.looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
      carry.clear();
    }
    this.jobs.fail(job.id);
    this.reservations.releaseOwner(job.id);
    work?.clear();
  }
}

function workTicksForCitizen(entity: Entity, baseTicks: number): number {
  const identity = entity.getComponent(Identity);
  const needs = entity.getComponent(Needs);
  const modifier = workYieldModifier(
    identity?.lifeStage ?? "adult",
    "notRequired",
    needs?.sick ?? false,
    needs?.happiness ?? null,
    identity?.educated ?? false,
  );
  if (modifier <= 0) return Math.max(1, Math.trunc(baseTicks));
  return Math.max(1, Math.ceil(Math.trunc(baseTicks) / modifier));
}

function recipeRequiresTool(
  recipe: Extract<JobSnapshot, { kind: "workplaceWork" }>["recipe"],
): boolean {
  return (
    recipe === "woodcutter" ||
    recipe === "fisher" ||
    recipe === "hunter" ||
    recipe === "cropHarvest" ||
    recipe === "sawmill" ||
    recipe === "smith"
  );
}

function recipeStatus(recipe: Extract<JobSnapshot, { kind: "workplaceWork" }>["recipe"]): string {
  switch (recipe) {
    case "sawmill":
      return "planks ready";
    case "smith":
    case "toolmaker":
      return "tools ready";
    case "tailor":
      return "clothing ready";
    case "brewer":
      return "ale ready";
    default:
      return "output ready";
  }
}

function scaledOutputCount(count: number, outputScale: number): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0 || outputScale <= 0) return 0;
  return Math.floor(normalized * outputScale);
}

function resourceLabel(resourceId: string): string {
  return resourceId.replace(/^resource\./, "").replace(/_/g, " ");
}
