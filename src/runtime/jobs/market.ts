import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { ProfessionDef } from "../../engine/content/schema";
import {
  type BuildingRegistry,
  type BuildingSnapshot,
  stockpileSlotHasResource,
} from "../buildings";
import { calendarFromTick } from "../calendar";
import { applyWeatherYield, type WeatherEventState } from "../calendar/weather-events";
import { Carry, Home } from "../citizens/components";
import { isNightTick } from "../citizens/home";
import { Identity } from "../citizens/identity";
import { Movement } from "../citizens/movement";
import { HUNGRY_THRESHOLD, Needs } from "../citizens/needs";
import { Position } from "../citizens/position";
import type { FireState } from "../disasters/fire";
import type { NutritionGroup } from "../happiness/diet";
import type { HouseholdRegistry } from "../households";
import type { LooseItemRegistry } from "../items";
import type { PathfindingService } from "../pathfinding";
import { isQuarantineEssentialJob } from "../policies/quarantine";
import type { ResourceCatalog } from "../resources";
import {
  RESOURCE_BERRY,
  RESOURCE_FIREWOOD,
  RESOURCE_FISH,
  RESOURCE_GRAIN,
  RESOURCE_HERBS,
  RESOURCE_LOG,
  RESOURCE_VENISON,
} from "../resources";
import {
  BUILDING_BLACKSMITH,
  BUILDING_BREWER,
  BUILDING_CROP_FIELD,
  BUILDING_FISHER,
  BUILDING_FORAGER,
  BUILDING_FORESTER,
  BUILDING_HEALER_HOUSE,
  BUILDING_HERBALIST_HUT,
  BUILDING_HUNTER,
  BUILDING_MARKET,
  BUILDING_SAWMILL,
  BUILDING_TAILOR,
  BUILDING_TOOLMAKER,
  BUILDING_WOODCUTTER,
} from "../survival";
import {
  applyFaunaYield,
  applyFertilityYield,
  applyFishStockYield,
  type BiomeMap,
  type CostGrid,
  type FishStockMap,
  nearestResourceNode,
  type ResourceNodeRegistry,
  type Terrain,
} from "../world";
import type { StockpileRegistry } from "../zones";
import { enqueueChopJob, enqueueGatherJob } from "./commands";
import {
  EMERGENCY_FIRE_PRIORITY,
  EMERGENCY_REPAIR_PRIORITY,
  EMERGENCY_TREATMENT_PRIORITY,
  isEmergencyJob,
} from "./priority";
import type { JobQueue } from "./queue";
import {
  buildingFuelReservationKey,
  buildingInventoryReservationKey,
  buildingLaborSlotReservationKey,
  buildingMaterialReservationKey,
  buildingWorkSlotReservationKey,
  createReservationLedger,
  looseItemReservationKey,
  nodeReservationKey,
  type ReservationLedger,
  slotReservationKey,
  treatmentPatientReservationKey,
} from "./reservations";
import { findAdjacentWorkTile } from "./targets";
import type { JobKind, JobSnapshot, WorkplaceRecipeKind } from "./types";
import { Work } from "./work";

export interface JobMarketSystemOptions {
  readonly jobs: JobQueue;
  readonly reservations: ReservationLedger;
  readonly nodes: ResourceNodeRegistry;
  readonly looseItems: LooseItemRegistry;
  readonly stockpiles: StockpileRegistry;
  readonly resourceCatalog: ResourceCatalog;
  readonly costGrid: CostGrid;
  readonly pathfinding?: PathfindingService | undefined;
  readonly biome?: BiomeMap;
  readonly fishStocks?: FishStockMap;
  readonly weather?: WeatherEventState;
  readonly fires?: FireState;
  readonly terrain?: Terrain;
  readonly getTick: () => number;
  readonly enableAutonomousStarterJobs?: boolean;
  readonly buildings?: BuildingRegistry;
  readonly households?: HouseholdRegistry;
  readonly professionDefs?: readonly ProfessionDef[];
  readonly canProduceResource?: (resourceId: string, count: number) => boolean;
  readonly isQuarantineActive?: () => boolean;
}

const BUILD_HAUL_PRIORITY = 80;
const LABOR_PRIORITY = 70;
const SURVIVAL_HAUL_PRIORITY = 68;
const MARKET_HAUL_PRIORITY = 69;
const SURVIVAL_WORK_PRIORITY = 58;
const TREATMENT_PRIORITY = EMERGENCY_TREATMENT_PRIORITY;
const FIRE_BUCKET_PRIORITY = EMERGENCY_FIRE_PRIORITY;
const HOME_FUEL_PRIORITY = 95;
const MAX_LABOR_SLOTS = 2;
const MAX_BUCKET_JOBS_PER_FIRE = 3;
const LABORER_PROFESSION_ID = "profession.laborer";
const FALLBACK_JOB_KINDS = new Set<JobKind>([
  "chop",
  "gather",
  "haul",
  "buildHaul",
  "labor",
  "buildingHaul",
  "bucketBrigade",
]);
const WORKPLACE_RECIPE_PROFESSIONS: Record<WorkplaceRecipeKind, string> = {
  cropHarvest: "profession.farmer",
  fisher: "profession.fisher",
  foresterPlant: "profession.forester",
  hunter: "profession.hunter",
  sawmill: "profession.woodcutter",
  smith: "profession.blacksmith",
  toolmaker: "profession.toolmaker",
  tailor: "profession.tailor",
  brewer: "profession.brewer",
  woodcutter: "profession.woodcutter",
};
const GATHERER_PROFESSION_ID = "profession.gatherer";
const HERBALIST_PROFESSION_ID = "profession.herbalist";
const HEALER_PROFESSION_ID = "profession.healer";

type ProfessionClaimPass = "profession" | "fallback";

export class JobMarketSystem extends EntitySystem {
  private readonly jobs: JobQueue;
  private readonly reservations: ReservationLedger;
  private readonly nodes: ResourceNodeRegistry;
  private readonly looseItems: LooseItemRegistry;
  private readonly stockpiles: StockpileRegistry;
  private readonly resourceCatalog: ResourceCatalog;
  private readonly costGrid: CostGrid;
  private readonly pathfinding: PathfindingService | null;
  private readonly biome: BiomeMap | null;
  private readonly fishStocks: FishStockMap | null;
  private readonly weather: WeatherEventState | null;
  private readonly fires: FireState | null;
  private readonly terrain: Terrain | null;
  private readonly getTick: () => number;
  private readonly enableAutonomousStarterJobs: boolean;
  private readonly buildings: BuildingRegistry | null;
  private readonly households: HouseholdRegistry | null;
  private readonly professionsById: ReadonlyMap<string, ProfessionDef>;
  private readonly canProduceResource: ((resourceId: string, count: number) => boolean) | null;
  private readonly isQuarantineActive: () => boolean;

