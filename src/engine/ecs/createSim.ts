import {
  type BuildingPlacementInput,
  type BuildingPlacementValidation,
  type BuildingSnapshot,
  createBuildingCatalog,
  createBuildingRegistry,
  validateBuildingPlacement,
} from "../../runtime/buildings";
import { calendarFromTick, type CalendarSnapshot } from "../../runtime/calendar";
import {
  Carry,
  type CitizenNotification,
  type CitizenRenderSnapshot,
  citizenSnapshotFromEntity,
  createCitizenRegistry,
  Home,
  HomeSystem,
  Identity,
  Movement,
  movementStateFromByte,
  MovementSystem,
  NeedsSystem,
  NotificationCenter,
  Position,
  spawnCitizen,
  spawnInitialCitizens,
} from "../../runtime/citizens";
import { createLooseItemRegistry, type LooseItemSnapshot } from "../../runtime/items";
import { Work, WORK_STAGES } from "../../runtime/jobs";
import {
  createJobQueue,
  createReservationLedger,
  enqueueChopJob,
  enqueueGatherJob,
  JobMarketSystem,
  type JobSnapshot,
  type ReservationLedger,
  type ReservationSnapshot,
  WorkSystem,
} from "../../runtime/jobs";
import {
  createPathfindingService,
  type PathfindingDiagnostics,
  type PathfindingService,
  PathfindingSystem,
} from "../../runtime/pathfinding";
import type { SimCommand, TileCoord } from "../../runtime/protocol";
import { createResourceCatalog } from "../../runtime/resources";
import {
  COST_IMPASSABLE,
  COST_ROAD,
  createResourceNodeRegistry,
  createWorld,
  environmentFromTick,
  type EnvironmentSnapshot,
  formatTemperatureC,
  type ResourceNodeSnapshot,
  temperatureAtTick,
  terrainCost,
  tileHeatAtTick,
  type World,
} from "../../runtime/world";
import {
  createStockpileRegistry,
  type StockpileCreateInput,
  type StockpileZoneSnapshot,
} from "../../runtime/zones";
import { TICK_DURATION_S } from "../clock";
import type { ContentBundle, RawMaterialFlag } from "../content/schema";
import {
  type SimSnapshot,
  type SnapshotRuntimeState,
  type SnapshotState,
  takeSnapshot,
} from "../snapshot";
import { installCore, type InstalledCore } from "./core";
import {
  createPhaseTrace,
  FirstPhaseSystem,
  FourthPhaseSystem,
  PHASE_FIRST,
  PHASE_FOURTH,
  PHASE_SECOND,
  PHASE_THIRD,
  type PhaseTrace,
  SecondPhaseSystem,
  ThirdPhaseSystem,
} from "./systems";

export interface Sim {
  tickOnce(): void;
  getTick(): number;
  getTrace(): PhaseTrace;
  getWorld(): World;
  getContentVersion(): string;
  getCalendar(): CalendarSnapshot;
  getEnvironment(): EnvironmentSnapshot;
  getTileHeat(tileX: number, tileY: number): number;
  getCitizens(): CitizenRenderSnapshot[];
  getCitizen(citizenId: number): CitizenRenderSnapshot | null;
  getCitizenAtTile(tileX: number, tileY: number): CitizenRenderSnapshot | null;
  commandGoto(citizenId: number, target: TileCoord): boolean;
  commandGotoMany(citizenIds: readonly number[], target: TileCoord): number;
  applyCommand(command: SimCommand): boolean;
  getResourceNodes(): ResourceNodeSnapshot[];
  getResourceNode(nodeId: number): ResourceNodeSnapshot | null;
  getResourceNodeAtTile(tileX: number, tileY: number): ResourceNodeSnapshot | null;
  getLooseItems(): LooseItemSnapshot[];
  getLooseItemsAtTile(tileX: number, tileY: number): LooseItemSnapshot[];
  getStockpiles(): StockpileZoneSnapshot[];
  getStockpileAtTile(tileX: number, tileY: number): StockpileZoneSnapshot | null;
  getBuildings(): BuildingSnapshot[];
  getBuilding(buildingId: number): BuildingSnapshot | null;
  getBuildingAtTile(tileX: number, tileY: number): BuildingSnapshot | null;
  validateBuildingPlacement(input: BuildingPlacementInput): BuildingPlacementValidation;
  getJobs(): JobSnapshot[];
  getReservations(): ReservationSnapshot[];
  commandEnqueueChop(nodeId: number): boolean;
  commandEnqueueGather(nodeId: number): boolean;
  commandCreateStockpile(input: StockpileCreateInput): boolean;
  commandDeleteStockpile(zoneId: number): boolean;
  commandSetStockpileFlags(zoneId: number, acceptFlags: readonly RawMaterialFlag[]): boolean;
  commandPlaceBuilding(input: BuildingPlacementInput): boolean;
  commandDemolishBuilding(buildingId: number): boolean;
  getPathfindingDiagnostics(): PathfindingDiagnostics;
  getLatestNotification(): CitizenNotification | null;
  takeSnapshot(): SimSnapshot;
  dispose(): void;
}

