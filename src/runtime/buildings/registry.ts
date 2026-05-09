import type { BuildingDef, RawMaterialFlag } from "../../engine/content/schema";
import type { NutritionGroup } from "../happiness/diet";
import {
  selectHouseholdPullSource,
  selectMarketSource,
  stockBreakdownForInventory,
} from "../households";
import type { LooseItemRegistry } from "../items";
import { createResourceCatalog, type ResourceCatalog } from "../resources";
import type { CostGrid } from "../world";
import type { StockpileRegistry, StockpileZoneSnapshot } from "../zones";
import { slotTile } from "../zones";
import type {
  BuildingCatalog,
  BuildingCostLine,
  BuildingRecipeDefinition,
  BuildingRotation,
} from "./catalog";
import { type BuildingState, constructionStateForProgress } from "./lifecycle";
import {
  createRepairDamagePlan,
  DEFAULT_MIN_REPAIR_PROGRESS,
  DEFAULT_REPAIR_LABOR_FRACTION,
  DEFAULT_REPAIR_MATERIAL_FRACTION,
} from "./repair";
import type { BuildingPlacementInput } from "./validation";
import { findDeliveryTile, placementFootprintTiles } from "./validation";

export const BUILDING_RESERVATION_STATUSES = ["reserved", "carried", "delivered"] as const;
export type BuildingReservationStatus = (typeof BUILDING_RESERVATION_STATUSES)[number];

export interface BuildingFootprintTile {
  readonly x: number;
  readonly y: number;
}

export interface BuildingCostSnapshot {
  readonly resourceId: string;
  readonly required: number;
  readonly delivered: number;
  readonly reserved: number;
  readonly missing: number;
}

export const BUILDING_CROP_PHASES = ["fallow", "planted", "growing", "harvestable"] as const;
export type BuildingCropPhase = (typeof BUILDING_CROP_PHASES)[number];

export interface BuildingInventorySnapshot {
  readonly resourceId: string;
  readonly count: number;
}

export interface BuildingRecipeLineSnapshot {
  readonly resourceId: string;
  readonly count: number;
}

export interface BuildingRecipeSnapshot {
  readonly recipeId: string;
  readonly inputs: readonly BuildingRecipeLineSnapshot[];
  readonly outputs: readonly BuildingRecipeLineSnapshot[];
  readonly workTicks: number;
  readonly professionId: string | null;
}

export interface BuildingStockBreakdownSnapshot {
  readonly category: string;
  readonly count: number;
}

export interface BuildingMaterialReservationSnapshot {
  readonly id: number;
  readonly buildingId: number;
  readonly resourceId: string;
  readonly sourceZoneId: number;
  readonly sourceSlotIndex: number;
  readonly sourceTileX: number;
  readonly sourceTileY: number;
  readonly status: BuildingReservationStatus;
}

export interface BuildingSnapshot {
  readonly id: number;
  readonly defId: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly rotation: BuildingRotation;
  readonly w: number;
  readonly h: number;
  readonly state: BuildingState;
  readonly progress: number;
  readonly laborDone: number;
  readonly laborRequired: number;
  readonly capacity: number;
  readonly occupants: number;
  readonly occupantIds: readonly number[];
  readonly householdId: number | null;
  readonly overcrowded: boolean;
  readonly workerCapacity: number;
  readonly assignedWorkers: number;
  readonly internalInventory: readonly BuildingInventorySnapshot[];
  readonly internalCapacity: number;
  readonly recipe: BuildingRecipeSnapshot | null;
  readonly stockBreakdown: readonly BuildingStockBreakdownSnapshot[];
  readonly fuelOnHand: number;
  readonly fuelCapacity: number;
  readonly productionProgress: number;
  readonly cropPhase: BuildingCropPhase | null;
  readonly radius: number;
  readonly cutWithinRadius: boolean;
  readonly status: string | null;
  readonly deliveryTileX: number;
  readonly deliveryTileY: number;
  readonly footprintTiles: readonly BuildingFootprintTile[];
  readonly buildCost: readonly BuildingCostSnapshot[];
  readonly reservations: readonly BuildingMaterialReservationSnapshot[];
}

export interface BuildHaulReservation {
  readonly reservationId: number;
  readonly buildingId: number;
  readonly resourceId: string;
  readonly sourceZoneId: number;
  readonly sourceSlotIndex: number;
  readonly sourceTileX: number;
  readonly sourceTileY: number;
  readonly deliveryTileX: number;
  readonly deliveryTileY: number;
}

export interface BuildingDemolishResult {
  readonly building: BuildingSnapshot;
  readonly footprintTiles: readonly BuildingFootprintTile[];
  readonly occupantIds: readonly number[];
  readonly refunds: readonly {
    readonly resourceId: string;
    readonly count: number;
    readonly tileX: number;
    readonly tileY: number;
  }[];
}

export interface BuildingFireDamageResult {
  readonly building: BuildingSnapshot | null;
  readonly destroyed: BuildingDemolishResult | null;
}

export interface BuildingRepairDamageInput {
  readonly severity: number;
  readonly status: string;
  readonly laborFraction?: number | undefined;
  readonly materialFraction?: number | undefined;
  readonly minimumProgress?: number | undefined;
}

export interface BuildingRepairDamageResult {
  readonly building: BuildingSnapshot | null;
  readonly destroyed: BuildingDemolishResult | null;
  readonly laborLost: number;
  readonly materialShortfall: number;
}