  constructor(options: JobMarketSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Carry, Work, Needs));
    this.jobs = options.jobs;
    this.reservations = options.reservations;
    this.nodes = options.nodes;
    this.looseItems = options.looseItems;
    this.stockpiles = options.stockpiles;
    this.resourceCatalog = options.resourceCatalog;
    this.costGrid = options.costGrid;
    this.pathfinding = options.pathfinding ?? null;
    this.biome = options.biome ?? null;
    this.fishStocks = options.fishStocks ?? null;
    this.weather = options.weather ?? null;
    this.fires = options.fires ?? null;
    this.terrain = options.terrain ?? null;
    this.getTick = options.getTick;
    this.enableAutonomousStarterJobs = options.enableAutonomousStarterJobs ?? false;
    this.buildings = options.buildings ?? null;
    this.households = options.households ?? null;
    this.professionsById = new Map(
      options.professionDefs?.map((profession) => [profession.id, profession]) ?? [],
    );
    this.canProduceResource = options.canProduceResource ?? null;
    this.isQuarantineActive = options.isQuarantineActive ?? (() => false);
  }

  protected override process(entities: readonly Entity[]): void {
    const sortedEntities = sortCitizenEntities(entities);
    const quarantineActive = this.isQuarantineActive();
    this.buildings?.reserveAvailableMaterials(this.stockpiles);
    this.emitBucketBrigadeJobs(sortedEntities);
    if (quarantineActive) {
      this.emitQuarantineEssentialJobs(sortedEntities);
      this.retireStaleEmergencyJobs(sortedEntities);
      this.assignEmergencyJobs(sortedEntities, quarantineActive);
      this.preemptForEmergencyJobs(sortedEntities, quarantineActive);
      this.assignEmergencyJobs(sortedEntities, quarantineActive);
      this.assignJobs(sortedEntities, quarantineActive);
      return;
    }
    this.emitHaulJobs();
    this.emitBuildHaulJobs();
    this.emitLaborJobs();
    this.emitSurvivalJobs(sortedEntities);
    this.emitEatJobs(sortedEntities);
    if (this.enableAutonomousStarterJobs) this.emitStarterJobs(sortedEntities);
    this.retireStaleEmergencyJobs(sortedEntities);
    this.assignEmergencyJobs(sortedEntities, quarantineActive);
    this.preemptForEmergencyJobs(sortedEntities, quarantineActive);
    this.assignEmergencyJobs(sortedEntities, quarantineActive);
    this.assignJobs(sortedEntities, quarantineActive);
  }

  private emitQuarantineEssentialJobs(entities: readonly Entity[]): void {
    if (this.buildings) {
      this.emitHomeFuelJobs();
      this.emitTreatmentJobs(entities);
    }
    this.emitEatJobs(entities);
  }

  private emitHaulJobs(): void {
    for (const item of this.looseItems.all()) {
      if (this.jobs.hasActive((job) => job.kind === "haul" && job.looseItemId === item.id))
        continue;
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

  private emitBucketBrigadeJobs(entities: readonly Entity[]): void {
    if (!this.fires || !this.terrain) return;
    const origin = firstCitizenPosition(entities);
    if (!origin) return;
    for (const fire of this.fires.active()) {
      const active = this.jobs.active().filter(
        (job) => job.kind === "bucketBrigade" && job.fireId === fire.id,
      ).length;
      const targetJobs = Math.min(MAX_BUCKET_JOBS_PER_FIRE, Math.max(1, Math.ceil(fire.intensity / 3)));
      if (active >= targetJobs) continue;
      const water = this.fires.findNearestWaterAccess(this.terrain, this.costGrid, {
        x: fire.tileX,
        y: fire.tileY,
      });
      if (!water) continue;
      const workTile = findAdjacentWorkTile(
        this.costGrid,
        { x: fire.tileX, y: fire.tileY },
        origin,
      );
      if (!workTile) continue;
      for (let slot = active; slot < targetJobs; slot += 1) {
        this.jobs.enqueue({
          kind: "bucketBrigade",
          priority: FIRE_BUCKET_PRIORITY + fire.intensity,
          createdTick: this.getTick(),
          fireId: fire.id,
          waterTileX: water.waterTileX,
          waterTileY: water.waterTileY,
          sourceTileX: water.accessTileX,
          sourceTileY: water.accessTileY,
          fireTileX: fire.tileX,
          fireTileY: fire.tileY,
          workTileX: workTile.x,
          workTileY: workTile.y,
        });
      }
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
      const building = this.buildings.get(reservation.buildingId);
      this.jobs.enqueue({
        kind: "buildHaul",
        priority: repairJobPriority(building, BUILD_HAUL_PRIORITY),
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
            (job) =>
              job.kind === "labor" && job.buildingId === building.id && job.laborSlot === laborSlot,
          )
        ) {
          continue;
        }
        this.jobs.enqueue({
          kind: "labor",
          priority: repairJobPriority(building, LABOR_PRIORITY),
          createdTick: this.getTick(),
          buildingId: building.id,
          laborSlot,
          workTileX: building.deliveryTileX,
          workTileY: building.deliveryTileY,
        });
      }
    }
  }

  private emitSurvivalJobs(entities: readonly Entity[]): void {
    if (!this.buildings) return;
    this.emitHomeFuelJobs();
    this.emitRecipeInputJobs();
    this.emitMarketVendorJobs();
    this.emitBuildingOutputJobs();
    this.emitWoodcutterInputJobs();
    this.emitForagerJobs(entities);
    this.emitHerbalistJobs(entities);
    this.emitTreatmentJobs(entities);
    this.emitWorkplaceJobs();
  }

  private emitHomeFuelJobs(): void {
    if (!this.buildings) return;
    const temperatureC = calendarFromTick(this.getTick()).season === "Winter" ? 0 : 8;
    if (temperatureC > 4) return;
    const home = this.buildings.findHomeNeedingFuel();
    if (!home) return;
    if (
      this.jobs.hasActive(
        (job) =>
          job.kind === "buildingHaul" &&
          job.mode === "fuel" &&
          job.toBuildingId === home.buildingId,
      )
    )
      return;
    const marketSource = this.buildings.findMarketSource(
      this.resourceCatalog,
      { x: home.tileX, y: home.tileY },
      "fuel",
    );
    if (marketSource) {
      this.jobs.enqueue({
        kind: "buildingHaul",
        mode: "fuel",
        priority: HOME_FUEL_PRIORITY,
        createdTick: this.getTick(),
        resourceId: marketSource.resourceId,
        amount: 1,
        fromEndpoint: "building",
        fromZoneId: null,
        fromSlotIndex: null,
        fromBuildingId: marketSource.buildingId,
        fromTileX: marketSource.tileX,
        fromTileY: marketSource.tileY,
        toEndpoint: "homeFuel",
        toZoneId: null,
        toSlotIndex: null,
        toBuildingId: home.buildingId,
        toTileX: home.tileX,
        toTileY: home.tileY,
      });
      return;
    }
    const source = this.findStockpileResource(RESOURCE_FIREWOOD, { x: home.tileX, y: home.tileY });
    if (!source) return;
    this.jobs.enqueue({
      kind: "buildingHaul",
      mode: "fuel",
      priority: HOME_FUEL_PRIORITY,
      createdTick: this.getTick(),
      resourceId: RESOURCE_FIREWOOD,
      amount: 1,
      fromEndpoint: "stockpile",
      fromZoneId: source.zoneId,
      fromSlotIndex: source.slotIndex,
      fromBuildingId: null,
      fromTileX: source.tileX,
      fromTileY: source.tileY,
      toEndpoint: "homeFuel",
      toZoneId: null,
      toSlotIndex: null,
      toBuildingId: home.buildingId,
      toTileX: home.tileX,
      toTileY: home.tileY,
    });
  }

  private emitRecipeInputJobs(): void {
    if (!this.buildings) return;
    for (const building of this.buildings.all()) {
      if (building.state !== "built" || building.assignedWorkers <= 0 || !building.recipe) continue;
      if (this.activeWorkplaceJobs(building.id) > 0) continue;
      if (!this.canQueueRecipeOutputs(building, 1)) continue;
      for (const input of building.recipe.inputs) {
        const held = this.buildings.internalCount(building.id, input.resourceId);
        const inbound = this.activeInputAmount(building.id, input.resourceId);
        if (held + inbound >= input.count) continue;
        const source = this.findStockpileResource(input.resourceId, {
          x: building.deliveryTileX,
          y: building.deliveryTileY,
        });
        if (!source) {
          this.buildings.setStatus(
            building.id,
            "missing " + input.resourceId.replace("resource.", ""),
          );
          continue;
        }
        this.jobs.enqueue({
          kind: "buildingHaul",
          mode: "input",
          priority: SURVIVAL_HAUL_PRIORITY,
          createdTick: this.getTick(),
          resourceId: input.resourceId,
          amount: 1,
          fromEndpoint: "stockpile",
          fromZoneId: source.zoneId,
          fromSlotIndex: source.slotIndex,
          fromBuildingId: null,
          fromTileX: source.tileX,
          fromTileY: source.tileY,
          toEndpoint: "building",
          toZoneId: null,
          toSlotIndex: null,
          toBuildingId: building.id,
          toTileX: building.deliveryTileX,
          toTileY: building.deliveryTileY,
        });
      }
    }
  }

  private emitMarketVendorJobs(): void {
    if (!this.buildings) return;
    const markets = this.buildings
      .all()
      .filter(
        (building) =>
          building.defId === BUILDING_MARKET &&
          building.state === "built" &&
          building.assignedWorkers > 0,
      );
    for (const market of markets) {
      const active = this.jobs
        .active()
        .filter(
          (job) =>
            job.kind === "buildingHaul" && job.mode === "market" && job.toBuildingId === market.id,
        ).length;
      if (active >= market.assignedWorkers) continue;
      const candidate = this.findVendorHaulCandidate(
        market,
        this.preferredDietGroupsForMarket(market),
      );
      if (!candidate) continue;
      this.jobs.enqueue({
        kind: "buildingHaul",
        mode: "market",
        priority: MARKET_HAUL_PRIORITY,
        createdTick: this.getTick(),
        resourceId: candidate.resourceId,
        amount: 1,
        fromEndpoint: "building",
        fromZoneId: null,
        fromSlotIndex: null,
        fromBuildingId: candidate.fromBuildingId,
        fromTileX: candidate.fromTileX,
        fromTileY: candidate.fromTileY,
        toEndpoint: "building",
        toZoneId: null,
        toSlotIndex: null,
        toBuildingId: market.id,
        toTileX: market.deliveryTileX,
        toTileY: market.deliveryTileY,
      });
    }
  }

  private findVendorHaulCandidate(
    market: BuildingSnapshot,
    preferredGroups: readonly NutritionGroup[],
  ): {
    readonly fromBuildingId: number;
    readonly resourceId: string;
    readonly fromTileX: number;
    readonly fromTileY: number;
    readonly distance: number;
  } | null {
    if (!this.buildings) return null;
    let best: {
      fromBuildingId: number;
      resourceId: string;
      fromTileX: number;
      fromTileY: number;
      distance: number;
    } | null = null;
    let bestPreferred = false;
    const preferred = new Set(preferredGroups);
    for (const producer of this.buildings.all()) {
      if (
        producer.state !== "built" ||
        producer.id === market.id ||
        producer.defId === BUILDING_MARKET
      )
        continue;
      const distance =
        Math.abs(producer.deliveryTileX - market.deliveryTileX) +
        Math.abs(producer.deliveryTileY - market.deliveryTileY);
      if (market.radius > 0 && distance > market.radius) continue;
      for (const line of producer.internalInventory) {
        if (line.count <= 0) continue;
        if (!this.buildings.canStoreInternal(market.id, line.resourceId, 1, this.resourceCatalog))
          continue;
        if (
          this.jobs.hasActive(
            (job) =>
              job.kind === "buildingHaul" &&
              job.fromBuildingId === producer.id &&
              job.resourceId === line.resourceId,
          )
        )
          continue;
        const isPreferred = preferred.has(
          this.resourceCatalog.nutritionGroup(line.resourceId) as NutritionGroup,
        );
        if (
          !best ||
          (isPreferred && !bestPreferred) ||
          (isPreferred === bestPreferred &&
            (distance < best.distance ||
              (distance === best.distance &&
                (producer.id < best.fromBuildingId ||
                  (producer.id === best.fromBuildingId &&
                    line.resourceId.localeCompare(best.resourceId) < 0)))))
        ) {
          best = {
            fromBuildingId: producer.id,
            resourceId: line.resourceId,
            fromTileX: producer.deliveryTileX,
            fromTileY: producer.deliveryTileY,
            distance,
          };
          bestPreferred = isPreferred;
        }
      }
    }
    return best;
  }

  private preferredDietGroupsForMarket(market: BuildingSnapshot): readonly NutritionGroup[] {
    if (!this.buildings || !this.households) return [];
    const groups = new Set<NutritionGroup>();
    for (const building of this.buildings.all()) {
      if (building.householdId === null) continue;
      const homeDistance =
        Math.abs(building.deliveryTileX - market.deliveryTileX) +
        Math.abs(building.deliveryTileY - market.deliveryTileY);
      if (market.radius > 0 && homeDistance > market.radius) continue;
      for (const group of this.households.missingDietGroups(building.householdId, this.getTick())) {
        groups.add(group);
      }
    }
    return ["Protein", "Fruit", "Vegetable", "Grain"].filter((group): group is NutritionGroup =>
      groups.has(group as NutritionGroup),
    );
  }

  private emitBuildingOutputJobs(): void {
    if (!this.buildings) return;
    for (const building of this.buildings.all()) {
      if (
        building.state !== "built" ||
        building.defId === "building.granary" ||
        building.defId === BUILDING_MARKET
      )
        continue;
      for (const line of building.internalInventory) {
        if (line.count <= 0) continue;
        if (
          this.jobs.hasActive(
            (job) =>
              job.kind === "buildingHaul" &&
              job.fromBuildingId === building.id &&
              job.resourceId === line.resourceId,
          )
        )
          continue;
        const origin = { x: building.deliveryTileX, y: building.deliveryTileY };
        const granary = this.resourceCatalog.isEdible(line.resourceId)
          ? this.buildings.findInternalStorageDestination(
              line.resourceId,
              this.resourceCatalog,
              origin,
            )
          : null;
        if (granary && granary.buildingId !== building.id) {
          this.jobs.enqueue({
            kind: "buildingHaul",
            mode: "output",
            priority: SURVIVAL_HAUL_PRIORITY,
            createdTick: this.getTick(),
            resourceId: line.resourceId,
            amount: 1,
            fromEndpoint: "building",
            fromZoneId: null,
            fromSlotIndex: null,
            fromBuildingId: building.id,
            fromTileX: building.deliveryTileX,
            fromTileY: building.deliveryTileY,
            toEndpoint: "building",
            toZoneId: null,
            toSlotIndex: null,
            toBuildingId: granary.buildingId,
            toTileX: granary.tileX,
            toTileY: granary.tileY,
          });
          continue;
        }
        const slot = this.stockpiles.findStorageSlot(
          line.resourceId,
          this.resourceCatalog,
          (zoneId, slotIndex) =>
            this.reservations.isReserved(slotReservationKey(zoneId, slotIndex)),
          origin,
        );
        if (!slot) {
          this.buildings.setStatus(building.id, "storage blocked");
          continue;
        }
        this.jobs.enqueue({
          kind: "buildingHaul",
          mode: "output",
          priority: SURVIVAL_HAUL_PRIORITY,
          createdTick: this.getTick(),
          resourceId: line.resourceId,
          amount: 1,
          fromEndpoint: "building",
          fromZoneId: null,
          fromSlotIndex: null,
          fromBuildingId: building.id,
          fromTileX: building.deliveryTileX,
          fromTileY: building.deliveryTileY,
          toEndpoint: "stockpile",
          toZoneId: slot.zoneId,
          toSlotIndex: slot.slotIndex,
          toBuildingId: null,
          toTileX: slot.tileX,
          toTileY: slot.tileY,
        });
      }
    }
  }

  private emitWoodcutterInputJobs(): void {
    if (!this.buildings) return;
    for (const building of this.buildings.all()) {
      if (
        building.defId !== BUILDING_WOODCUTTER ||
        building.state !== "built" ||
        building.assignedWorkers <= 0
      )
        continue;
      if (!this.canQueueOutput(building, RESOURCE_FIREWOOD, 4)) continue;
      if (
        building.internalInventory.some(
          (line) => line.resourceId === RESOURCE_LOG && line.count > 0,
        )
      )
        continue;
      if (
        this.jobs.hasActive(
          (job) =>
            job.kind === "buildingHaul" &&
            job.mode === "input" &&
            job.toBuildingId === building.id &&
            job.resourceId === RESOURCE_LOG,
        )
      )
        continue;
      const source = this.findStockpileResource(RESOURCE_LOG, {
        x: building.deliveryTileX,
        y: building.deliveryTileY,
      });
      if (!source) {
        this.buildings.setStatus(building.id, "missing logs");
        continue;
      }
      this.jobs.enqueue({
        kind: "buildingHaul",
        mode: "input",
        priority: SURVIVAL_HAUL_PRIORITY,
        createdTick: this.getTick(),
        resourceId: RESOURCE_LOG,
        amount: 1,
        fromEndpoint: "stockpile",
        fromZoneId: source.zoneId,
        fromSlotIndex: source.slotIndex,
        fromBuildingId: null,
        fromTileX: source.tileX,
        fromTileY: source.tileY,
        toEndpoint: "building",
        toZoneId: null,
        toSlotIndex: null,
        toBuildingId: building.id,
        toTileX: building.deliveryTileX,
        toTileY: building.deliveryTileY,
      });
    }
  }

  private emitForagerJobs(entities: readonly Entity[]): void {
    if (!this.buildings) return;
    const season = calendarFromTick(this.getTick()).season;
    const baseOutputCount = season === "Winter" ? 0 : season === "Autumn" ? 1 : 2;
    if (baseOutputCount <= 0) return;
    const origin = firstCitizenPosition(entities);
    if (!origin) return;
    for (const building of this.buildings.all()) {
      if (
        building.defId !== BUILDING_FORAGER ||
        building.state !== "built" ||
        building.assignedWorkers <= 0
      )
        continue;
      const active = this.activeWorkplaceJobs(building.id);
      if (active >= building.assignedWorkers) continue;
      const bush = nearestResourceNode(
        this.nodes
          .byKind("berryBush")
          .filter(
            (node) =>
              !this.reservations.isReserved(nodeReservationKey(node.id)) &&
              distance(node.tileX, node.tileY, building.deliveryTileX, building.deliveryTileY) <=
                building.radius,
          ),
        { x: building.deliveryTileX, y: building.deliveryTileY },
      );
      if (!bush) {
        this.buildings.setStatus(building.id, "no berries in radius");
        continue;
      }
      const workTile = findAdjacentWorkTile(
        this.costGrid,
        { x: bush.tileX, y: bush.tileY },
        origin,
      );
      if (!workTile) continue;
      const fauna = this.biome ? this.biome.getFauna(bush.tileX, bush.tileY) : 5;
      const outputCount = applyFaunaYield(baseOutputCount, fauna);
      if (!this.canQueueOutput(building, RESOURCE_BERRY, outputCount)) continue;
      this.jobs.enqueue({
        kind: "buildingGather",
        priority: SURVIVAL_WORK_PRIORITY,
        createdTick: this.getTick(),
        buildingId: building.id,
        nodeId: bush.id,
        requiredProfessionId: GATHERER_PROFESSION_ID,
        workTileX: workTile.x,
        workTileY: workTile.y,
        toTileX: building.deliveryTileX,
        toTileY: building.deliveryTileY,
        outputResourceId: RESOURCE_BERRY,
        outputCount,
      });
    }
  }

  private emitHerbalistJobs(entities: readonly Entity[]): void {
    if (!this.buildings) return;
    const season = calendarFromTick(this.getTick()).season;
    const outputCount = season === "Winter" ? 0 : season === "Autumn" ? 1 : 2;
    if (outputCount <= 0) return;
    const origin = firstCitizenPosition(entities);
    if (!origin) return;
    for (const building of this.buildings.all()) {
      if (
        building.defId !== BUILDING_HERBALIST_HUT ||
        building.state !== "built" ||
        building.assignedWorkers <= 0
      )
        continue;
      if (!this.canQueueOutput(building, RESOURCE_HERBS, outputCount)) continue;
      const active = this.activeWorkplaceJobs(building.id);
      if (active >= building.assignedWorkers) continue;
      const herb = nearestResourceNode(
        this.nodes
          .byKind("herb")
          .filter(
            (node) =>
              !this.reservations.isReserved(nodeReservationKey(node.id)) &&
              distance(node.tileX, node.tileY, building.deliveryTileX, building.deliveryTileY) <=
                building.radius,
          ),
        { x: building.deliveryTileX, y: building.deliveryTileY },
      );
      if (!herb) {
        this.buildings.setStatus(building.id, "no herbs in radius");
        continue;
      }
      const workTile = findAdjacentWorkTile(
        this.costGrid,
        { x: herb.tileX, y: herb.tileY },
        origin,
      );
      if (!workTile) continue;
      this.jobs.enqueue({
        kind: "buildingGather",
        priority: SURVIVAL_WORK_PRIORITY,
        createdTick: this.getTick(),
        buildingId: building.id,
        nodeId: herb.id,
        requiredProfessionId: HERBALIST_PROFESSION_ID,
        workTileX: workTile.x,
        workTileY: workTile.y,
        toTileX: building.deliveryTileX,
        toTileY: building.deliveryTileY,
        outputResourceId: RESOURCE_HERBS,
        outputCount,
      });
    }
  }

  private emitTreatmentJobs(entities: readonly Entity[]): void {
    if (!this.buildings) return;
    const patients = sickPatientCandidates(entities);
    if (patients.length === 0) return;
    for (const building of this.buildings.all()) {
      if (
        building.defId !== BUILDING_HEALER_HOUSE ||
        building.state !== "built" ||
        building.assignedWorkers <= 0
      )
        continue;
      const active = this.activeTreatmentJobs(building.id);
      if (active >= building.assignedWorkers) continue;
      const patient = nearestUntreatedPatient(patients, building, this.jobs.active());
      if (!patient) continue;
      const source = this.findStockpileResource(RESOURCE_HERBS, {
        x: building.deliveryTileX,
        y: building.deliveryTileY,
      });
      if (!source) {
        this.buildings.setStatus(building.id, "missing herbs");
        continue;
      }
      this.jobs.enqueue({
        kind: "treat",
        priority: TREATMENT_PRIORITY,
        createdTick: this.getTick(),
        buildingId: building.id,
        patientCitizenId: patient.citizenId,
        resourceId: RESOURCE_HERBS,
        fromEndpoint: "stockpile",
        fromZoneId: source.zoneId,
        fromSlotIndex: source.slotIndex,
        fromBuildingId: null,
        fromTileX: source.tileX,
        fromTileY: source.tileY,
        toTileX: patient.tileX,
        toTileY: patient.tileY,
      });
    }
  }

  private emitWorkplaceJobs(): void {
    if (!this.buildings) return;
    for (const building of this.buildings.all()) {
      if (building.state !== "built" || building.assignedWorkers <= 0) continue;
      const active = this.activeWorkplaceJobs(building.id);
      if (active >= building.assignedWorkers) continue;
      if (building.defId === BUILDING_WOODCUTTER) this.emitWoodcutterWork(building, active);
      else if (building.defId === BUILDING_FISHER) this.emitFisherWork(building, active);
      else if (building.defId === BUILDING_FORESTER) this.emitForesterWork(building, active);
      else if (building.defId === BUILDING_HUNTER) this.emitHunterWork(building, active);
      else if (building.defId === BUILDING_CROP_FIELD) this.emitCropWork(building, active);
      else if (building.defId === BUILDING_SAWMILL)
        this.emitProductionRecipeWork(building, active, "sawmill");
      else if (building.defId === BUILDING_BLACKSMITH)
        this.emitProductionRecipeWork(building, active, "smith");
      else if (building.defId === BUILDING_TOOLMAKER)
        this.emitProductionRecipeWork(building, active, "toolmaker");
      else if (building.defId === BUILDING_TAILOR)
        this.emitProductionRecipeWork(building, active, "tailor");
      else if (building.defId === BUILDING_BREWER)
        this.emitProductionRecipeWork(building, active, "brewer");
    }
  }

  private emitWoodcutterWork(building: BuildingSnapshot, active: number): void {
    if (!this.buildings) return;
    if (active >= building.assignedWorkers) return;
    if (this.buildings.internalCount(building.id, RESOURCE_LOG) <= 0) return;
    if (!this.buildings.canStoreInternal(building.id, RESOURCE_FIREWOOD, 4, this.resourceCatalog))
      return;
    if (!this.canQueueOutput(building, RESOURCE_FIREWOOD, 4)) return;
    this.enqueueWorkplaceWork(building, active, "woodcutter", 30, RESOURCE_FIREWOOD, 4);
  }

  private emitFisherWork(building: BuildingSnapshot, active: number): void {
    if (!this.buildings) return;
    if (this.weather?.isFishingBlocked(this.getTick())) {
      this.buildings.setStatus(building.id, "storm: fishing halted");
      return;
    }
    const season = calendarFromTick(this.getTick()).season;
    const baseOutputCount = season === "Winter" ? 1 : 3;
    const fishStock = this.fishStocks?.findAdjacentCluster(building.footprintTiles) ?? null;
    const outputCount = fishStock
      ? applyFishStockYield(baseOutputCount, fishStock.stock)
      : baseOutputCount;
    if (outputCount <= 0) {
      this.buildings.setStatus(building.id, "fish stock depleted");
      return;
    }
    if (
      !this.buildings.canStoreInternal(
        building.id,
        RESOURCE_FISH,
        outputCount,
        this.resourceCatalog,
      )
    )
      return;
    if (!this.canQueueOutput(building, RESOURCE_FISH, outputCount)) return;
    this.enqueueWorkplaceWork(building, active, "fisher", 60, RESOURCE_FISH, outputCount);
  }

  private emitHunterWork(building: BuildingSnapshot, active: number): void {
    if (!this.buildings) return;
    const season = calendarFromTick(this.getTick()).season;
    const baseOutputCount = season === "Winter" ? 1 : 2;
    const fauna = this.biome
      ? this.biome.averageFaunaInRadius(
          building.deliveryTileX,
          building.deliveryTileY,
          building.radius,
        )
      : 5;
    const outputCount = applyFaunaYield(baseOutputCount, fauna);
    if (
      !this.buildings.canStoreInternal(
        building.id,
        RESOURCE_VENISON,
        outputCount,
        this.resourceCatalog,
      )
    )
      return;
    if (!this.canQueueOutput(building, RESOURCE_VENISON, outputCount)) return;
    this.enqueueWorkplaceWork(building, active, "hunter", 70, RESOURCE_VENISON, outputCount);
  }

  private emitForesterWork(building: BuildingSnapshot, active: number): void {
    const plantTile = this.findForesterPlantTile(building);
    if (!plantTile) return;
    this.enqueueWorkplaceWork(building, active, "foresterPlant", 20, null, 0, plantTile);
  }

  private emitCropWork(building: BuildingSnapshot, active: number): void {
    if (!this.buildings || building.cropPhase !== "harvestable") return;
    const tileCount = building.footprintTiles.length;
    const month = calendarFromTick(this.getTick()).month;
    const baseOutputCount = Math.max(1, Math.floor(tileCount * 5 * (month >= 9 ? 0.5 : 1)));
    const fertility = this.biome ? this.biome.averageFertility(building.footprintTiles) : 5;
    const outputCount = applyWeatherYield(
      applyFertilityYield(baseOutputCount, fertility),
      this.weather?.cropYieldModifier(building.id, this.getTick()) ?? 1,
    );
    if (
      !this.buildings.canStoreInternal(
        building.id,
        RESOURCE_GRAIN,
        outputCount,
        this.resourceCatalog,
      )
    )
      return;
    if (!this.canQueueOutput(building, RESOURCE_GRAIN, outputCount)) return;
    this.enqueueWorkplaceWork(building, active, "cropHarvest", 80, RESOURCE_GRAIN, outputCount);
  }

  private emitProductionRecipeWork(
    building: BuildingSnapshot,
    active: number,
    recipe: "sawmill" | "smith" | "toolmaker" | "tailor" | "brewer",
  ): void {
    if (!this.buildings || !building.recipe) return;
    if (!this.buildings.canRunProductionRecipe(building.id, this.resourceCatalog)) return;
    if (!this.canQueueRecipeOutputs(building, 1)) return;
    const output = building.recipe.outputs[0] ?? null;
    this.enqueueWorkplaceWork(
      building,
      active,
      recipe,
      building.recipe.workTicks,
      output?.resourceId ?? null,
      output?.count ?? 0,
    );
  }

  private enqueueWorkplaceWork(
    building: BuildingSnapshot,
    active: number,
    recipe: WorkplaceRecipeKind,
    workTicks: number,
    outputResourceId: string | null,
    outputCount: number,
    plantTile: { readonly x: number; readonly y: number } | null = null,
  ): void {
    const workSlot = active;
    if (
      this.jobs.hasActive(
        (job) =>
          job.kind === "workplaceWork" &&
          job.buildingId === building.id &&
          job.workSlot === workSlot,
      )
    )
      return;
    this.jobs.enqueue({
      kind: "workplaceWork",
      priority: SURVIVAL_WORK_PRIORITY,
      createdTick: this.getTick(),
      buildingId: building.id,
      workSlot,
      recipe,
      workTileX: plantTile?.x ?? building.deliveryTileX,
      workTileY: plantTile?.y ?? building.deliveryTileY,
      outputResourceId,
      outputCount,
      plantTileX: plantTile?.x ?? null,
      plantTileY: plantTile?.y ?? null,
      workTicks,
    });
  }

  private canQueueRecipeOutputs(building: BuildingSnapshot, outputScale: number): boolean {
    if (!building.recipe) return true;
    return building.recipe.outputs.every((output) => {
      const count = scaledOutputCount(output.count, outputScale);
      return this.canQueueOutput(building, output.resourceId, count);
    });
  }

  private canQueueOutput(
    building: BuildingSnapshot,
    resourceId: string | null,
    count: number,
  ): boolean {
    if (!resourceId || count <= 0 || !this.canProduceResource) return true;
    if (this.canProduceResource(resourceId, count)) return true;
    this.buildings?.setStatus(building.id, "at limit: " + resourceLabel(resourceId));
    return false;
  }

  private activeWorkplaceJobs(buildingId: number): number {
    return this.jobs.active().filter((job) => {
      if (job.kind === "workplaceWork" || job.kind === "buildingGather")
        return job.buildingId === buildingId;
      return false;
    }).length;
  }

  private activeTreatmentJobs(buildingId: number): number {
    return this.jobs.active().filter((job) => job.kind === "treat" && job.buildingId === buildingId)
      .length;
  }

  private activeInputAmount(buildingId: number, resourceId: string): number {
    return this.jobs.active().reduce((sum, job) => {
      if (
        job.kind === "buildingHaul" &&
        job.mode === "input" &&
        job.toBuildingId === buildingId &&
        job.resourceId === resourceId
      ) {
        return sum + job.amount;
      }
      return sum;
    }, 0);
  }

  private findStockpileResource(
    resourceId: string,
    origin: { readonly x: number; readonly y: number },
  ): { zoneId: number; slotIndex: number; tileX: number; tileY: number; distance: number } | null {
    let best: {
      zoneId: number;
      slotIndex: number;
      tileX: number;
      tileY: number;
      distance: number;
    } | null = null;
    for (const zone of this.stockpiles.all()) {
      for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex++) {
        const slot = zone.slots[slotIndex];
        if (!slot || slot.resourceId !== resourceId || slot.count <= 0) continue;
        if (this.reservations.isReserved(slotReservationKey(zone.id, slotIndex))) continue;
        const tileX = zone.x + (slotIndex % zone.w);
        const tileY = zone.y + Math.trunc(slotIndex / zone.w);
        const slotDistance = Math.abs(tileX - origin.x) + Math.abs(tileY - origin.y);
        if (
          !best ||
          slotDistance < best.distance ||
          (slotDistance === best.distance &&
            (zone.id < best.zoneId || (zone.id === best.zoneId && slotIndex < best.slotIndex)))
        ) {
          best = { zoneId: zone.id, slotIndex, tileX, tileY, distance: slotDistance };
        }
      }
    }
    return best;
  }

  private findForesterPlantTile(building: BuildingSnapshot): { x: number; y: number } | null {
    const candidates: { x: number; y: number; order: number }[] = [];
    let order = 0;
    for (let offsetY = -building.radius; offsetY <= building.radius; offsetY++) {
      for (let offsetX = -building.radius; offsetX <= building.radius; offsetX++) {
        const tileX = building.deliveryTileX + offsetX;
        const tileY = building.deliveryTileY + offsetY;
        if (Math.abs(offsetX) + Math.abs(offsetY) > building.radius) continue;
        if (!this.costGrid.isWalkable(tileX, tileY)) continue;
        if (this.nodes.getAtTile(tileX, tileY)) continue;
        if (this.stockpiles.atTile(tileX, tileY)) continue;
        if (this.buildings?.getAtTile(tileX, tileY)) continue;
        candidates.push({ x: tileX, y: tileY, order });
        order += 1;
      }
    }
    if (candidates.length === 0) return null;
    const start = (building.id + this.getTick()) % candidates.length;
    candidates.sort(
      (left, right) =>
        ((left.order - start + candidates.length) % candidates.length) -
        ((right.order - start + candidates.length) % candidates.length),
    );
    const chosen = candidates[0];
    return chosen ? { x: chosen.x, y: chosen.y } : null;
  }

  private emitEatJobs(entities: readonly Entity[]): void {
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const position = entity.getComponent(Position);
      const home = entity.getComponent(Home);
      if (
        !identity ||
        identity.lifeStage === "dead" ||
        !needs ||
        !position ||
        needs.hunger < HUNGRY_THRESHOLD
      )
        continue;
      if (
        this.jobs.hasActive(
          (job) =>
            (job.kind === "eat" || job.kind === "eatFromBuilding") &&
            job.citizenId === identity.citizenId,
        )
      ) {
        continue;
      }
      const homeTile =
        home?.homeId === null || home?.homeId === undefined
          ? null
          : this.buildings?.homeTile(home.homeId);
      const pullOrigin = homeTile ?? { x: position.tileX, y: position.tileY };
      const preferredGroups =
        identity.householdId === null || !this.households
          ? []
          : this.households.missingDietGroups(identity.householdId, this.getTick());
      const buildingFood = this.buildings?.findEdibleInternalSource(
        this.resourceCatalog,
        pullOrigin,
        preferredGroups,
      );
      if (buildingFood) {
        this.jobs.enqueue({
          kind: "eatFromBuilding",
          priority: 101,
          createdTick: this.getTick(),
          citizenId: identity.citizenId,
          buildingId: buildingFood.buildingId,
          resourceId: buildingFood.resourceId,
          fromTileX: buildingFood.tileX,
          fromTileY: buildingFood.tileY,
        });
        continue;
      }
      const slot = this.stockpiles.findEdibleSlot(
        this.resourceCatalog,
        (zoneId, slotIndex) => this.reservations.isReserved(slotReservationKey(zoneId, slotIndex)),
        pullOrigin,
        preferredGroups,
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

    const storedLogs =
      this.stockpiles.countResource(RESOURCE_LOG) + this.looseItems.countResource(RESOURCE_LOG);
    if (
      storedLogs === 0 &&
      !this.jobs.hasActive((job) => job.kind === "chop" || job.kind === "haul")
    ) {
      const tree = nearestResourceNode(
        this.nodes
          .byKind("tree")
          .filter((node) => !this.reservations.isReserved(nodeReservationKey(node.id))),
        origin,
      );
      if (tree)
        enqueueChopJob(this.jobs, this.nodes, this.costGrid, tree.id, origin, this.getTick(), 35);
    }

    const storedFood = this.stockpiles.countEdible(this.resourceCatalog);
    const looseFood = this.looseItems
      .all()
      .filter((item) => this.resourceCatalog.isEdible(item.resourceId)).length;
    if (
      storedFood + looseFood === 0 &&
      !this.jobs.hasActive(
        (job) =>
          job.kind === "gather" || (job.kind === "haul" && job.resourceId === RESOURCE_BERRY),
      )
    ) {
      const bush = nearestResourceNode(
        this.nodes
          .byKind("berryBush")
          .filter((node) => !this.reservations.isReserved(nodeReservationKey(node.id))),
        origin,
      );
      if (bush)
        enqueueGatherJob(this.jobs, this.nodes, this.costGrid, bush.id, origin, this.getTick(), 45);
    }
  }

  private assignEmergencyJobs(entities: readonly Entity[], quarantineActive = false): void {
    this.assignJobsMatching(entities, quarantineActive, isEmergencyJob, { allowNight: true });
  }

  private assignJobs(entities: readonly Entity[], quarantineActive = false): void {
    this.assignJobsMatching(entities, quarantineActive, () => true, { allowNight: false });
  }

  private assignJobsMatching(
    entities: readonly Entity[],
    quarantineActive: boolean,
    jobFilter: (job: JobSnapshot) => boolean,
    options: { readonly allowNight: boolean },
  ): void {
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      const movement = entity.getComponent(Movement);
      const carry = entity.getComponent(Carry);
      const home = entity.getComponent(Home);
      const work = entity.getComponent(Work);
      if (!identity || identity.lifeStage === "dead" || !movement || !carry || !work) continue;
      if (identity.lifeStage === "child") continue;
      if (work.currentJobId !== null || movement.state !== "idle") continue;
      if (!options.allowNight && home?.homeId !== null && isNightTick(this.getTick())) continue;

      for (const pass of claimPasses(identity.professionId)) {
        let assigned = false;
        for (const job of this.jobs.pending()) {
          if (!jobFilter(job)) continue;
          assigned = this.tryClaimJob(entity, job, pass, quarantineActive);
          if (assigned) break;
        }
        if (assigned) break;
      }
    }
  }

  private tryClaimJob(
    entity: Entity,
    job: JobSnapshot,
    pass: ProfessionClaimPass,
    quarantineActive: boolean,
  ): boolean {
    const identity = entity.getComponent(Identity);
    const carry = entity.getComponent(Carry);
    if (!identity || !carry) return false;
    if (quarantineActive && !isQuarantineEssentialJob(job)) return false;
    if (!this.canClaim(job, identity.citizenId, carry)) return false;
    if (!canClaimJobForProfession(job, identity.professionId, this.professionsById, pass))
      return false;
    if (!this.reserveJob(job)) return false;
    const claimed = this.jobs.claim(job.id, identity.citizenId);
    if (!claimed) {
      this.reservations.releaseOwner(job.id);
      return false;
    }
    entity.getComponent(Work)?.assign(claimed.id, initialStage(claimed));
    return true;
  }

  private preemptForEmergencyJobs(
    entities: readonly Entity[],
    quarantineActive: boolean,
  ): void {
    const preemptedCitizens = new Set<number>();
    for (const emergencyJob of this.jobs.pending().filter(isEmergencyJob)) {
      for (const entity of entities) {
        const identity = entity.getComponent(Identity);
        if (!identity || preemptedCitizens.has(identity.citizenId)) continue;
        if (!this.canPreemptForEmergencyJob(entity, emergencyJob, quarantineActive)) continue;
        const work = entity.getComponent(Work);
        const currentJob = work?.currentJobId === null ? null : this.jobs.get(work?.currentJobId ?? 0);
        if (!currentJob) continue;
        this.abortJobForEmergency(entity, currentJob);
        preemptedCitizens.add(identity.citizenId);
        for (const pass of claimPasses(identity.professionId)) {
          if (this.tryClaimJob(entity, emergencyJob, pass, quarantineActive)) {
            break;
          }
        }
        break;
      }
    }
  }

  private canPreemptForEmergencyJob(
    entity: Entity,
    emergencyJob: JobSnapshot,
    quarantineActive: boolean,
  ): boolean {
    if (!isEmergencyJob(emergencyJob)) return false;
    if (quarantineActive && !isQuarantineEssentialJob(emergencyJob)) return false;
    const identity = entity.getComponent(Identity);
    const work = entity.getComponent(Work);
    if (!identity || identity.lifeStage === "dead" || identity.lifeStage === "child" || !work)
      return false;
    if (work.currentJobId === null) return false;
    const currentJob = this.jobs.get(work.currentJobId);
    if (!currentJob || isEmergencyJob(currentJob)) return false;
    const emptyCarry = new Carry();
    if (!this.canClaim(emergencyJob, identity.citizenId, emptyCarry)) return false;
    return claimPasses(identity.professionId).some((pass) =>
      canClaimJobForProfession(emergencyJob, identity.professionId, this.professionsById, pass),
    );
  }

  private abortJobForEmergency(entity: Entity, job: JobSnapshot): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const movement = entity.getComponent(Movement);
    const carry = entity.getComponent(Carry);
    const work = entity.getComponent(Work);
    if (job.kind === "buildHaul")
      this.buildings?.cancelReservation(job.buildingId, job.reservationId);
    if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
      this.looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
      carry.clear();
    }
    if (identity) this.pathfinding?.clearCitizen(identity.citizenId);
    if (movement && position) {
      movement.clearPath();
      movement.state = "idle";
      movement.targetTileX = position.tileX;
      movement.targetTileY = position.tileY;
      movement.stuckCount = 0;
      movement.ticksAtLastTile = 0;
    }
    this.jobs.fail(job.id);
    this.reservations.releaseOwner(job.id);
    work?.clear();
  }

  private retireStaleEmergencyJobs(entities: readonly Entity[]): void {
    for (const job of this.jobs.active()) {
      if (job.status !== "pending" || !isEmergencyJob(job)) continue;
      if (!this.isStaleEmergencyJob(job, entities)) continue;
      this.jobs.fail(job.id);
      this.reservations.releaseOwner(job.id);
    }
  }

  private isStaleEmergencyJob(job: JobSnapshot, entities: readonly Entity[]): boolean {
    if (job.kind === "bucketBrigade") return !this.fires?.get(job.fireId);
    if (job.kind === "treat") {
      return !this.isTreatmentStillNeeded(job, entities) || !this.canClaim(job, 0, new Carry());
    }
    if (job.kind === "buildHaul" || job.kind === "labor") {
      return !this.isRepairJobStillNeeded(job) || !this.canClaim(job, 0, new Carry());
    }
    return false;
  }

  private isTreatmentStillNeeded(
    job: Extract<JobSnapshot, { kind: "treat" }>,
    entities: readonly Entity[],
  ): boolean {
    return entities.some((entity) => {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      return (
        identity?.citizenId === job.patientCitizenId &&
        identity.lifeStage !== "dead" &&
        needs?.sick === true
      );
    });
  }

  private isRepairJobStillNeeded(job: Extract<JobSnapshot, { kind: "buildHaul" | "labor" }>): boolean {
    if (!this.buildings) return false;
    const building = this.buildings.get(job.buildingId);
    return Boolean(building && isEmergencyRepairBuilding(building));
  }

  private canClaim(job: JobSnapshot, citizenId: number, carry: Carry): boolean {
    if ((job.kind === "eat" || job.kind === "eatFromBuilding") && job.citizenId !== citizenId)
      return false;
    if (
      (job.kind === "haul" ||
        job.kind === "eat" ||
        job.kind === "eatFromBuilding" ||
        job.kind === "buildHaul" ||
        job.kind === "buildingHaul" ||
        job.kind === "treat" ||
        job.kind === "bucketBrigade") &&
      !carry.isEmpty()
    )
      return false;
    if (job.kind === "chop" || job.kind === "gather") return this.nodes.get(job.nodeId) !== null;
    if (job.kind === "haul") return this.looseItems.get(job.looseItemId) !== null;
    if (job.kind === "buildHaul") {
      return Boolean(
        this.buildings?.hasReservation(job.buildingId, job.reservationId) &&
        stockpileSlotHasResource(this.stockpiles, job.zoneId, job.slotIndex, job.resourceId),
      );
    }
    if (job.kind === "labor") return Boolean(this.buildings?.canLabor(job.buildingId));
    if (job.kind === "buildingHaul") {
      if (!this.buildings) return false;
      if (job.fromEndpoint === "stockpile") {
        if (job.fromZoneId === null || job.fromSlotIndex === null) return false;
        if (
          !stockpileSlotHasResource(
            this.stockpiles,
            job.fromZoneId,
            job.fromSlotIndex,
            job.resourceId,
          )
        )
          return false;
      } else if (
        job.fromBuildingId === null ||
        this.buildings.internalCount(job.fromBuildingId, job.resourceId) <= 0
      ) {
        return false;
      }
      if (job.toEndpoint === "stockpile") {
        return job.toZoneId !== null && job.toSlotIndex !== null;
      }
      if (job.toEndpoint === "homeFuel") return job.toBuildingId !== null;
      return (
        job.toBuildingId !== null &&
        this.buildings.canStoreInternal(
          job.toBuildingId,
          job.resourceId,
          job.amount,
          this.resourceCatalog,
        )
      );
    }
    if (job.kind === "workplaceWork") return Boolean(this.buildings?.get(job.buildingId));
    if (job.kind === "buildingGather")
      return Boolean(this.buildings?.get(job.buildingId) && this.nodes.get(job.nodeId));
    if (job.kind === "treat") {
      if (!this.buildings?.get(job.buildingId)) return false;
      if (job.fromEndpoint === "stockpile") {
        return Boolean(
          job.fromZoneId !== null &&
          job.fromSlotIndex !== null &&
          stockpileSlotHasResource(
            this.stockpiles,
            job.fromZoneId,
            job.fromSlotIndex,
            job.resourceId,
          ),
        );
      }
      return Boolean(
        job.fromBuildingId !== null &&
        this.buildings.internalCount(job.fromBuildingId, job.resourceId) > 0,
      );
    }
    if (job.kind === "bucketBrigade") return Boolean(this.fires?.get(job.fireId));
    if (job.kind === "eatFromBuilding") {
      return Boolean(this.buildings?.internalCount(job.buildingId, job.resourceId));
    }
    if (job.kind === "eat") {
      const slot = this.stockpiles.peekSlot(job.zoneId, job.slotIndex);
      return Boolean(
        slot?.resourceId && slot.count > 0 && this.resourceCatalog.isEdible(slot.resourceId),
      );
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
      ok =
        reserve(looseItemReservationKey(job.looseItemId)) &&
        reserve(slotReservationKey(job.zoneId, job.slotIndex));
    } else if (job.kind === "buildHaul") {
      ok = reserve(buildingMaterialReservationKey(job.buildingId, job.reservationId));
    } else if (job.kind === "labor") {
      ok = reserve(buildingLaborSlotReservationKey(job.buildingId, job.laborSlot));
    } else if (job.kind === "buildingHaul") {
      ok = true;
      if (
        job.fromEndpoint === "stockpile" &&
        job.fromZoneId !== null &&
        job.fromSlotIndex !== null
      ) {
        ok = ok && reserve(slotReservationKey(job.fromZoneId, job.fromSlotIndex));
      }
      if (job.fromEndpoint === "building" && job.fromBuildingId !== null) {
        ok = ok && reserve(buildingInventoryReservationKey(job.fromBuildingId, job.resourceId));
      }
      if (job.toEndpoint === "stockpile" && job.toZoneId !== null && job.toSlotIndex !== null) {
        ok = ok && reserve(slotReservationKey(job.toZoneId, job.toSlotIndex));
      }
      if (job.toEndpoint === "building" && job.toBuildingId !== null) {
        ok = ok && reserve(buildingInventoryReservationKey(job.toBuildingId, job.resourceId));
      }
      if (job.toEndpoint === "homeFuel" && job.toBuildingId !== null) {
        ok = ok && reserve(buildingFuelReservationKey(job.toBuildingId));
      }
    } else if (job.kind === "workplaceWork") {
      ok = reserve(buildingWorkSlotReservationKey(job.buildingId, job.workSlot));
    } else if (job.kind === "buildingGather") {
      ok =
        reserve(nodeReservationKey(job.nodeId)) &&
        reserve(buildingInventoryReservationKey(job.buildingId, job.outputResourceId));
    } else if (job.kind === "treat") {
      ok = reserve(treatmentPatientReservationKey(job.patientCitizenId));
      if (
        job.fromEndpoint === "stockpile" &&
        job.fromZoneId !== null &&
        job.fromSlotIndex !== null
      ) {
        ok = ok && reserve(slotReservationKey(job.fromZoneId, job.fromSlotIndex));
      }
      if (job.fromEndpoint === "building" && job.fromBuildingId !== null) {
        ok = ok && reserve(buildingInventoryReservationKey(job.fromBuildingId, job.resourceId));
      }
    } else if (job.kind === "bucketBrigade") {
      ok = true;
    } else if (job.kind === "eatFromBuilding") {
      ok = reserve(buildingInventoryReservationKey(job.buildingId, job.resourceId));
    } else {
      ok = reserve(slotReservationKey(job.zoneId, job.slotIndex));
    }

    if (!ok) {
      for (const key of reservedKeys) this.reservations.release(key, job.id);
    }
    return ok;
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

function repairJobPriority(building: BuildingSnapshot | null, fallbackPriority: number): number {
  return building && isEmergencyRepairBuilding(building)
    ? EMERGENCY_REPAIR_PRIORITY
    : fallbackPriority;
}

function isEmergencyRepairBuilding(building: Pick<BuildingSnapshot, "status">): boolean {
  const status = building.status?.toLowerCase() ?? "";
  return status.includes("damaged");
}

export function canClaimJobForProfession(
  job: JobSnapshot,
  professionId: string | null,
  professionsById: ReadonlyMap<string, ProfessionDef>,
  pass: ProfessionClaimPass,
): boolean {
  if (professionsById.size === 0) return true;
  if (job.kind === "eat" || job.kind === "eatFromBuilding") return true;

  const normalizedProfessionId = professionId ?? LABORER_PROFESSION_ID;
  const profession = professionsById.get(normalizedProfessionId);
  const requiredProfessionId = requiredProfessionForJob(job);
  if (requiredProfessionId !== null) {
    if (pass === "profession") return normalizedProfessionId === requiredProfessionId;
    return isEmergencyJob(job) && isDefaultEmergencyResponder(profession, normalizedProfessionId);
  }

  if (pass === "profession") {
    return professionHasJob(profession, job.kind);
  }

  if (isEmergencyJob(job) && isDefaultEmergencyResponder(profession, normalizedProfessionId)) {
    return true;
  }

  if (!canFallbackToLaborer(profession, normalizedProfessionId)) {
    return false;
  }

  const laborer = professionsById.get(LABORER_PROFESSION_ID);
  return laborer ? professionHasJob(laborer, job.kind) : FALLBACK_JOB_KINDS.has(job.kind);
}

function claimPasses(professionId: string | null): readonly ProfessionClaimPass[] {
  if (professionId === null || professionId === LABORER_PROFESSION_ID) return ["fallback"];
  return ["profession", "fallback"];
}

function canFallbackToLaborer(
  profession: ProfessionDef | undefined,
  professionId: string,
): boolean {
  if (professionId === LABORER_PROFESSION_ID) return true;
  return profession?.fallbackToLaborer ?? true;
}

function isDefaultEmergencyResponder(
  profession: ProfessionDef | undefined,
  professionId: string,
): boolean {
  if (profession?.requiredAge === "child") return false;
  return canFallbackToLaborer(profession, professionId);
}

function professionHasJob(profession: ProfessionDef | undefined, kind: JobKind): boolean {
  return profession?.jobs.includes(kind) ?? false;
}

function requiredProfessionForJob(job: JobSnapshot): string | null {
  if (job.kind === "workplaceWork") return WORKPLACE_RECIPE_PROFESSIONS[job.recipe];
  if (job.kind === "buildingGather") return job.requiredProfessionId ?? GATHERER_PROFESSION_ID;
  if (job.kind === "buildingHaul" && job.mode === "market") return "profession.vendor";
  if (job.kind === "treat") return HEALER_PROFESSION_ID;
  return null;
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
    case "eatFromBuilding":
      return "toFood";
    case "buildingHaul":
      return "toSource";
    case "buildingGather":
      return "toNode";
    case "workplaceWork":
    case "labor":
      return "toDest";
    case "treat":
    case "bucketBrigade":
      return "toSource";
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

function sickPatientCandidates(
  entities: readonly Entity[],
): readonly { readonly citizenId: number; readonly tileX: number; readonly tileY: number }[] {
  return entities
    .map((entity) => {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const position = entity.getComponent(Position);
      if (!identity || !needs?.sick || !position || identity.lifeStage === "dead") return null;
      return { citizenId: identity.citizenId, tileX: position.tileX, tileY: position.tileY };
    })
    .filter(
      (
        patient,
      ): patient is {
        readonly citizenId: number;
        readonly tileX: number;
        readonly tileY: number;
      } => patient !== null,
    )
    .sort((left, right) => left.citizenId - right.citizenId);
}

function nearestUntreatedPatient(
  patients: readonly {
    readonly citizenId: number;
    readonly tileX: number;
    readonly tileY: number;
  }[],
  building: BuildingSnapshot,
  activeJobs: readonly JobSnapshot[],
): { readonly citizenId: number; readonly tileX: number; readonly tileY: number } | null {
  const activePatientIds = new Set(
    activeJobs.filter((job) => job.kind === "treat").map((job) => job.patientCitizenId),
  );
  let best: { citizenId: number; tileX: number; tileY: number; distance: number } | null = null;
  for (const patient of patients) {
    if (activePatientIds.has(patient.citizenId)) continue;
    const patientDistance = distance(
      patient.tileX,
      patient.tileY,
      building.deliveryTileX,
      building.deliveryTileY,
    );
    if (
      !best ||
      patientDistance < best.distance ||
      (patientDistance === best.distance && patient.citizenId < best.citizenId)
    ) {
      best = { ...patient, distance: patientDistance };
    }
  }
  return best ? { citizenId: best.citizenId, tileX: best.tileX, tileY: best.tileY } : null;
}

function distance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}