export interface SimOptions {
  seed?: bigint;
  contentVersion?: string;
  contentBundle?: ContentBundle;
  width?: number;
  height?: number;
  trace?: PhaseTrace;
  citizenCount?: number;
  autonomousJobs?: boolean;
  defaultStockpile?: boolean;
  snapshot?: SnapshotState;
}

const DEFAULT_SEED = 0n;
const DEFAULT_CONTENT_VERSION = "base@0.0.0";
const DEFAULT_CITIZEN_COUNT = 5;

export function createSim(options: SimOptions = {}): Sim {
  const trace = options.trace ?? createPhaseTrace();
  const initialSnapshot = options.snapshot;
  const seed = initialSnapshot?.seed ?? options.seed ?? DEFAULT_SEED;
  const contentVersion =
    initialSnapshot?.contentVersion ?? options.contentVersion ?? DEFAULT_CONTENT_VERSION;
  const world = createWorld({
    seed,
    ...(initialSnapshot?.width !== undefined
      ? { width: initialSnapshot.width }
      : options.width !== undefined
        ? { width: options.width }
        : {}),
    ...(initialSnapshot?.height !== undefined
      ? { height: initialSnapshot.height }
      : options.height !== undefined
        ? { height: options.height }
        : {}),
    ...(initialSnapshot ? { terrainCells: initialSnapshot.terrain } : {}),
  });

  const installed: InstalledCore = installCore();
  const citizens = createCitizenRegistry();
  const notifications = new NotificationCenter();
  const pathfinding = createPathfindingService(world.costGrid);
  const resourceCatalog = createResourceCatalog(options.contentBundle);
  const buildingCatalog = createBuildingCatalog(options.contentBundle);
  const buildings = createBuildingRegistry(buildingCatalog);
  const resourceNodes = createResourceNodeRegistry(world);
  const looseItems = createLooseItemRegistry();
  const stockpiles = createStockpileRegistry(world.terrain.width, world.terrain.height);
  const jobs = createJobQueue();
  const reservations: ReservationLedger = createReservationLedger();
  const autonomousJobs =
    options.autonomousJobs ??
    Boolean(options.contentBundle && options.contentBundle.resources.length > 0);
  const shouldCreateDefaultStockpile = options.defaultStockpile ?? autonomousJobs;
  let tick = initialSnapshot?.tick ?? 0;
  let coldWarningEmitted = initialSnapshot?.runtime.environment?.coldWarningEmitted ?? false;
  let disposed = false;

  if (initialSnapshot) {
    restoreSimState({
      snapshot: initialSnapshot,
      scene: installed.scene,
      citizens,
      world,
      resourceNodes,
      looseItems,
      stockpiles,
      buildings,
      jobs,
      reservations,
      buildingCatalog,
      pathfinding,
    });
    trace.ticks = tick;
  } else {
    spawnInitialCitizens(
      installed.scene,
      citizens,
      world,
      options.citizenCount ?? DEFAULT_CITIZEN_COUNT,
    );
    if (shouldCreateDefaultStockpile) createDefaultStockpile(stockpiles, world);
  }

  const pathfindingSystem = new PathfindingSystem(pathfinding);
  pathfindingSystem.updateOrder = PHASE_FIRST - 10;
  const needsSystem = new NeedsSystem({
    notifications,
    buildings,
    getTick: () => tick,
    getTemperatureC: temperatureAtTick,
  });
  needsSystem.updateOrder = PHASE_SECOND - 10;
  const jobMarketSystem = new JobMarketSystem({
    jobs,
    reservations,
    nodes: resourceNodes,
    looseItems,
    stockpiles,
    resourceCatalog,
    costGrid: world.costGrid,
    getTick: () => tick,
    enableAutonomousStarterJobs: autonomousJobs,
    buildings,
  });
  jobMarketSystem.updateOrder = PHASE_THIRD - 10;
  const movementSystem = new MovementSystem({ pathfinding, notifications, getTick: () => tick });
  movementSystem.updateOrder = PHASE_FOURTH - 10;
  const workSystem = new WorkSystem({
    jobs,
    reservations,
    nodes: resourceNodes,
    looseItems,
    stockpiles,
    resourceCatalog,
    pathfinding,
    getTick: () => tick,
    buildings,
  });
  workSystem.updateOrder = PHASE_FOURTH - 5;
  const homeSystem = new HomeSystem({
    buildings,
    pathfinding,
    notifications,
    getTick: () => tick,
  });
  homeSystem.updateOrder = PHASE_SECOND - 5;

  installed.scene.addSystem(pathfindingSystem);
  installed.scene.addSystem(new FirstPhaseSystem(trace));
  installed.scene.addSystem(needsSystem);
  installed.scene.addSystem(homeSystem);
  installed.scene.addSystem(new SecondPhaseSystem(trace));
  installed.scene.addSystem(jobMarketSystem);
  installed.scene.addSystem(new ThirdPhaseSystem(trace));
  installed.scene.addSystem(movementSystem);
  installed.scene.addSystem(workSystem);
  installed.scene.addSystem(new FourthPhaseSystem(trace));

  const readCitizens = (): CitizenRenderSnapshot[] =>
    citizens
      .ids()
      .map((citizenId) => {
        const entity = citizens.getEntity(citizenId);
        return entity ? citizenSnapshotFromEntity(entity) : null;
      })
      .filter((citizen): citizen is CitizenRenderSnapshot => citizen !== null);

  const sim: Sim = {
    tickOnce(): void {
      if (disposed) return;
      installed.update(TICK_DURATION_S);
      const nextTick = (tick + 1) >>> 0;
      const temperatureC = temperatureAtTick(nextTick);
      if (!coldWarningEmitted && temperatureC < 0) {
        coldWarningEmitted = true;
        notifications.emit({
          kind: "cold",
          citizenId: null,
          tick: nextTick,
          message: "temperature below freezing (" + formatTemperatureC(temperatureC) + ")",
        });
      }
      tick = nextTick;
      trace.ticks = tick;
    },
    getTick(): number {
      return tick;
    },
    getTrace(): PhaseTrace {
      return trace;
    },
    getWorld(): World {
      return world;
    },
    getContentVersion(): string {
      return contentVersion;
    },
    getCalendar(): CalendarSnapshot {
      return calendarFromTick(tick);
    },
    getEnvironment(): EnvironmentSnapshot {
      return environmentFromTick(tick, coldWarningEmitted);
    },
    getTileHeat(tileX: number, tileY: number): number {
      return tileHeatAtTick(tick, tileX, tileY);
    },
    getCitizens(): CitizenRenderSnapshot[] {
      return readCitizens();
    },
    getCitizen(citizenId: number): CitizenRenderSnapshot | null {
      const entity = citizens.getEntity(citizenId);
      return entity ? citizenSnapshotFromEntity(entity) : null;
    },
    getCitizenAtTile(tileX: number, tileY: number): CitizenRenderSnapshot | null {
      for (const citizen of readCitizens()) {
        if (citizen.tileX === tileX && citizen.tileY === tileY) return citizen;
      }
      return null;
    },
    commandGoto(citizenId: number, target: TileCoord): boolean {
      const entity = citizens.getEntity(citizenId);
      if (!entity) return false;
      const position = entity.getComponent(Position);
      const movement = entity.getComponent(Movement);
      const work = entity.getComponent(Work);
      if (!position || !movement) return false;
      if (work?.currentJobId !== null && work?.currentJobId !== undefined) {
        jobs.fail(work.currentJobId);
        reservations.releaseOwner(work.currentJobId);
        work.clear();
      }
      pathfinding.clearCitizen(citizenId);
      movement.clearPath();
      movement.state = "idle";
      movement.targetTileX = target.x;
      movement.targetTileY = target.y;
      movement.stuckCount = 0;
      movement.ticksAtLastTile = 0;
      pathfinding.requestPath(
        citizenId,
        { x: position.tileX, y: position.tileY },
        target,
        "command",
      );
      return true;
    },
    commandGotoMany(citizenIds: readonly number[], target: TileCoord): number {
      const sortedIds = [...citizenIds].sort((leftId, rightId) => leftId - rightId);
      let accepted = 0;
      for (const citizenId of sortedIds) {
        if (sim.commandGoto(citizenId, target)) accepted += 1;
      }
      return accepted;
    },
    applyCommand(command: SimCommand): boolean {
      switch (command.kind) {
        case "goto":
          return sim.commandGotoMany(command.citizenIds, command.target) > 0;
        case "enqueueChop":
          return sim.commandEnqueueChop(command.nodeId);
        case "enqueueGather":
          return sim.commandEnqueueGather(command.nodeId);
        case "createStockpile":
          return sim.commandCreateStockpile(command.zone);
        case "deleteStockpile":
          return sim.commandDeleteStockpile(command.zoneId);
        case "setStockpileFlags":
          return sim.commandSetStockpileFlags(command.zoneId, command.acceptFlags);
        case "placeBuilding":
          return sim.commandPlaceBuilding(command);
        case "demolishBuilding":
          return sim.commandDemolishBuilding(command.buildingId);
      }
    },
    getResourceNodes(): ResourceNodeSnapshot[] {
      return resourceNodes.all();
    },
    getResourceNode(nodeId: number): ResourceNodeSnapshot | null {
      return resourceNodes.get(nodeId);
    },
    getResourceNodeAtTile(tileX: number, tileY: number): ResourceNodeSnapshot | null {
      return resourceNodes.getAtTile(tileX, tileY);
    },
    getLooseItems(): LooseItemSnapshot[] {
      return looseItems.all();
    },
    getLooseItemsAtTile(tileX: number, tileY: number): LooseItemSnapshot[] {
      return looseItems.atTile(tileX, tileY);
    },
    getStockpiles(): StockpileZoneSnapshot[] {
      return stockpiles.all(
        (zoneId) =>
          reservations.countForZone(zoneId) + buildings.countSourceReservationsForZone(zoneId),
      );
    },
    getStockpileAtTile(tileX: number, tileY: number): StockpileZoneSnapshot | null {
      return stockpiles.atTile(
        tileX,
        tileY,
        (zoneId) =>
          reservations.countForZone(zoneId) + buildings.countSourceReservationsForZone(zoneId),
      );
    },
    getBuildings(): BuildingSnapshot[] {
      return buildings.all();
    },
    getBuilding(buildingId: number): BuildingSnapshot | null {
      return buildings.get(buildingId);
    },
    getBuildingAtTile(tileX: number, tileY: number): BuildingSnapshot | null {
      return buildings.getAtTile(tileX, tileY);
    },
    validateBuildingPlacement(input: BuildingPlacementInput): BuildingPlacementValidation {
      return validateBuildingPlacement(input, {
        catalog: buildingCatalog,
        terrain: world.terrain,
        costGrid: world.costGrid,
        buildings,
        stockpiles,
        resourceNodes,
      });
    },
    getJobs(): JobSnapshot[] {
      return jobs.all();
    },
    getReservations(): ReservationSnapshot[] {
      return reservations.all();
    },
    commandEnqueueChop(nodeId: number): boolean {
      const origin = firstCitizenOrigin(readCitizens()) ?? nodeOrigin(resourceNodes.get(nodeId));
      if (!origin) return false;
      return enqueueChopJob(jobs, resourceNodes, world.costGrid, nodeId, origin, tick) !== null;
    },
    commandEnqueueGather(nodeId: number): boolean {
      const origin = firstCitizenOrigin(readCitizens()) ?? nodeOrigin(resourceNodes.get(nodeId));
      if (!origin) return false;
      return enqueueGatherJob(jobs, resourceNodes, world.costGrid, nodeId, origin, tick) !== null;
    },
    commandCreateStockpile(input: StockpileCreateInput): boolean {
      return stockpiles.create(input) !== null;
    },
    commandDeleteStockpile(zoneId: number): boolean {
      return stockpiles.delete(zoneId);
    },
    commandSetStockpileFlags(zoneId: number, acceptFlags: readonly RawMaterialFlag[]): boolean {
      return stockpiles.setAcceptFlags(zoneId, acceptFlags);
    },
    commandPlaceBuilding(input: BuildingPlacementInput): boolean {
      const validation = sim.validateBuildingPlacement(input);
      if (!validation.ok) return false;
      const building = buildings.create(input, world.costGrid);
      if (!building) return false;
      const definition = buildingCatalog.get(input.defId);
      const footprintCost =
        definition && buildingCatalog.isRoad(definition) ? COST_ROAD : COST_IMPASSABLE;
      for (const tile of building.footprintTiles) {
        world.costGrid.setCostForSyntheticEdit(tile.x, tile.y, footprintCost);
      }
      buildings.reserveAvailableMaterials(stockpiles);
      return true;
    },
    commandDemolishBuilding(buildingId: number): boolean {
      const result = buildings.demolish(buildingId);
      if (!result) return false;
      cancelConstructionJobs(buildingId, citizens, jobs, reservations, looseItems);
      for (const tile of result.footprintTiles) {
        world.costGrid.setCostForSyntheticEdit(
          tile.x,
          tile.y,
          terrainCost(world.terrain.get(tile.x, tile.y)),
        );
      }
      buildings.createRefunds(looseItems, result.refunds);
      return true;
    },
    getPathfindingDiagnostics(): PathfindingDiagnostics {
      return pathfinding.diagnostics();
    },
    getLatestNotification(): CitizenNotification | null {
      return notifications.latest();
    },
    takeSnapshot(): SimSnapshot {
      const citizenSnapshots = readCitizens();
      return takeSnapshot({
        tick,
        contentVersion,
        world,
        citizens: citizenSnapshots,
        runtime: runtimeSnapshot(
          resourceNodes.all(),
          looseItems.all(),
          sim.getStockpiles(),
          buildings.all(),
          citizenSnapshots,
          citizens,
          jobs.all(),
          reservations,
          tick,
          coldWarningEmitted,
        ),
      });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      citizens.clear();
      notifications.clear();
      resourceNodes.clear();
      looseItems.clear();
      stockpiles.clear();
      buildings.clear();
      jobs.clear();
      reservations.clear();
      installed.dispose();
    },
  };

  return sim;
}