interface MutableBuildingCost {
  resourceId: string;
  required: number;
  delivered: number;
}

interface MutableBuildingReservation {
  id: number;
  buildingId: number;
  resourceId: string;
  sourceZoneId: number;
  sourceSlotIndex: number;
  sourceTileX: number;
  sourceTileY: number;
  status: BuildingReservationStatus;
}

interface MutableBuildingInventoryLine {
  resourceId: string;
  count: number;
}

interface MutableBuilding {
  id: number;
  definition: BuildingDef;
  x: number;
  y: number;
  rotation: BuildingRotation;
  w: number;
  h: number;
  state: BuildingState;
  progress: number;
  laborDone: number;
  laborRequired: number;
  capacity: number;
  occupantIds: number[];
  householdId: number | null;
  overcrowded: boolean;
  workerCapacity: number;
  assignedWorkers: number;
  internalInventory: MutableBuildingInventoryLine[];
  internalCapacity: number;
  fuelOnHand: number;
  fuelCapacity: number;
  productionProgress: number;
  cropPhase: BuildingCropPhase | null;
  radius: number;
  cutWithinRadius: boolean;
  status: string | null;
  deliveryTileX: number;
  deliveryTileY: number;
  footprintTiles: BuildingFootprintTile[];
  buildCost: MutableBuildingCost[];
  reservations: MutableBuildingReservation[];
  nextReservationId: number;
}

export class BuildingRegistry {
  private nextBuildingId = 1;
  private readonly buildingsById = new Map<number, MutableBuilding>();

  constructor(
    private readonly catalog: BuildingCatalog,
    private readonly resourceCatalog: ResourceCatalog = createResourceCatalog(),
  ) {}

  create(input: BuildingPlacementInput, costGrid: CostGrid): BuildingSnapshot | null {
    const definition = this.catalog.get(input.defId);
    if (!definition) return null;
    const deliveryTile = findDeliveryTile(input, this.catalog, costGrid);
    if (!deliveryTile) return null;
    const footprint = this.catalog.footprint(definition, input.rotation);
    const building: MutableBuilding = {
      id: this.nextBuildingId++,
      definition,
      x: Math.trunc(input.x),
      y: Math.trunc(input.y),
      rotation: input.rotation,
      w: footprint.w,
      h: footprint.h,
      state: "blueprint",
      progress: 0,
      laborDone: 0,
      laborRequired: this.catalog.laborTime(definition),
      capacity: this.catalog.capacity(definition),
      occupantIds: [],
      householdId: null,
      overcrowded: false,
      workerCapacity: this.catalog.workerCapacity(definition),
      assignedWorkers: Math.min(
        this.catalog.workerCapacity(definition),
        definition.work?.default ?? 0,
      ),
      internalInventory: [],
      internalCapacity: this.catalog.storageCapacity(definition),
      fuelOnHand: 0,
      fuelCapacity: definition.tags.includes("housing")
        ? this.catalog.storageCapacity(definition)
        : 0,
      productionProgress: 0,
      cropPhase: definition.tags.includes("crop-field") ? "fallow" : null,
      radius: radiusForDefinition(definition),
      cutWithinRadius: false,
      status: null,
      deliveryTileX: deliveryTile.x,
      deliveryTileY: deliveryTile.y,
      footprintTiles: [...placementFootprintTiles(input, this.catalog)],
      buildCost: toMutableCost(this.catalog.buildCost(definition)),
      reservations: [],
      nextReservationId: 1,
    };
    updateConstructionState(building);
    this.buildingsById.set(building.id, building);
    return this.snapshotBuilding(building);
  }

  get(buildingId: number): BuildingSnapshot | null {
    const building = this.buildingsById.get(buildingId);
    return building ? this.snapshotBuilding(building) : null;
  }

  getAtTile(tileX: number, tileY: number): BuildingSnapshot | null {
    for (const building of this.sortedMutableBuildings()) {
      if (building.footprintTiles.some((tile) => tile.x === tileX && tile.y === tileY)) {
        return this.snapshotBuilding(building);
      }
    }
    return null;
  }

  all(): BuildingSnapshot[] {
    return this.sortedMutableBuildings().map((building) => this.snapshotBuilding(building));
  }

  restore(buildings: readonly BuildingSnapshot[]): void {
    this.clear();
    let maxBuildingId = 0;
    for (const snapshot of [...buildings].sort((left, right) => left.id - right.id)) {
      const definition = this.catalog.get(snapshot.defId);
      if (!definition)
        throw new Error("building definition missing for saved building " + snapshot.defId);
      const reservations = snapshot.reservations.map((reservation) => ({ ...reservation }));
      const building: MutableBuilding = {
        id: snapshot.id,
        definition,
        x: snapshot.x,
        y: snapshot.y,
        rotation: snapshot.rotation,
        w: snapshot.w,
        h: snapshot.h,
        state: snapshot.state,
        progress: snapshot.progress,
        laborDone: snapshot.laborDone,
        laborRequired: snapshot.laborRequired,
        capacity: snapshot.capacity,
        occupantIds: [...snapshot.occupantIds].sort((left, right) => left - right),
        householdId: snapshot.householdId ?? null,
        overcrowded: snapshot.overcrowded ?? false,
        workerCapacity: snapshot.workerCapacity ?? this.catalog.workerCapacity(definition),
        assignedWorkers: Math.min(
          snapshot.assignedWorkers ?? definition.work?.default ?? 0,
          snapshot.workerCapacity ?? this.catalog.workerCapacity(definition),
        ),
        internalInventory: normalizeInventory(snapshot.internalInventory ?? []),
        internalCapacity: snapshot.internalCapacity ?? this.catalog.storageCapacity(definition),
        fuelOnHand: snapshot.fuelOnHand ?? 0,
        fuelCapacity: snapshot.fuelCapacity ?? (definition.tags.includes("housing") ? this.catalog.storageCapacity(definition) : 0),
        productionProgress: snapshot.productionProgress ?? 0,
        cropPhase: restoreCropPhase(snapshot.cropPhase),
        radius: snapshot.radius ?? radiusForDefinition(definition),
        cutWithinRadius: snapshot.cutWithinRadius ?? false,
        status: snapshot.status ?? null,
        deliveryTileX: snapshot.deliveryTileX,
        deliveryTileY: snapshot.deliveryTileY,
        footprintTiles: snapshot.footprintTiles.map((tile) => ({ ...tile })),
        buildCost: snapshot.buildCost.map((line) => ({
          resourceId: line.resourceId,
          required: line.required,
          delivered: line.delivered,
        })),
        reservations,
        nextReservationId:
          reservations.reduce((maxId, reservation) => Math.max(maxId, reservation.id), 0) + 1,
      };
      this.buildingsById.set(building.id, building);
      maxBuildingId = Math.max(maxBuildingId, building.id);
    }
    this.nextBuildingId = maxBuildingId + 1;
  }

  reserveAvailableMaterials(stockpiles: StockpileRegistry): void {
    for (const building of this.sortedMutableBuildings()) {
      if (building.state === "built") continue;
      for (const costLine of building.buildCost) {
        let needed = missingCount(building, costLine.resourceId);
        while (needed > 0) {
          const source = this.findSource(building, costLine.resourceId, stockpiles);
          if (!source) break;
          building.reservations.push({
            id: building.nextReservationId++,
            buildingId: building.id,
            resourceId: costLine.resourceId,
            sourceZoneId: source.zoneId,
            sourceSlotIndex: source.slotIndex,
            sourceTileX: source.tileX,
            sourceTileY: source.tileY,
            status: "reserved",
          });
          needed -= 1;
        }
      }
    }
  }

  availableBuildHaulReservations(): BuildHaulReservation[] {
    const reservations: BuildHaulReservation[] = [];
    for (const building of this.sortedMutableBuildings()) {
      if (building.state === "built") continue;
      for (const reservation of building.reservations) {
        if (reservation.status !== "reserved") continue;
        reservations.push({
          reservationId: reservation.id,
          buildingId: building.id,
          resourceId: reservation.resourceId,
          sourceZoneId: reservation.sourceZoneId,
          sourceSlotIndex: reservation.sourceSlotIndex,
          sourceTileX: reservation.sourceTileX,
          sourceTileY: reservation.sourceTileY,
          deliveryTileX: building.deliveryTileX,
          deliveryTileY: building.deliveryTileY,
        });
      }
    }
    return reservations.sort(
      (left, right) =>
        left.buildingId - right.buildingId || left.reservationId - right.reservationId,
    );
  }

  hasReservation(buildingId: number, reservationId: number): boolean {
    return this.findReservation(buildingId, reservationId) !== null;
  }

  claimReservation(buildingId: number, reservationId: number): boolean {
    const reservation = this.findReservation(buildingId, reservationId);
    if (!reservation || reservation.status !== "reserved") return false;
    reservation.status = "carried";
    return true;
  }