function createDefaultStockpile(
  stockpiles: ReturnType<typeof createStockpileRegistry>,
  world: World,
): void {
  const size = 4;
  const centerX = Math.trunc(world.terrain.width / 2) - Math.trunc(size / 2);
  const centerY = Math.trunc(world.terrain.height / 2) - Math.trunc(size / 2);
  for (let radius = 0; radius < Math.max(world.terrain.width, world.terrain.height); radius++) {
    for (let offsetY = -radius; offsetY <= radius; offsetY++) {
      for (let offsetX = -radius; offsetX <= radius; offsetX++) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const tileX = centerX + offsetX;
        const tileY = centerY + offsetY;
        if (!rectWalkable(world, tileX, tileY, size, size)) continue;
        if (stockpiles.create({ x: tileX, y: tileY, w: size, h: size })) return;
      }
    }
  }
}

function restoreSimState(options: {
  readonly snapshot: SnapshotState;
  readonly scene: ReturnType<typeof installCore>["scene"];
  readonly citizens: ReturnType<typeof createCitizenRegistry>;
  readonly world: World;
  readonly resourceNodes: ReturnType<typeof createResourceNodeRegistry>;
  readonly looseItems: ReturnType<typeof createLooseItemRegistry>;
  readonly stockpiles: ReturnType<typeof createStockpileRegistry>;
  readonly buildings: ReturnType<typeof createBuildingRegistry>;
  readonly jobs: ReturnType<typeof createJobQueue>;
  readonly reservations: ReservationLedger;
  readonly buildingCatalog: ReturnType<typeof createBuildingCatalog>;
  readonly pathfinding: PathfindingService;
}): void {
  const runtime = options.snapshot.runtime;
  options.resourceNodes.restore(runtime.resourceNodes as readonly ResourceNodeSnapshot[]);
  options.looseItems.restore(runtime.looseItems);
  options.stockpiles.restore(runtime.stockpiles as readonly StockpileZoneSnapshot[]);
  options.buildings.restore(runtime.buildings as BuildingSnapshot[]);
  restoreBuildingCosts(options.world, options.buildings.all(), options.buildingCatalog);
  options.jobs.restore(runtime.jobs as unknown as readonly JobSnapshot[]);
  options.reservations.restore(runtime.reservations);

  const identityByCitizen = new Map(
    runtime.citizenIdentities.map((entry) => [entry.citizenId, entry]),
  );
  const needsByCitizen = new Map(runtime.citizenNeeds.map((entry) => [entry.citizenId, entry]));
  const carryByCitizen = new Map(runtime.citizenCarry.map((entry) => [entry.citizenId, entry]));
  const workByCitizen = new Map(runtime.citizenWork.map((entry) => [entry.citizenId, entry]));
  const homeByCitizen = new Map(runtime.citizenHomes.map((entry) => [entry.citizenId, entry]));

  for (const citizen of [...options.snapshot.citizens].sort((left, right) => left.id - right.id)) {
    const identity = identityByCitizen.get(citizen.id);
    const spawned = spawnCitizen(options.scene, options.citizens, {
      tileX: citizen.tileX,
      tileY: citizen.tileY,
      preferredCitizenId: citizen.id,
      name: identity?.name ?? "Citizen " + citizen.id,
    });
    spawned.identity.ageYears = identity?.ageYears ?? spawned.identity.ageYears;
    spawned.position.tileX = citizen.tileX;
    spawned.position.tileY = citizen.tileY;
    spawned.movement.prevTileX = citizen.prevTileX;
    spawned.movement.prevTileY = citizen.prevTileY;
    spawned.movement.state = movementStateFromByte(citizen.state);
    spawned.movement.facing = citizen.facing as typeof spawned.movement.facing;
    spawned.movement.path = new Uint8Array(citizen.path);
    spawned.movement.step = citizen.pathStep;
    spawned.movement.targetTileX = citizen.targetTileX;
    spawned.movement.targetTileY = citizen.targetTileY;
    spawned.movement.stuckCount = citizen.stuckCount;
    spawned.movement.ticksAtLastTile = citizen.ticksAtLastTile;
    spawned.movement.lastTileX = citizen.tileX;
    spawned.movement.lastTileY = citizen.tileY;

    const needs = needsByCitizen.get(citizen.id);
    if (needs) {
      spawned.needs.hunger = needs.hunger;
      spawned.needs.cold = needs.cold;
    }

    const carry = carryByCitizen.get(citizen.id);
    if (carry?.resourceId && carry.count > 0) {
      spawned.carry.resourceId = carry.resourceId;
      spawned.carry.count = carry.count;
    }

    const work = workByCitizen.get(citizen.id);
    if (work) {
      spawned.work.currentJobId = work.currentJobId;
      spawned.work.stage = restoreWorkStage(work.stage);
      spawned.work.workTicksRemaining = work.workTicksRemaining;
      spawned.work.pathTargetX = work.pathTargetX;
      spawned.work.pathTargetY = work.pathTargetY;
      spawned.work.pathRequestedTick = work.pathRequestedTick;
      restorePendingWorkPathRequest(options.pathfinding, citizen.id, spawned, work);
    }

    const home = homeByCitizen.get(citizen.id);
    if (home) {
      spawned.home.homeId = home.homeId;
      spawned.home.atHome = home.atHome;
      spawned.home.homelessWarningDay = home.homelessWarningDay ?? spawned.home.homelessWarningDay;
    }
  }
}