  cancelReservation(buildingId: number, reservationId: number): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.reservations = building.reservations.filter(
      (reservation) => reservation.id !== reservationId,
    );
  }

  deliverReservation(buildingId: number, reservationId: number): boolean {
    const building = this.buildingsById.get(buildingId);
    const reservation = this.findReservation(buildingId, reservationId);
    if (!building || !reservation || reservation.status !== "carried") return false;
    reservation.status = "delivered";
    const costLine = building.buildCost.find((line) => line.resourceId === reservation.resourceId);
    if (costLine) costLine.delivered = Math.min(costLine.required, costLine.delivered + 1);
    updateConstructionState(building);
    return true;
  }

  canLabor(buildingId: number): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state === "built") return false;
    if (building.laborRequired <= 0) return false;
    return building.laborDone < maxLaborDoneByDelivered(building);
  }

  addLabor(buildingId: number, ticks: number): BuildingSnapshot | null {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state === "built") return null;
    const maxLaborDone = maxLaborDoneByDelivered(building);
    if (building.laborRequired <= 0) {
      building.laborDone = 0;
      building.progress = 100;
      building.state = "built";
      return this.snapshotBuilding(building);
    }
    building.laborDone = Math.min(
      maxLaborDone,
      building.laborDone + Math.max(0, Math.trunc(ticks)),
    );
    updateConstructionState(building);
    return this.snapshotBuilding(building);
  }

  damageByFire(buildingId: number, amount: number): BuildingFireDamageResult | null {
    const building = this.buildingsById.get(buildingId);
    if (!building) return null;
    const damage = Math.max(1, Math.trunc(amount));
    const laborRequired = Math.max(1, building.laborRequired);
    if (building.laborRequired <= 0) {
      building.laborRequired = laborRequired;
      building.laborDone = Math.max(1, building.progress);
    }
    if (building.laborDone <= 0) building.laborDone = laborRequired;
    building.laborDone = Math.max(0, building.laborDone - damage);
    building.productionProgress = Math.max(0, building.productionProgress - damage);
    building.status = "burning";
    if (building.laborDone <= 0) {
      return { building: null, destroyed: this.removeBuilding(buildingId, false) };
    }
    updateConstructionState(building);
    return { building: this.snapshotBuilding(building), destroyed: null };
  }

  damageForRepair(
    buildingId: number,
    input: BuildingRepairDamageInput,
  ): BuildingRepairDamageResult | null {
    const building = this.buildingsById.get(buildingId);
    if (!building) return null;
    if (building.definition.tags.includes("road")) {
      building.status = input.status;
      return {
        building: this.snapshotBuilding(building),
        destroyed: null,
        laborLost: 0,
        materialShortfall: 0,
      };
    }

    if (building.laborRequired <= 0) {
      building.laborRequired = Math.max(1, this.catalog.laborTime(building.definition));
    }
    if (building.laborRequired <= 0) {
      building.status = input.status;
      return {
        building: this.snapshotBuilding(building),
        destroyed: null,
        laborLost: 0,
        materialShortfall: 0,
      };
    }

    if (building.buildCost.length === 0) {
      building.buildCost = toMutableCost(this.catalog.buildCost(building.definition));
      for (const costLine of building.buildCost) costLine.delivered = costLine.required;
    }
    for (const costLine of building.buildCost) {
      costLine.delivered = Math.min(costLine.required, Math.max(0, costLine.delivered));
    }
    if (building.state === "built") {
      building.laborDone = Math.max(building.laborDone, building.laborRequired);
      for (const costLine of building.buildCost) costLine.delivered = costLine.required;
    }

    const plan = createRepairDamagePlan({
      laborRequired: building.laborRequired,
      laborDone: building.laborDone,
      buildCost: snapshotBuilding(building, null, this.resourceCatalog).buildCost,
      severity: input.severity,
      laborFraction: input.laborFraction ?? DEFAULT_REPAIR_LABOR_FRACTION,
      materialFraction: input.materialFraction ?? DEFAULT_REPAIR_MATERIAL_FRACTION,
      minimumProgress: input.minimumProgress ?? DEFAULT_MIN_REPAIR_PROGRESS,
    });

    const previousLaborDone = building.laborDone;
    building.laborDone = Math.max(plan.minimumLaborDone, building.laborDone - plan.laborLoss);
    let materialShortfall = 0;
    for (const shortfall of plan.materialShortfalls) {
      const costLine = building.buildCost.find((line) => line.resourceId === shortfall.resourceId);
      if (!costLine) continue;
      const before = costLine.delivered;
      costLine.delivered = Math.max(0, costLine.delivered - shortfall.count);
      materialShortfall += before - costLine.delivered;
    }
    building.productionProgress = 0;
    building.status = input.status;
    updateConstructionState(building);
    return {
      building: this.snapshotBuilding(building),
      destroyed: null,
      laborLost: previousLaborDone - building.laborDone,
      materialShortfall,
    };
  }

  assignOccupant(buildingId: number, citizenId: number, allowOverCapacity = false): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built" || building.capacity <= 0) return false;
    if (building.occupantIds.includes(citizenId)) return true;
    if (!allowOverCapacity && building.occupantIds.length >= building.capacity) return false;
    building.occupantIds.push(citizenId);
    building.occupantIds.sort((left, right) => left - right);
    building.overcrowded = building.occupantIds.length > building.capacity;
    return true;
  }

  unassignOccupant(buildingId: number, citizenId: number): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.occupantIds = building.occupantIds.filter((occupantId) => occupantId !== citizenId);
    building.overcrowded = building.occupantIds.length > building.capacity;
  }

  setHouseholdId(buildingId: number, householdId: number | null): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.householdId = householdId;
  }

  setOvercrowded(buildingId: number, overcrowded: boolean): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.overcrowded = overcrowded;
  }

  firstAvailableHome(): BuildingSnapshot | null {
    for (const building of this.sortedMutableBuildings()) {
      if (building.state !== "built" || building.capacity <= 0) continue;
      if (building.occupantIds.length < building.capacity) return this.snapshotBuilding(building);
    }
    return null;
  }

  homeTile(buildingId: number): { x: number; y: number } | null {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built") return null;
    return { x: building.deliveryTileX, y: building.deliveryTileY };
  }


  setAssignedWorkers(buildingId: number, count: number): BuildingSnapshot | null {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.workerCapacity <= 0) return null;
    building.assignedWorkers = Math.min(
      building.workerCapacity,
      Math.max(0, Math.trunc(count)),
    );
    building.status = building.assignedWorkers > 0 ? building.status : null;
    return this.snapshotBuilding(building);
  }

  setStatus(buildingId: number, status: string | null): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.status = status;
  }

  setProductionProgress(buildingId: number, progress: number): void {
    const building = this.buildingsById.get(buildingId);
    if (!building) return;
    building.productionProgress = Math.min(100, Math.max(0, Math.trunc(progress)));
  }

  setCropPhase(buildingId: number, phase: BuildingCropPhase): void {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.cropPhase === null) return;
    building.cropPhase = phase;
  }

  hasTag(buildingId: number, tag: string): boolean {
    const building = this.buildingsById.get(buildingId);
    return Boolean(building?.definition.tags.includes(tag));
  }

  canStoreInternal(
    buildingId: number,
    resourceId: string,
    count: number,
    catalog: ResourceCatalog,
  ): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built" || count <= 0) return false;
    if (building.internalCapacity <= 0) return false;
    const flags = this.catalog.storageFlags(building.definition);
    if (flags.length > 0 && !catalog.hasAnyFlag(resourceId, flags as readonly RawMaterialFlag[])) return false;
    return internalLoad(building) + count <= building.internalCapacity;
  }

  storeInternal(
    buildingId: number,
    resourceId: string,
    count: number,
    catalog: ResourceCatalog,
  ): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || !this.canStoreInternal(buildingId, resourceId, count, catalog)) return false;
    const line = building.internalInventory.find((entry) => entry.resourceId === resourceId);
    if (line) line.count += count;
    else building.internalInventory.push({ resourceId, count });
    building.internalInventory = normalizeInventory(building.internalInventory);
    return true;
  }

  takeInternal(
    buildingId: number,
    resourceId: string,
    count: number,
  ): { resourceId: string; count: number } | null {
    const building = this.buildingsById.get(buildingId);
    if (!building || count <= 0) return null;
    const line = building.internalInventory.find((entry) => entry.resourceId === resourceId);
    if (!line || line.count <= 0) return null;
    const taken = Math.min(count, line.count);
    line.count -= taken;
    building.internalInventory = normalizeInventory(building.internalInventory);
    return { resourceId, count: taken };
  }

  internalCount(buildingId: number, resourceId: string): number {
    const building = this.buildingsById.get(buildingId);
    return building?.internalInventory.find((entry) => entry.resourceId === resourceId)?.count ?? 0;
  }

  countInternalResource(resourceId: string): number {
    let count = 0;
    for (const building of this.buildingsById.values()) {
      for (const line of building.internalInventory) {
        if (line.resourceId === resourceId) count += line.count;
      }
    }
    return count;
  }

  countInternalEdible(catalog: ResourceCatalog): number {
    let count = 0;
    for (const building of this.buildingsById.values()) {
      for (const line of building.internalInventory) {
        if (catalog.isEdible(line.resourceId)) count += line.count;
      }
    }
    return count;
  }

  countFuelOnHand(): number {
    let count = 0;
    for (const building of this.buildingsById.values()) count += building.fuelOnHand;
    return count;
  }

  addFuel(buildingId: number, count: number): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built" || building.fuelCapacity <= 0 || count <= 0) return false;
    if (building.fuelOnHand + count > building.fuelCapacity) return false;
    building.fuelOnHand += count;
    return true;
  }

  consumeHomeFuelForColdTick(): number {
    let consumed = 0;
    for (const building of this.sortedMutableBuildings()) {
      if (building.state !== "built" || building.fuelCapacity <= 0 || building.occupantIds.length === 0) continue;
      if (building.fuelOnHand <= 0) continue;
      building.fuelOnHand -= 1;
      consumed += 1;
    }
    return consumed;
  }

  homeHasHeat(buildingId: number): boolean {
    const building = this.buildingsById.get(buildingId);
    return Boolean(building && building.state === "built" && (building.fuelCapacity <= 0 || building.fuelOnHand > 0));
  }

  findHomeNeedingFuel(): { buildingId: number; tileX: number; tileY: number } | null {
    for (const building of this.sortedMutableBuildings()) {
      if (building.state !== "built" || building.fuelCapacity <= 0) continue;
      if (building.fuelOnHand >= building.fuelCapacity) continue;
      return { buildingId: building.id, tileX: building.deliveryTileX, tileY: building.deliveryTileY };
    }
    return null;
  }

  findInternalStorageDestination(
    resourceId: string,
    catalog: ResourceCatalog,
    origin: { readonly x: number; readonly y: number },
  ): { buildingId: number; tileX: number; tileY: number; distance: number } | null {
    let best: { buildingId: number; tileX: number; tileY: number; distance: number } | null = null;
    for (const building of this.sortedMutableBuildings()) {
      if (!building.definition.tags.includes("granary")) continue;
      if (!this.canStoreInternal(building.id, resourceId, 1, catalog)) continue;
      const distance = Math.abs(building.deliveryTileX - origin.x) + Math.abs(building.deliveryTileY - origin.y);
      if (!best || distance < best.distance || (distance === best.distance && building.id < best.buildingId)) {
        best = { buildingId: building.id, tileX: building.deliveryTileX, tileY: building.deliveryTileY, distance };
      }
    }
    return best;
  }

  findEdibleInternalSource(
    catalog: ResourceCatalog,
    origin: { readonly x: number; readonly y: number },
    preferredGroups: readonly NutritionGroup[] = [],
  ): { buildingId: number; resourceId: string; tileX: number; tileY: number; distance: number } | null {
    const source = selectHouseholdPullSource(this.all(), catalog, origin, "food", preferredGroups);
    return source
      ? {
          buildingId: source.buildingId,
          resourceId: source.resourceId,
          tileX: source.tileX,
          tileY: source.tileY,
          distance: source.distance,
        }
      : null;
  }

  findFuelInternalSource(
    catalog: ResourceCatalog,
    origin: { readonly x: number; readonly y: number },
  ): { buildingId: number; resourceId: string; tileX: number; tileY: number; distance: number } | null {
    const source = selectHouseholdPullSource(this.all(), catalog, origin, "fuel");
    return source
      ? {
          buildingId: source.buildingId,
          resourceId: source.resourceId,
          tileX: source.tileX,
          tileY: source.tileY,
          distance: source.distance,
        }
      : null;
  }

  findMarketDestination(
    resourceId: string,
    catalog: ResourceCatalog,
    origin: { readonly x: number; readonly y: number },
  ): { buildingId: number; tileX: number; tileY: number; distance: number } | null {
    let best: { buildingId: number; tileX: number; tileY: number; distance: number } | null = null;
    for (const market of this.all().filter((building) => building.defId === "building.market" && building.state === "built")) {
      const distance = Math.abs(market.deliveryTileX - origin.x) + Math.abs(market.deliveryTileY - origin.y);
      if (market.radius > 0 && distance > market.radius) continue;
      if (!this.canStoreInternal(market.id, resourceId, 1, catalog)) continue;
      if (!best || distance < best.distance || (distance === best.distance && market.id < best.buildingId)) {
        best = { buildingId: market.id, tileX: market.deliveryTileX, tileY: market.deliveryTileY, distance };
      }
    }
    return best;
  }

  findMarketSource(
    catalog: ResourceCatalog,
    origin: { readonly x: number; readonly y: number },
    category: "food" | "fuel",
  ): { buildingId: number; resourceId: string; tileX: number; tileY: number; distance: number } | null {
    const source = selectMarketSource(this.all(), catalog, origin, category);
    return source
      ? {
          buildingId: source.buildingId,
          resourceId: source.resourceId,
          tileX: source.tileX,
          tileY: source.tileY,
          distance: source.distance,
        }
      : null;
  }

  completeWoodcutterRecipe(buildingId: number, catalog: ResourceCatalog, outputCount = 4): boolean {
    const input = this.takeInternal(buildingId, "resource.log", 1);
    if (!input || input.count !== 1) return false;
    if (!this.storeInternal(buildingId, "resource.firewood", Math.max(1, Math.trunc(outputCount)), catalog)) {
      this.storeInternal(buildingId, input.resourceId, input.count, catalog);
      return false;
    }
    this.setProductionProgress(buildingId, 0);
    this.setStatus(buildingId, "firewood ready");
    return true;
  }

  canRunProductionRecipe(buildingId: number, catalog: ResourceCatalog): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built") return false;
    const recipe = this.catalog.recipe(building.definition);
    if (!recipe) return false;
    if (!hasRecipeInputs(building, recipe)) return false;
    return canStoreRecipeOutputs(this, building.id, recipe, catalog, 1);
  }

  completeProductionRecipe(
    buildingId: number,
    catalog: ResourceCatalog,
    outputScale: number,
    status: string,
  ): boolean {
    const building = this.buildingsById.get(buildingId);
    if (!building || building.state !== "built") return false;
    const recipe = this.catalog.recipe(building.definition);
    if (!recipe || !hasRecipeInputs(building, recipe)) return false;
    const scale = Math.max(0, outputScale);
    if (!canStoreRecipeOutputs(this, buildingId, recipe, catalog, scale)) return false;

    const consumed: { resourceId: string; count: number }[] = [];
    for (const input of recipe.inputs) {
      const taken = this.takeInternal(buildingId, input.resourceId, input.count);
      if (!taken || taken.count !== input.count) {
        for (const rollback of consumed) this.storeInternal(buildingId, rollback.resourceId, rollback.count, catalog);
        return false;
      }
      consumed.push(taken);
    }

    const stored: { resourceId: string; count: number }[] = [];
    for (const output of recipe.outputs) {
      const count = scaledOutputCount(output.count, scale);
      if (count <= 0) continue;
      if (!this.storeInternal(buildingId, output.resourceId, count, catalog)) {
        for (const rollback of stored) this.takeInternal(buildingId, rollback.resourceId, rollback.count);
        for (const rollback of consumed) this.storeInternal(buildingId, rollback.resourceId, rollback.count, catalog);
        return false;
      }
      stored.push({ resourceId: output.resourceId, count });
    }

    this.setProductionProgress(buildingId, 0);
    this.setStatus(buildingId, status);
    return true;
  }

  completeOutputRecipe(
    buildingId: number,
    resourceId: string,
    count: number,
    catalog: ResourceCatalog,
    status: string,
  ): boolean {
    if (!this.storeInternal(buildingId, resourceId, count, catalog)) return false;
    this.setProductionProgress(buildingId, 0);
    this.setStatus(buildingId, status);
    return true;
  }

  countSourceReservationsForZone(zoneId: number): number {
    let count = 0;
    for (const building of this.buildingsById.values()) {
      for (const reservation of building.reservations) {
        if (reservation.status === "reserved" && reservation.sourceZoneId === zoneId) count += 1;
      }
    }
    return count;
  }

  countSourceReservationsForSlot(zoneId: number, slotIndex: number, resourceId: string): number {
    let count = 0;
    for (const building of this.buildingsById.values()) {
      for (const reservation of building.reservations) {
        if (
          reservation.status === "reserved" &&
          reservation.sourceZoneId === zoneId &&
          reservation.sourceSlotIndex === slotIndex &&
          reservation.resourceId === resourceId
        ) {
          count += 1;
        }
      }
    }
    return count;
  }

  demolish(buildingId: number): BuildingDemolishResult | null {
    return this.removeBuilding(buildingId, true);
  }

  private removeBuilding(buildingId: number, includeRefunds: boolean): BuildingDemolishResult | null {
    const building = this.buildingsById.get(buildingId);
    if (!building) return null;
    const snapshot = this.snapshotBuilding(building);
    const refundTiles =
      building.footprintTiles.length > 0
        ? building.footprintTiles
        : [{ x: building.x, y: building.y }];
    const refunds: { resourceId: string; count: number; tileX: number; tileY: number }[] = [];
    let tileIndex = 0;
    if (includeRefunds) {
      for (const costLine of building.buildCost) {
        const refundCount = Math.floor(costLine.delivered / 2);
        for (let itemIndex = 0; itemIndex < refundCount; itemIndex++) {
          const tile = refundTiles[tileIndex % refundTiles.length] ?? {
            x: building.x,
            y: building.y,
          };
          refunds.push({ resourceId: costLine.resourceId, count: 1, tileX: tile.x, tileY: tile.y });
          tileIndex += 1;
        }
      }
    }
    this.buildingsById.delete(buildingId);
    return {
      building: snapshot,
      footprintTiles: snapshot.footprintTiles,
      occupantIds: snapshot.occupantIds,
      refunds,
    };
  }

  createRefunds(items: LooseItemRegistry, refunds: BuildingDemolishResult["refunds"]): void {
    for (const refund of refunds)
      items.create(refund.resourceId, refund.count, refund.tileX, refund.tileY);
  }

  clear(): void {
    this.nextBuildingId = 1;
    this.buildingsById.clear();
  }

  private findSource(
    building: MutableBuilding,
    resourceId: string,
    stockpiles: StockpileRegistry,
  ): { zoneId: number; slotIndex: number; tileX: number; tileY: number; distance: number } | null {
    let best: {
      zoneId: number;
      slotIndex: number;
      tileX: number;
      tileY: number;
      distance: number;
    } | null = null;
    for (const zone of stockpiles.all()) {
      for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex++) {
        const slot = zone.slots[slotIndex];
        if (!slot || slot.resourceId !== resourceId || slot.count <= 0) continue;
        const reserved = this.countSourceReservationsForSlot(zone.id, slotIndex, resourceId);
        if (slot.count - reserved <= 0) continue;
        const tile = slotTile(zone, slotIndex);
        const distance =
          Math.abs(tile.x - building.deliveryTileX) + Math.abs(tile.y - building.deliveryTileY);
        if (
          !best ||
          distance < best.distance ||
          (distance === best.distance &&
            (zone.id < best.zoneId || (zone.id === best.zoneId && slotIndex < best.slotIndex)))
        ) {
          best = { zoneId: zone.id, slotIndex, tileX: tile.x, tileY: tile.y, distance };
        }
      }
    }
    return best;
  }

  private findReservation(
    buildingId: number,
    reservationId: number,
  ): MutableBuildingReservation | null {
    const building = this.buildingsById.get(buildingId);
    return building?.reservations.find((reservation) => reservation.id === reservationId) ?? null;
  }

  private snapshotBuilding(building: MutableBuilding): BuildingSnapshot {
    return snapshotBuilding(
      building,
      this.catalog.recipe(building.definition),
      this.resourceCatalog,
    );
  }

  private sortedMutableBuildings(): MutableBuilding[] {
    return Array.from(this.buildingsById.values()).sort((left, right) => left.id - right.id);
  }
}

export function createBuildingRegistry(
  catalog: BuildingCatalog,
  resourceCatalog?: ResourceCatalog,
): BuildingRegistry {
  return new BuildingRegistry(catalog, resourceCatalog);
}

export function buildingDeliveredCount(building: BuildingSnapshot): number {
  return building.buildCost.reduce((total, costLine) => total + costLine.delivered, 0);
}

export function buildingRequiredCount(building: BuildingSnapshot): number {
  return building.buildCost.reduce((total, costLine) => total + costLine.required, 0);
}

function toMutableCost(cost: readonly BuildingCostLine[]): MutableBuildingCost[] {
  return cost.map((line) => ({ resourceId: line.resourceId, required: line.count, delivered: 0 }));
}

function missingCount(building: MutableBuilding, resourceId: string): number {
  const costLine = building.buildCost.find((line) => line.resourceId === resourceId);
  if (!costLine) return 0;
  const held = building.reservations.filter(
    (reservation) => reservation.resourceId === resourceId && reservation.status !== "delivered",
  ).length;
  return Math.max(0, costLine.required - costLine.delivered - held);
}

function maxLaborDoneByDelivered(building: MutableBuilding): number {
  const required = building.buildCost.reduce((total, costLine) => total + costLine.required, 0);
  if (required === 0) return building.laborRequired;
  const delivered = building.buildCost.reduce((total, costLine) => total + costLine.delivered, 0);
  return Math.floor((building.laborRequired * delivered) / required);
}