function restorePendingWorkPathRequest(
  pathfinding: PathfindingService,
  citizenId: number,
  spawned: ReturnType<typeof spawnCitizen>,
  work: SnapshotRuntimeState["citizenWork"][number],
): void {
  if (work.currentJobId === null || work.pathRequestedTick === 0) return;
  if (work.pathTargetX < 0 || work.pathTargetY < 0) {
    spawned.work.clearPathRequest();
    return;
  }
  if (spawned.movement.state === "moving") return;
  if (spawned.position.tileX === work.pathTargetX && spawned.position.tileY === work.pathTargetY) {
    spawned.work.clearPathRequest();
    return;
  }
  pathfinding.requestPath(
    citizenId,
    { x: spawned.position.tileX, y: spawned.position.tileY },
    { x: work.pathTargetX, y: work.pathTargetY },
    "command",
  );
}

function restoreBuildingCosts(
  world: World,
  buildings: readonly BuildingSnapshot[],
  catalog: ReturnType<typeof createBuildingCatalog>,
): void {
  for (const building of buildings) {
    const definition = catalog.get(building.defId);
    const footprintCost = definition && catalog.isRoad(definition) ? COST_ROAD : COST_IMPASSABLE;
    for (const tile of building.footprintTiles) {
      world.costGrid.setCostForSyntheticEdit(tile.x, tile.y, footprintCost);
    }
  }
}

function restoreWorkStage(stage: string): Work["stage"] {
  return WORK_STAGES.includes(stage as Work["stage"]) ? (stage as Work["stage"]) : "idle";
}

function rectWalkable(world: World, x: number, y: number, w: number, h: number): boolean {
  if (x < 0 || y < 0 || x + w > world.terrain.width || y + h > world.terrain.height) return false;
  for (let tileY = y; tileY < y + h; tileY++) {
    for (let tileX = x; tileX < x + w; tileX++) {
      if (!world.costGrid.isWalkable(tileX, tileY)) return false;
    }
  }
  return true;
}

function firstCitizenOrigin(
  citizens: readonly CitizenRenderSnapshot[],
): { x: number; y: number } | null {
  const citizen = citizens[0];
  return citizen ? { x: citizen.tileX, y: citizen.tileY } : null;
}

function nodeOrigin(node: ResourceNodeSnapshot | null): { x: number; y: number } | null {
  return node ? { x: node.tileX, y: node.tileY } : null;
}

function runtimeSnapshot(
  resourceNodes: readonly ResourceNodeSnapshot[],
  looseItems: readonly LooseItemSnapshot[],
  stockpiles: readonly StockpileZoneSnapshot[],
  buildings: readonly BuildingSnapshot[],
  citizens: readonly CitizenRenderSnapshot[],
  citizenRegistry: ReturnType<typeof createCitizenRegistry>,
  jobs: readonly JobSnapshot[],
  reservations: ReservationLedger,
  tick: number,
  coldWarningEmitted: boolean,
): SnapshotRuntimeState {
  const citizenIds = citizenRegistry.ids();
  return {
    calendar: calendarFromTick(tick),
    environment: environmentFromTick(tick, coldWarningEmitted),
    resourceNodes,
    looseItems,
    stockpiles,
    buildings,
    citizenHomes: citizenIds
      .map((citizenId) => {
        const home = citizenRegistry.getEntity(citizenId)?.getComponent(Home);
        return {
          citizenId,
          homeId: home?.homeId ?? null,
          atHome: home?.atHome ?? false,
          homelessWarningDay: home?.homelessWarningDay ?? -1,
        };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: citizens
      .map((citizen) => ({ citizenId: citizen.id, hunger: citizen.hunger, cold: citizen.cold }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: citizenIds
      .map((citizenId) => {
        const identity = citizenRegistry.getEntity(citizenId)?.getComponent(Identity);
        return identity
          ? { citizenId, name: identity.name, ageYears: identity.ageYears }
          : { citizenId, name: "Citizen " + citizenId, ageYears: 2 };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenCarry: citizenIds
      .map((citizenId) => {
        const carry = citizenRegistry.getEntity(citizenId)?.getComponent(Carry);
        return {
          citizenId,
          resourceId: carry?.resourceId ?? null,
          count: carry?.count ?? 0,
        };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenWork: citizenIds
      .map((citizenId) => {
        const work = citizenRegistry.getEntity(citizenId)?.getComponent(Work);
        return {
          citizenId,
          currentJobId: work?.currentJobId ?? null,
          stage: work?.stage ?? "idle",
          workTicksRemaining: work?.workTicksRemaining ?? 0,
          pathTargetX: work?.pathTargetX ?? -1,
          pathTargetY: work?.pathTargetY ?? -1,
          pathRequestedTick: work?.pathRequestedTick ?? 0,
        };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    jobs: jobs.map((job) => ({ ...job })),
    reservations: reservations.all(),
  };
}

function cancelConstructionJobs(
  buildingId: number,
  citizens: ReturnType<typeof createCitizenRegistry>,
  jobs: ReturnType<typeof createJobQueue>,
  reservations: ReservationLedger,
  looseItems: ReturnType<typeof createLooseItemRegistry>,
): void {
  for (const job of jobs.active()) {
    if (job.kind !== "buildHaul" && job.kind !== "labor") continue;
    if (job.buildingId !== buildingId) continue;
    if (job.claimedBy !== null) {
      const entity = citizens.getEntity(job.claimedBy);
      const position = entity?.getComponent(Position);
      const carry = entity?.getComponent(Carry);
      const work = entity?.getComponent(Work);
      if (position && carry && !carry.isEmpty() && carry.resourceId !== null) {
        looseItems.create(carry.resourceId, carry.count, position.tileX, position.tileY);
        carry.clear();
      }
      work?.clear();
    }
    jobs.fail(job.id);
    reservations.releaseOwner(job.id);
  }
}