function updateConstructionState(building: MutableBuilding): void {
  if (building.laborRequired <= 0 && building.buildCost.every((line) => line.required === 0)) {
    building.progress = 100;
    building.state = "built";
    building.status = null;
    return;
  }
  building.progress =
    building.laborRequired <= 0
      ? 100
      : Math.floor((building.laborDone * 100) / building.laborRequired);
  building.state = constructionStateForProgress(building.progress);
  if (building.state === "built") building.status = null;
}

function snapshotBuilding(
  building: MutableBuilding,
  recipe: BuildingRecipeDefinition | null,
  resourceCatalog: ResourceCatalog,
): BuildingSnapshot {
  const reservations = building.reservations
    .map((reservation) => ({ ...reservation }))
    .sort((left, right) => left.id - right.id);
  const buildCost = building.buildCost
    .map((costLine) => {
      const reserved = reservations.filter(
        (reservation) =>
          reservation.resourceId === costLine.resourceId && reservation.status !== "delivered",
      ).length;
      return {
        resourceId: costLine.resourceId,
        required: costLine.required,
        delivered: costLine.delivered,
        reserved,
        missing: Math.max(0, costLine.required - costLine.delivered - reserved),
      };
    })
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId));
  return {
    id: building.id,
    defId: building.definition.id,
    name: building.definition.name,
    x: building.x,
    y: building.y,
    rotation: building.rotation,
    w: building.w,
    h: building.h,
    state: building.state,
    progress: building.progress,
    laborDone: building.laborDone,
    laborRequired: building.laborRequired,
    capacity: building.capacity,
    occupants: building.occupantIds.length,
    occupantIds: [...building.occupantIds],
    householdId: building.householdId,
    overcrowded: building.overcrowded || building.occupantIds.length > building.capacity,
    workerCapacity: building.workerCapacity,
    assignedWorkers: building.assignedWorkers,
    internalInventory: normalizeInventory(building.internalInventory),
    internalCapacity: building.internalCapacity,
    recipe: recipe ? snapshotRecipe(recipe) : null,
    stockBreakdown: stockBreakdownForInventory(
      normalizeInventory(building.internalInventory),
      resourceCatalog,
    ),
    fuelOnHand: building.fuelOnHand,
    fuelCapacity: building.fuelCapacity,
    productionProgress: building.productionProgress,
    cropPhase: building.cropPhase,
    radius: building.radius,
    cutWithinRadius: building.cutWithinRadius,
    status: building.status,
    deliveryTileX: building.deliveryTileX,
    deliveryTileY: building.deliveryTileY,
    footprintTiles: [...building.footprintTiles].sort(
      (left, right) => left.y - right.y || left.x - right.x,
    ),
    buildCost,
    reservations,
  };
}

export function stockpileSlotHasResource(
  stockpiles: StockpileRegistry,
  zoneId: number,
  slotIndex: number,
  resourceId: string,
): boolean {
  const slot = stockpiles.peekSlot(zoneId, slotIndex);
  return Boolean(slot && slot.resourceId === resourceId && slot.count > 0);
}

export function takeOneFromStockpile(
  stockpiles: StockpileRegistry,
  zoneId: number,
  slotIndex: number,
  resourceId: string,
  resourceCatalog: ResourceCatalog,
): boolean {
  const slot = stockpiles.peekSlot(zoneId, slotIndex);
  if (!slot || slot.resourceId !== resourceId || slot.count <= 0) return false;
  const taken = stockpiles.take(zoneId, slotIndex, 1);
  return Boolean(
    taken &&
    taken.resourceId === resourceId &&
    taken.count === 1 &&
    resourceCatalog.get(resourceId),
  );
}

export type { StockpileZoneSnapshot };

function normalizeInventory(
  lines: readonly BuildingInventorySnapshot[] | readonly MutableBuildingInventoryLine[],
): MutableBuildingInventoryLine[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!line || line.resourceId.length === 0 || line.count <= 0) continue;
    counts.set(line.resourceId, (counts.get(line.resourceId) ?? 0) + Math.trunc(line.count));
  }
  return Array.from(counts.entries())
    .map(([resourceId, count]) => ({ resourceId, count }))
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId));
}

function internalLoad(building: MutableBuilding): number {
  return building.internalInventory.reduce((total, line) => total + line.count, 0);
}

function radiusForDefinition(definition: BuildingDef): number {
  if (definition.serviceRadius !== undefined) return definition.serviceRadius;
  if (definition.tags.includes("forager")) return 12;
  if (definition.tags.includes("forester")) return 16;
  return 0;
}

function snapshotRecipe(recipe: BuildingRecipeDefinition): BuildingRecipeSnapshot {
  return {
    recipeId: recipe.recipeId,
    inputs: recipe.inputs.map((line) => ({ ...line })),
    outputs: recipe.outputs.map((line) => ({ ...line })),
    workTicks: recipe.workTicks,
    professionId: recipe.professionId,
  };
}

function hasRecipeInputs(building: MutableBuilding, recipe: BuildingRecipeDefinition): boolean {
  return recipe.inputs.every((line) => {
    const held = building.internalInventory.find((entry) => entry.resourceId === line.resourceId)?.count ?? 0;
    return held >= line.count;
  });
}

function canStoreRecipeOutputs(
  registry: BuildingRegistry,
  buildingId: number,
  recipe: BuildingRecipeDefinition,
  catalog: ResourceCatalog,
  outputScale: number,
): boolean {
  return recipe.outputs.every((line) => {
    const count = scaledOutputCount(line.count, outputScale);
    return count <= 0 || registry.canStoreInternal(buildingId, line.resourceId, count, catalog);
  });
}

function scaledOutputCount(count: number, outputScale: number): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0 || outputScale <= 0) return 0;
  return Math.floor(normalized * outputScale);
}

function restoreCropPhase(value: unknown): BuildingCropPhase | null {
  return BUILDING_CROP_PHASES.includes(value as BuildingCropPhase)
    ? (value as BuildingCropPhase)
    : null;
}
