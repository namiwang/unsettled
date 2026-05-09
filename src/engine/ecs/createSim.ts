import type { Entity } from "@esengine/ecs-framework";

import {
  type BuildingPlacementInput,
  type BuildingPlacementValidation,
  type BuildingSnapshot,
  createBuildingCatalog,
  createBuildingRegistry,
  validateBuildingPlacement,
} from "../../runtime/buildings";
import {
  calendarFromTick,
  type CalendarSnapshot,
  TICKS_PER_DAY,
  TICKS_PER_MONTH,
} from "../../runtime/calendar";
import {
  createWeatherEventState,
  type WeatherEventSnapshot,
  weatherEventsStatusText,
} from "../../runtime/calendar/weather-events";
import {
  BirthSystem,
  Carry,
  type CitizenNotification,
  type CitizenRenderSnapshot,
  citizenSnapshotFromEntity,
  clampToolDurability,
  COLD_UPDATE_TICKS,
  createCitizenRegistry,
  Home,
  HomeSystem,
  Identity,
  Movement,
  movementStateFromByte,
  MovementSystem,
  Needs,
  NeedsSystem,
  NotificationCenter,
  Position,
  spawnCitizen,
  spawnInitialCitizens,
} from "../../runtime/citizens";
import {
  createFireState,
  fireAlertMessage,
  type FireIgnitionCause,
  type FireSnapshot,
} from "../../runtime/disasters/fire";
import {
  createFloodState,
  floodReportMessage,
  type FloodReportSnapshot,
  type FloodStatusSnapshot,
  floodStatusText,
  type FloodTileSnapshot,
} from "../../runtime/disasters/flood";
import {
  createOutbreakState,
  OUTBREAK_CONTAGION_PROBABILITY,
  OUTBREAK_CONTAGION_PULSE_TICKS,
  OUTBREAK_CONTAGION_RADIUS_MULTIPLIER,
  type OutbreakEventSnapshot,
  type OutbreakStatusSnapshot,
} from "../../runtime/disasters/outbreak";
import {
  createTornadoState,
  tornadoDamageReportMessage,
  type TornadoDamageReportSnapshot,
  type TornadoEventSnapshot,
  type TornadoTriggerInput,
  tornadoWarningMessage,
} from "../../runtime/disasters/tornado";
import { createResourceLimits, type ResourceLimitStatusSnapshot } from "../../runtime/economy";
import {
  CHAPEL_SERVICE,
  clampClothingDurability,
  clampHappiness,
  clampSpiritualSatisfaction,
  createStaffedServiceBuildings,
  decayClothing,
  decaySpiritualSatisfaction,
  normalizeHappinessDrivers,
  NUTRITION_GROUPS,
  recomputeCitizenHappiness,
  recordSchoolDay,
  recordWeeklyWorshipVisit,
  SCHOOL_SERVICE,
  serviceCandidateIds,
  type ServiceCitizenSnapshot,
  tryFetchFreshClothing,
} from "../../runtime/happiness";
import {
  CONTAGION_PROBABILITY,
  CONTAGION_RADIUS_TILES,
  HealthSystem,
  normalizeHealthDrivers,
  recomputeHealthForCitizen,
  startSickness,
} from "../../runtime/health";
import {
  createHouseholdRegistry,
  GestationSystem,
  type HouseholdSnapshot,
  MarriageSystem,
} from "../../runtime/households";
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
import { LifecycleSystem } from "../../runtime/lifecycle";
import {
  createPathfindingService,
  type PathfindingDiagnostics,
  type PathfindingService,
  PathfindingSystem,
} from "../../runtime/pathfinding";
import {
  createQuarantinePolicy,
  type QuarantineStatusSnapshot,
  QuarantineSystem,
} from "../../runtime/policies/quarantine";
import { ProfessionAssignment, type ProfessionQuota } from "../../runtime/professions";
import type { SimCommand, TileCoord } from "../../runtime/protocol";
import {
  createResourceCatalog,
  RESOURCE_ALE,
  RESOURCE_FIREWOOD,
  RESOURCE_HERBS,
} from "../../runtime/resources";
import {
  createGraphStatsRegistry,
  createPopulationStatsRegistry,
  type FoodByCategory,
  type GraphStatsSnapshot,
  type PopulationStatsSnapshot,
  type ResourceAmountMap,
} from "../../runtime/stats";
import {
  BUILDING_CROP_FIELD,
  BUILDING_FORAGER,
  BUILDING_GRANARY,
  BUILDING_HEALER_HOUSE,
  BUILDING_HERBALIST_HUT,
  type WarningKind,
} from "../../runtime/survival";
import {
  createTradeCatalog,
  createTradeManager,
  type CropUnlockSnapshot,
  type TradeCommandInput,
  type TradeStateSnapshot,
} from "../../runtime/trade";
import {
  COST_IMPASSABLE,
  COST_ROAD,
  createResourceNodeRegistry,
  createWorld,
  environmentFromTick,
  type EnvironmentSnapshot,
  type FishStockSnapshot,
  formatTemperatureC,
  normalizeClimateRegion,
  type ResourceNodeSnapshot,
  runNaturalTreeRegrowth,
  temperatureAtTick,
  terrainCost,
  TILE_WATER,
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
  getActiveWeatherEvents(): readonly WeatherEventSnapshot[];
  getWeatherStatus(): string | null;
  getOutbreakStatus(): OutbreakStatusSnapshot;
  getQuarantineStatus(): QuarantineStatusSnapshot;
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
  getFires(): FireSnapshot[];
  getFire(fireId: number): FireSnapshot | null;
  getFireAtTile(tileX: number, tileY: number): FireSnapshot | null;
  getScheduledTornadoes(): readonly TornadoEventSnapshot[];
  getTornadoReports(): readonly TornadoDamageReportSnapshot[];
  getFloodedTiles(): readonly FloodTileSnapshot[];
  getFloodAtTile(tileX: number, tileY: number): FloodTileSnapshot | null;
  getFloodReports(): readonly FloodReportSnapshot[];
  getFloodStatus(): FloodStatusSnapshot;
  getFloodStatusText(): string | null;
  getFishStocks(): FishStockSnapshot[];
  getLooseItems(): LooseItemSnapshot[];
  getLooseItemsAtTile(tileX: number, tileY: number): LooseItemSnapshot[];
  getStockpiles(): StockpileZoneSnapshot[];
  getStockpileAtTile(tileX: number, tileY: number): StockpileZoneSnapshot | null;
  getBuildings(): BuildingSnapshot[];
  getBuilding(buildingId: number): BuildingSnapshot | null;
  getBuildingAtTile(tileX: number, tileY: number): BuildingSnapshot | null;
  getHouseholds(): HouseholdSnapshot[];
  getHousehold(householdId: number): HouseholdSnapshot | null;
  getPopulationStats(): PopulationStatsSnapshot;
  getGraphStats(): GraphStatsSnapshot;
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
  commandIgniteFire(input: FireIgnitionCommandInput): boolean;
  commandTriggerTornado(input?: TornadoTriggerCommandInput): boolean;
  commandTriggerFlood(input?: FloodTriggerCommandInput): boolean;
  commandTriggerOutbreak(input?: OutbreakTriggerCommandInput): boolean;
  commandSetQuarantine(active: boolean): boolean;
  getPathfindingDiagnostics(): PathfindingDiagnostics;
  getLatestNotification(): CitizenNotification | null;
  getNotifications(): CitizenNotification[];
  getWarnings(): CitizenNotification[];
  commandSetBuildingWorkers(buildingId: number, workers: number): boolean;
  commandSnoozeWarning(warningKind: WarningKind): boolean;
  getProfessionQuotas(): readonly ProfessionQuota[];
  commandSetProfessionQuota(professionId: string, target: number): boolean;
  getTradeState(): TradeStateSnapshot;
  commandTrade(input: TradeCommandInput): boolean;
  getCropOptions(): readonly CropUnlockSnapshot[];
  getResourceLimits(): readonly ResourceLimitStatusSnapshot[];
  commandSetResourceLimit(resourceId: string, cap: number | null): boolean;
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

export interface FireIgnitionCommandInput {
  readonly tileX: number;
  readonly tileY: number;
  readonly intensity?: number | undefined;
  readonly cause?: FireIgnitionCause | undefined;
}

export interface OutbreakTriggerCommandInput {
  readonly citizenId?: number | undefined;
  readonly targetTick?: number | undefined;
}

export type TornadoTriggerCommandInput = TornadoTriggerInput;

export interface FloodTriggerCommandInput {
  readonly durationDays?: number | undefined;
  readonly minX?: number | undefined;
  readonly minY?: number | undefined;
  readonly maxX?: number | undefined;
  readonly maxY?: number | undefined;
}

const DEFAULT_SEED = 0n;
const DEFAULT_CONTENT_VERSION = "base@0.0.0";
const DEFAULT_CITIZEN_COUNT = 5;

export function createSim(options: SimOptions = {}): Sim {
  const trace = options.trace ?? createPhaseTrace();
  const contentBundle = options.contentBundle ?? {
    contentVersion: "0.0.0",
    resources: [],
    buildings: [],
    professions: [],
    traders: [],
  };
  const initialSnapshot = options.snapshot;
  const seed = initialSnapshot?.seed ?? options.seed ?? DEFAULT_SEED;
  const contentVersion =
    initialSnapshot?.contentVersion ?? options.contentVersion ?? DEFAULT_CONTENT_VERSION;
  const runtimeScenario = initialSnapshot?.runtime.scenario ?? null;
  const climateRegion = normalizeClimateRegion(runtimeScenario?.climate);
  const scenarioRuntime =
    runtimeScenario === null ? null : { ...runtimeScenario, climate: climateRegion };
  const world = createWorld({
    seed,
    climateRegion,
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
    ...(initialSnapshot ? { fishStocks: initialSnapshot.runtime.fishStocks } : {}),
    ...(initialSnapshot?.runtime.rngDraws !== undefined
      ? { rngDraws: initialSnapshot.runtime.rngDraws }
      : {}),
  });

  const installed: InstalledCore = installCore();
  const citizens = createCitizenRegistry();
  const notifications = new NotificationCenter();
  const pathfinding = createPathfindingService(world.costGrid);
  const resourceCatalog = createResourceCatalog(contentBundle);
  const buildingCatalog = createBuildingCatalog(contentBundle);
  const buildings = createBuildingRegistry(buildingCatalog, resourceCatalog);
  const professions = new ProfessionAssignment(contentBundle);
  const resourceLimits = createResourceLimits();
  const trade = createTradeManager(createTradeCatalog(contentBundle));
  const households = createHouseholdRegistry();
  const populationStats = createPopulationStatsRegistry();
  const graphStats = createGraphStatsRegistry();
  const resourceNodes = createResourceNodeRegistry(world);
  const looseItems = createLooseItemRegistry();
  const stockpiles = createStockpileRegistry(world.terrain.width, world.terrain.height);
  const jobs = createJobQueue();
  const reservations: ReservationLedger = createReservationLedger();
  const weather = createWeatherEventState(initialSnapshot?.runtime.weather);
  const fires = createFireState(initialSnapshot?.runtime.fires);
  const tornadoes = createTornadoState(initialSnapshot?.runtime.tornadoes);
  const floods = createFloodState(initialSnapshot?.runtime.floods);
  const outbreak = createOutbreakState(initialSnapshot?.runtime.outbreak);
  const quarantine = createQuarantinePolicy(initialSnapshot?.runtime.quarantine);
  const autonomousJobs =
    options.autonomousJobs ??
    Boolean(options.contentBundle && options.contentBundle.resources.length > 0);
  const shouldCreateDefaultStockpile = options.defaultStockpile ?? autonomousJobs;
  let tick = initialSnapshot?.tick ?? 0;
  let coldWarningEmitted = initialSnapshot?.runtime.environment?.coldWarningEmitted ?? false;
  let lastSeason = calendarFromTick(tick).season;
  let disposed = false;

  const countResourceTotal = (resourceId: string): number => {
    let total =
      stockpiles.countResource(resourceId) +
      looseItems.countResource(resourceId) +
      buildings.countInternalResource(resourceId);
    if (resourceId === RESOURCE_FIREWOOD) total += buildings.countFuelOnHand();
    for (const household of households.all()) {
      for (const line of household.inventory) {
        if (line.resourceId === resourceId) total += line.count;
      }
    }
    return total;
  };

  const countTradableResource = (resourceId: string): number =>
    stockpiles.countResource(resourceId) + buildings.countInternalResource(resourceId);

  const canProduceResource = (resourceId: string, count: number): boolean =>
    resourceLimits.canAdd(resourceId, count, countResourceTotal(resourceId));

  const effectiveTemperatureAtTick = (targetTick: number): number =>
    temperatureAtTick(targetTick, climateRegion) + weather.temperatureModifierC(targetTick);

  const effectiveTileHeatAtTick = (targetTick: number, tileX: number, tileY: number): number =>
    tileHeatAtTick(targetTick, tileX, tileY, climateRegion) +
    weather.temperatureModifierC(targetTick);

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
      households,
      jobs,
      reservations,
      buildingCatalog,
      pathfinding,
      notifications,
      populationStats,
      graphStats,
      professions,
      resourceLimits,
      trade,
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
    getTemperatureC: effectiveTemperatureAtTick,
  });
  needsSystem.updateOrder = PHASE_SECOND - 10;
  const lifecycleSystem = new LifecycleSystem({
    rng: world.rng,
    citizens,
    households,
    buildings,
    jobs,
    reservations,
    looseItems,
    notifications,
    populationStats,
    getTick: () => tick,
  });
  lifecycleSystem.updateOrder = PHASE_SECOND - 9;
  const healthSystem = new HealthSystem({
    rng: world.rng,
    getTick: () => tick,
    notifications,
    getContagionRadiusTiles: () =>
      outbreak.isActive((tick + 1) >>> 0)
        ? CONTAGION_RADIUS_TILES * OUTBREAK_CONTAGION_RADIUS_MULTIPLIER
        : CONTAGION_RADIUS_TILES,
    getContagionProbability: () =>
      outbreak.isActive((tick + 1) >>> 0) ? OUTBREAK_CONTAGION_PROBABILITY : CONTAGION_PROBABILITY,
    shouldRunContagionPulse: (targetTick) =>
      outbreak.isActive(targetTick) &&
      targetTick !== 0 &&
      targetTick % OUTBREAK_CONTAGION_PULSE_TICKS === 0,
    onNewSickness: (event) => quarantine.recordNewSickness(event.tick),
  });
  healthSystem.updateOrder = PHASE_SECOND - 8;
  const homeSystem = new HomeSystem({
    buildings,
    households,
    pathfinding,
    notifications,
    getTick: () => tick,
  });
  homeSystem.updateOrder = PHASE_SECOND - 7;
  const quarantineSystem = new QuarantineSystem({
    policy: quarantine,
    buildings,
    pathfinding,
    jobs,
    reservations,
    looseItems,
    getTick: () => tick,
  });
  quarantineSystem.updateOrder = PHASE_SECOND - 6.5;
  const marriageSystem = new MarriageSystem({
    buildings,
    households,
    notifications,
    getTick: () => tick,
  });
  marriageSystem.updateOrder = PHASE_SECOND - 6;
  const gestationSystem = new GestationSystem({
    households,
    notifications,
    rng: world.rng,
    getTick: () => tick,
  });
  gestationSystem.updateOrder = PHASE_SECOND - 5;
  const birthSystem = new BirthSystem({
    scene: installed.scene,
    citizens,
    buildings,
    households,
    notifications,
    populationStats,
    rng: world.rng,
    getTick: () => tick,
  });
  birthSystem.updateOrder = PHASE_SECOND - 4;
  const jobMarketSystem = new JobMarketSystem({
    jobs,
    reservations,
    nodes: resourceNodes,
    looseItems,
    stockpiles,
    resourceCatalog,
    costGrid: world.costGrid,
    pathfinding,
    biome: world.biome,
    fishStocks: world.fishStocks,
    weather,
    fires,
    terrain: world.terrain,
    getTick: () => tick,
    enableAutonomousStarterJobs: autonomousJobs,
    buildings,
    households,
    professionDefs: options.contentBundle?.professions ?? [],
    canProduceResource,
    isQuarantineActive: () => quarantine.isActive(),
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
    biome: world.biome,
    fishStocks: world.fishStocks,
    weather,
    fires,
    getTick: () => tick,
    buildings,
    citizens,
    households,
    notifications,
    canProduceResource,
  });
  workSystem.updateOrder = PHASE_FOURTH - 5;

  installed.scene.addSystem(pathfindingSystem);
  installed.scene.addSystem(new FirstPhaseSystem(trace));
  installed.scene.addSystem(needsSystem);
  installed.scene.addSystem(lifecycleSystem);
  installed.scene.addSystem(healthSystem);
  installed.scene.addSystem(homeSystem);
  installed.scene.addSystem(quarantineSystem);
  installed.scene.addSystem(marriageSystem);
  installed.scene.addSystem(gestationSystem);
  installed.scene.addSystem(birthSystem);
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

  const readServiceCitizens = (): ServiceCitizenSnapshot[] =>
    citizenEntities(citizens)
      .map((entity) => {
        const identity = entity.getComponent(Identity);
        const position = entity.getComponent(Position);
        if (!identity || !position) return null;
        return {
          citizenId: identity.citizenId,
          lifeStage: identity.lifeStage,
          professionId: identity.professionId,
          tileX: position.tileX,
          tileY: position.tileY,
        };
      })
      .filter((citizen): citizen is ServiceCitizenSnapshot => citizen !== null);

  const runSurvivalDailyTick = (nextTick: number): void => {
    const nextCalendar = calendarFromTick(nextTick);
    const temperatureC = effectiveTemperatureAtTick(nextTick);
    if (nextTick !== 0 && nextTick % COLD_UPDATE_TICKS === 0 && temperatureC < 0) {
      buildings.consumeHomeFuelForColdTick();
    }
    const matured = resourceNodes.matureSaplings(nextTick);
    if (matured > 0) {
      notifications.emit({
        kind: "sapling-matured",
        eventKind: "sapling-matured",
        severity: "info",
        tick: nextTick,
        message: String(matured) + " sapling" + (matured === 1 ? "" : "s") + " matured",
      });
    }
    if (nextCalendar.season !== lastSeason) {
      lastSeason = nextCalendar.season;
      notifications.emit({
        kind: "season-change",
        eventKind: "season-change",
        severity: "info",
        tick: nextTick,
        message: nextCalendar.season + " begins",
      });
    }
    if (nextTick !== 0 && nextTick % TICKS_PER_DAY === 0) {
      updateCropFields(nextCalendar.month);
      regrowTrees(nextTick);
      regrowForage(nextTick);
      regrowHerbs(nextTick);
      runDailyServices(nextTick);
      runWeeklyAleConsumption(nextTick, absoluteDayFromTick(nextTick));
      emitDailyWarnings(nextTick, absoluteDayFromTick(nextTick), temperatureC);
    }
    if (nextTick !== 0 && nextTick % TICKS_PER_MONTH === 0) {
      world.fishStocks.recoverMonthly();
      households.recoverGrief(nextTick);
      runMonthlyServices(nextTick, nextCalendar.season);
      sampleGraphStats(nextTick);
      populationStats.sample(nextTick, readCitizens());
    }
  };

  const runDailyServices = (nextTick: number): void => {
    const buildingList = buildings.all();
    const serviceCitizens = readServiceCitizens();
    const schoolServices = createStaffedServiceBuildings(
      buildingList,
      serviceCitizens,
      SCHOOL_SERVICE,
    );
    const chapelServices = createStaffedServiceBuildings(
      buildingList,
      serviceCitizens,
      CHAPEL_SERVICE,
    );
    const schoolAttendees = serviceCandidateIds(
      schoolServices,
      serviceCitizens,
      (citizen) => citizen.lifeStage === "child",
    );
    const absoluteDay = absoluteDayFromTick(nextTick);
    const chapelVisitors = serviceCandidateIds(
      chapelServices,
      serviceCitizens,
      (citizen) => citizen.lifeStage !== "dead" && absoluteDay % 7 === citizen.citizenId % 7,
    );
    for (const entity of citizenEntities(citizens)) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      if (!identity || !needs || identity.lifeStage === "dead") continue;
      recordSchoolDay(identity, schoolAttendees.has(identity.citizenId));
      recordWeeklyWorshipVisit(
        identity,
        needs,
        absoluteDay,
        chapelVisitors.has(identity.citizenId),
      );
    }
  };

  const runMonthlyServices = (nextTick: number, season: string): void => {
    const buildingList = buildings.all();
    const serviceCitizens = readServiceCitizens();
    const schoolServices = createStaffedServiceBuildings(
      buildingList,
      serviceCitizens,
      SCHOOL_SERVICE,
    );
    const chapelServices = createStaffedServiceBuildings(
      buildingList,
      serviceCitizens,
      CHAPEL_SERVICE,
    );
    const educationAccess = serviceCandidateIds(
      schoolServices,
      serviceCitizens,
      (citizen) => citizen.lifeStage === "child",
    );
    const worshipAccess = serviceCandidateIds(
      chapelServices,
      serviceCitizens,
      (citizen) => citizen.lifeStage !== "dead",
    );
    for (const entity of citizenEntities(citizens)) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const home = entity.getComponent(Home) ?? null;
      const position = entity.getComponent(Position);
      if (!identity || !needs || identity.lifeStage === "dead") continue;
      decaySpiritualSatisfaction(needs);
      if (position) {
        decayClothing(identity, season);
        tryFetchFreshClothing(identity, position, { stockpiles, buildings, resourceCatalog });
      }
      recomputeCitizenHappiness({
        identity,
        needs,
        home,
        household: identity.householdId === null ? null : households.get(identity.householdId),
        buildings: buildingList,
        serviceAccess: {
          education: educationAccess.has(identity.citizenId),
          worship: worshipAccess.has(identity.citizenId),
        },
        tick: nextTick,
        season,
      });
    }
  };

  const runWeeklyAleConsumption = (nextTick: number, absoluteDay: number): void => {
    for (const household of households.all()) {
      if (household.memberIds.length === 0) continue;
      if (absoluteDay % 7 !== household.id % 7) continue;
      const home = buildings.get(household.address.buildingId);
      const origin = home
        ? { x: home.deliveryTileX, y: home.deliveryTileY }
        : (firstCitizenOrigin(readCitizens()) ?? { x: 0, y: 0 });
      if (takeOneResourceNear(RESOURCE_ALE, origin)) {
        households.activateAleBonus(household.id, nextTick + TICKS_PER_DAY * 7);
      }
    }
  };

  const sampleGraphStats = (nextTick: number): void => {
    const goodsByResource: Record<string, number> = {};
    const foodByCategory = Object.fromEntries(
      NUTRITION_GROUPS.map((group) => [group, 0]),
    ) as Record<keyof FoodByCategory, number>;
    for (const resource of resourceCatalog.all()) {
      const count = countResourceTotal(resource.id);
      if (count > 0) goodsByResource[resource.id] = count;
      const nutritionGroup = resourceCatalog.nutritionGroup(resource.id);
      if (nutritionGroup !== null) foodByCategory[nutritionGroup] += count;
    }
    const populationSnapshot = populationStats.snapshot();
    graphStats.sample(nextTick, {
      citizens: readCitizens(),
      foodByCategory,
      fuel: countResourceTotal(RESOURCE_FIREWOOD),
      goodsByResource: goodsByResource as ResourceAmountMap,
      deathsByCause: populationSnapshot.deathsByCause,
    });
  };

  const takeOneResourceNear = (
    resourceId: string,
    origin: { readonly x: number; readonly y: number },
  ): boolean => {
    let best:
      | { readonly kind: "building"; readonly buildingId: number; readonly distance: number }
      | {
          readonly kind: "stockpile";
          readonly zoneId: number;
          readonly slotIndex: number;
          readonly distance: number;
        }
      | null = null;
    for (const building of buildings.all()) {
      if (buildings.internalCount(building.id, resourceId) <= 0) continue;
      const candidate = {
        kind: "building" as const,
        buildingId: building.id,
        distance: manhattan(building.deliveryTileX, building.deliveryTileY, origin.x, origin.y),
      };
      if (!best || resourceSourceOrder(candidate, best) < 0) best = candidate;
    }
    for (const zone of stockpiles.all()) {
      for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex += 1) {
        const slot = zone.slots[slotIndex];
        if (!slot || slot.resourceId !== resourceId || slot.count <= 0) continue;
        const tileX = zone.x + (slotIndex % zone.w);
        const tileY = zone.y + Math.trunc(slotIndex / zone.w);
        const candidate = {
          kind: "stockpile" as const,
          zoneId: zone.id,
          slotIndex,
          distance: manhattan(tileX, tileY, origin.x, origin.y),
        };
        if (!best || resourceSourceOrder(candidate, best) < 0) best = candidate;
      }
    }
    if (!best) return false;
    if (best.kind === "building") {
      const taken = buildings.takeInternal(best.buildingId, resourceId, 1);
      return taken?.resourceId === resourceId && taken.count === 1;
    }
    const taken = stockpiles.take(best.zoneId, best.slotIndex, 1);
    return taken?.resourceId === resourceId && taken.count === 1;
  };

  const updateCropFields = (month: number): void => {
    for (const building of buildings.all()) {
      if (building.defId !== BUILDING_CROP_FIELD || building.state !== "built") continue;
      const phase =
        month >= 7 && month <= 9
          ? "harvestable"
          : month >= 2 && month <= 6
            ? "growing"
            : month === 1
              ? "planted"
              : "fallow";
      buildings.setCropPhase(building.id, phase);
    }
  };

  const regrowTrees = (nextTick: number): void => {
    runNaturalTreeRegrowth({
      terrain: world.terrain,
      biome: world.biome,
      nodes: resourceNodes,
      tick: nextTick,
      isBlocked: (tileX, tileY) =>
        Boolean(buildings.getAtTile(tileX, tileY) || stockpiles.atTile(tileX, tileY)),
    });
  };

  const regrowForage = (nextTick: number): void => {
    if (nextTick % (TICKS_PER_DAY * 7) !== 0) return;
    const season = calendarFromTick(nextTick).season;
    if (season === "Winter") return;
    for (const building of buildings.all()) {
      if (building.defId !== BUILDING_FORAGER || building.state !== "built") continue;
      const existing = resourceNodes
        .byKind("berryBush")
        .filter(
          (node) =>
            manhattan(node.tileX, node.tileY, building.deliveryTileX, building.deliveryTileY) <=
            building.radius,
        ).length;
      if (existing >= 8) continue;
      for (let offsetY = -building.radius; offsetY <= building.radius; offsetY++) {
        let planted = false;
        for (let offsetX = -building.radius; offsetX <= building.radius; offsetX++) {
          if (Math.abs(offsetX) + Math.abs(offsetY) > building.radius) continue;
          const tileX = building.deliveryTileX + offsetX;
          const tileY = building.deliveryTileY + offsetY;
          if (!world.costGrid.isWalkable(tileX, tileY)) continue;
          if (
            resourceNodes.getAtTile(tileX, tileY) ||
            buildings.getAtTile(tileX, tileY) ||
            stockpiles.atTile(tileX, tileY)
          )
            continue;
          resourceNodes.create({
            kind: "berryBush",
            tileX,
            tileY,
            hits: 1,
            maxHits: 1,
            dropResource: "resource.berry",
            dropCount: 2,
            createdTick: nextTick,
            matureTick: nextTick,
          });
          planted = true;
          break;
        }
        if (planted) break;
      }
    }
  };

  const regrowHerbs = (nextTick: number): void => {
    if (nextTick % (TICKS_PER_DAY * 7) !== 0) return;
    const season = calendarFromTick(nextTick).season;
    if (season === "Winter") return;
    for (const building of buildings.all()) {
      if (building.defId !== BUILDING_HERBALIST_HUT || building.state !== "built") continue;
      const existing = resourceNodes
        .byKind("herb")
        .filter(
          (node) =>
            manhattan(node.tileX, node.tileY, building.deliveryTileX, building.deliveryTileY) <=
            building.radius,
        ).length;
      if (existing >= 8) continue;
      const candidates: { x: number; y: number; order: number }[] = [];
      let order = 0;
      for (let offsetY = -building.radius; offsetY <= building.radius; offsetY++) {
        for (let offsetX = -building.radius; offsetX <= building.radius; offsetX++) {
          if (Math.abs(offsetX) + Math.abs(offsetY) > building.radius) continue;
          const tileX = building.deliveryTileX + offsetX;
          const tileY = building.deliveryTileY + offsetY;
          if (!world.costGrid.isWalkable(tileX, tileY)) continue;
          if (
            resourceNodes.getAtTile(tileX, tileY) ||
            buildings.getAtTile(tileX, tileY) ||
            stockpiles.atTile(tileX, tileY)
          ) {
            order += 1;
            continue;
          }
          candidates.push({ x: tileX, y: tileY, order });
          order += 1;
        }
      }
      if (candidates.length === 0) continue;
      const start = (building.id + nextTick) % candidates.length;
      candidates.sort(
        (left, right) =>
          ((left.order - start + candidates.length) % candidates.length) -
          ((right.order - start + candidates.length) % candidates.length),
      );
      const chosen = candidates[0];
      if (!chosen) continue;
      resourceNodes.create({
        kind: "herb",
        tileX: chosen.x,
        tileY: chosen.y,
        hits: 1,
        maxHits: 1,
        dropResource: RESOURCE_HERBS,
        dropCount: 1,
        createdTick: nextTick,
        matureTick: null,
      });
    }
  };

  const emitDailyWarnings = (nextTick: number, absoluteDay: number, temperatureC: number): void => {
    const livingCitizens = readCitizens().filter((citizen) => citizen.lifeStage !== "dead");
    const population = livingCitizens.length;
    const food =
      stockpiles.countEdible(resourceCatalog) + buildings.countInternalEdible(resourceCatalog);
    const firewood =
      stockpiles.countResource(RESOURCE_FIREWOOD) +
      buildings.countInternalResource(RESOURCE_FIREWOOD) +
      buildings.countFuelOnHand();
    const buildingList = buildings.all();
    const stockpileList = sim.getStockpiles();
    const homes = buildingList.filter(
      (building) => building.capacity > 0 && building.state === "built",
    );
    const housedCapacity = homes.reduce((sum, building) => sum + building.capacity, 0);
    const noFuelHomes = homes.filter(
      (building) => building.fuelCapacity > 0 && building.fuelOnHand <= 0,
    );
    const assignedBuilding = buildingList.find((building) => building.assignedWorkers > 0) ?? null;
    const activeWork = jobs
      .active()
      .some(
        (job) =>
          job.kind === "workplaceWork" || job.kind === "buildingGather" || job.kind === "treat",
      );
    const blockedStorage =
      buildingList.find((building) => building.status === "storage blocked") ?? null;
    const sickCitizen = livingCitizens.find((citizen) => citizen.sick) ?? null;
    const staffedHealer =
      buildingList.find(
        (building) =>
          building.defId === BUILDING_HEALER_HOUSE &&
          building.state === "built" &&
          building.assignedWorkers > 0,
      ) ?? null;
    const herbs =
      stockpiles.countResource(RESOURCE_HERBS) + buildings.countInternalResource(RESOURCE_HERBS);

    if (population > 0 && food < population * 5) {
      emitWarning(
        "low-food",
        absoluteDay,
        nextTick,
        "food stores are low",
        foodWarningSource(livingCitizens, buildingList, stockpileList, resourceCatalog),
      );
    }
    if (
      homes.length > 0 &&
      temperatureC < 5 &&
      (firewood < Math.max(1, homes.length * 2) || noFuelHomes.length > 0)
    ) {
      emitWarning(
        "low-fuel",
        absoluteDay,
        nextTick,
        "fuel stores are low",
        buildingWarningSource(noFuelHomes[0] ?? homes[0]),
      );
    }
    if (temperatureC < 0 && noFuelHomes.length > 0) {
      emitWarning(
        "no-fuel",
        absoluteDay,
        nextTick,
        "homes have no fuel",
        buildingWarningSource(noFuelHomes[0]),
      );
    }
    if (population > housedCapacity) {
      emitWarning(
        "homeless",
        absoluteDay,
        nextTick,
        "housing is short",
        citizenWarningSource(firstHomelessCitizen(livingCitizens)),
      );
    }
    if (assignedBuilding && !activeWork) {
      emitWarning(
        "idle-workers",
        absoluteDay,
        nextTick,
        "assigned workers are idle",
        buildingWarningSource(assignedBuilding),
      );
    }
    if (blockedStorage) {
      emitWarning(
        "blocked-storage",
        absoluteDay,
        nextTick,
        "storage is blocked",
        buildingWarningSource(blockedStorage),
      );
    }
    if (sickCitizen && staffedHealer && herbs <= 0) {
      emitWarning(
        "no-herbs",
        absoluteDay,
        nextTick,
        "healers need herbs",
        buildingWarningSource(staffedHealer),
      );
    }
  };

  const emitWarning = (
    warningKind: WarningKind,
    absoluteDay: number,
    tickForWarning: number,
    message: string,
    source: WarningSource = {},
  ): void => {
    if (notifications.isSnoozed(warningKind, absoluteDay)) return;
    const duplicate = notifications.all().some((notification) => {
      if (notification.warningKind !== warningKind) return false;
      return absoluteDayFromTick(notification.tick) === absoluteDay;
    });
    if (duplicate) return;
    notifications.emit({
      kind: warningKind,
      warningKind,
      tick: tickForWarning,
      message,
      ...source,
    });
  };

  const sim: Sim = {
    tickOnce(): void {
      if (disposed) return;
      installed.update(TICK_DURATION_S);
      const nextTick = (tick + 1) >>> 0;
      weather.update({
        tick: nextTick,
        rollSeed: world.seed,
        notifications,
        cropBuildings: buildings.all(),
      });
      activateDueOutbreaks(nextTick);
      activateDueTornadoes(nextTick);
      floods.update(nextTick);
      const fireResult = fires.update({
        tick: nextTick,
        rng: world.rng,
        terrain: world.terrain,
        costGrid: world.costGrid,
        markTileDirty: world.markTileDirty,
        nodes: resourceNodes,
        buildings,
        notifications,
      });
      for (const fire of fireResult.spread) emitFireAlert(fire, nextTick);
      for (const result of fireResult.destroyedBuildings)
        handleFireDestroyedBuilding(result, nextTick);
      const temperatureC = effectiveTemperatureAtTick(nextTick);
      if (!coldWarningEmitted && temperatureC < 0) {
        coldWarningEmitted = true;
        notifications.emit({
          kind: "cold",
          eventKind: "system",
          severity: "yellow",
          citizenId: null,
          tick: nextTick,
          message: "temperature below freezing (" + formatTemperatureC(temperatureC) + ")",
        });
      }
      runSurvivalDailyTick(nextTick);
      const quarantineResult = quarantine.update(nextTick);
      if (quarantineResult.ended) emitQuarantineEnded(nextTick);
      trade.update({ tick: nextTick, buildings: buildings.all(), rng: world.rng, notifications });
      // Re-assign professions monthly after lifecycle changes
      if (nextTick !== 0 && nextTick % TICKS_PER_MONTH === 0) {
        const adultEntities = citizens
          .ids()
          .map((cid) => citizens.getEntity(cid))
          .filter((entity): entity is Entity => {
            if (!entity) return false;
            const identity = entity.getComponent(Identity);
            return (
              identity !== null && identity.lifeStage === "adult" && identity.deceasedAt === null
            );
          });
        professions.assignProfessions(adultEntities);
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
      const environment = environmentFromTick(tick, coldWarningEmitted, climateRegion);
      const weatherTemperatureModifier = weather.temperatureModifierC(tick);
      return {
        ...environment,
        temperatureC: environment.temperatureC + weatherTemperatureModifier,
        tileHeatC: environment.tileHeatC + weatherTemperatureModifier,
      };
    },
    getActiveWeatherEvents(): readonly WeatherEventSnapshot[] {
      return weather.getActiveEvents(tick);
    },
    getWeatherStatus(): string | null {
      return weatherEventsStatusText(weather.getActiveEvents(tick), tick);
    },
    getOutbreakStatus(): OutbreakStatusSnapshot {
      return outbreak.status(tick);
    },
    getQuarantineStatus(): QuarantineStatusSnapshot {
      return quarantine.status(tick);
    },
    getTileHeat(tileX: number, tileY: number): number {
      return effectiveTileHeatAtTick(tick, tileX, tileY);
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
        case "igniteFire":
          return sim.commandIgniteFire(command);
        case "triggerTornado":
          return sim.commandTriggerTornado(command);
        case "triggerFlood":
          return sim.commandTriggerFlood(command);
        case "triggerOutbreak":
          return sim.commandTriggerOutbreak(command);
        case "setQuarantine":
          return sim.commandSetQuarantine(command.active);
        case "setBuildingWorkers":
          return sim.commandSetBuildingWorkers(command.buildingId, command.workers);
        case "snoozeWarning":
          return sim.commandSnoozeWarning(command.warningKind);
        case "setProfessionQuota":
          return sim.commandSetProfessionQuota(command.professionId, command.target);
        case "trade":
          return sim.commandTrade(command);
        case "setResourceLimit":
          return sim.commandSetResourceLimit(command.resourceId, command.cap);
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
    getFires(): FireSnapshot[] {
      return fires.active();
    },
    getFire(fireId: number): FireSnapshot | null {
      return fires.get(fireId);
    },
    getFireAtTile(tileX: number, tileY: number): FireSnapshot | null {
      return fires.getAtTile(tileX, tileY);
    },
    getScheduledTornadoes(): readonly TornadoEventSnapshot[] {
      return tornadoes.scheduledEvents();
    },
    getTornadoReports(): readonly TornadoDamageReportSnapshot[] {
      return tornadoes.recentReports();
    },
    getFloodedTiles(): readonly FloodTileSnapshot[] {
      return floods.active(tick);
    },
    getFloodAtTile(tileX: number, tileY: number): FloodTileSnapshot | null {
      return floods.getAtTile(tileX, tileY, tick);
    },
    getFloodReports(): readonly FloodReportSnapshot[] {
      return floods.recentReports();
    },
    getFloodStatus(): FloodStatusSnapshot {
      return floods.status(tick);
    },
    getFloodStatusText(): string | null {
      return floodStatusText(floods.status(tick));
    },
    getFishStocks(): FishStockSnapshot[] {
      return world.fishStocks.all();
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
    getHouseholds(): HouseholdSnapshot[] {
      return households.all();
    },
    getHousehold(householdId: number): HouseholdSnapshot | null {
      return households.get(householdId);
    },
    getPopulationStats(): PopulationStatsSnapshot {
      return populationStats.snapshot();
    },
    getGraphStats(): GraphStatsSnapshot {
      return graphStats.snapshot();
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
      if (building.capacity > 0) ensureBuildingHousehold(building, buildings, households);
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
      cleanupRemovedBuilding(result);
      buildings.createRefunds(looseItems, result.refunds);
      return true;
    },
    commandIgniteFire(input: FireIgnitionCommandInput): boolean {
      return igniteFireAt(input.tileX, input.tileY, input.intensity, input.cause) !== null;
    },
    commandTriggerTornado(input: TornadoTriggerCommandInput = {}): boolean {
      return triggerTornado(input);
    },
    commandTriggerFlood(input: FloodTriggerCommandInput = {}): boolean {
      return triggerFlood(input);
    },
    commandTriggerOutbreak(input: OutbreakTriggerCommandInput = {}): boolean {
      return triggerOutbreak(input);
    },
    commandSetQuarantine(active: boolean): boolean {
      const changed = quarantine.setActive(active, tick);
      if (changed) emitQuarantineToggle(active, tick);
      return true;
    },
    getPathfindingDiagnostics(): PathfindingDiagnostics {
      return pathfinding.diagnostics();
    },
    getLatestNotification(): CitizenNotification | null {
      return notifications.latest();
    },
    getNotifications(): CitizenNotification[] {
      return [...notifications.all()];
    },
    getWarnings(): CitizenNotification[] {
      return [...notifications.warnings()];
    },
    commandSetBuildingWorkers(buildingId: number, workers: number): boolean {
      return buildings.setAssignedWorkers(buildingId, workers) !== null;
    },
    commandSnoozeWarning(warningKind: WarningKind): boolean {
      notifications.snooze(warningKind, absoluteDayFromTick(tick), 30);
      return true;
    },
    getProfessionQuotas(): readonly ProfessionQuota[] {
      return professions.getAllQuotas();
    },
    commandSetProfessionQuota(professionId: string, target: number): boolean {
      professions.setQuota(professionId, target);
      const adultEntities = citizens
        .ids()
        .map((cid) => citizens.getEntity(cid))
        .filter((entity): entity is Entity => {
          if (!entity) return false;
          const identity = entity.getComponent(Identity);
          return (
            identity !== null && identity.lifeStage === "adult" && identity.deceasedAt === null
          );
        });
      professions.assignProfessions(adultEntities);
      return true;
    },
    getTradeState(): TradeStateSnapshot {
      return trade.snapshot();
    },
    commandTrade(input: TradeCommandInput): boolean {
      return trade.executeTrade(input, {
        tick,
        countResource: countTradableResource,
        takeResource: takeTradableResource,
        canStoreDock: (dockBuildingId, resourceId, count) =>
          buildings.canStoreInternal(dockBuildingId, resourceId, count, resourceCatalog),
        storeDock: (dockBuildingId, resourceId, count) =>
          buildings.storeInternal(dockBuildingId, resourceId, count, resourceCatalog),
        notifications,
      });
    },
    getCropOptions(): readonly CropUnlockSnapshot[] {
      return trade.cropOptions();
    },
    getResourceLimits(): readonly ResourceLimitStatusSnapshot[] {
      return resourceLimits.status(
        resourceCatalog.all().map((resource) => resource.id),
        countResourceTotal,
      );
    },
    commandSetResourceLimit(resourceId: string, cap: number | null): boolean {
      resourceLimits.set(resourceId, cap);
      return true;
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
          world.fishStocks.all(),
          looseItems.all(),
          sim.getStockpiles(),
          buildings.all(),
          households.all(),
          citizenSnapshots,
          citizens,
          jobs.all(),
          reservations,
          world.rng.drawCount(),
          tick,
          coldWarningEmitted,
          scenarioRuntime,
          notifications,
          populationStats,
          graphStats,
          professions,
          trade,
          weather,
          fires,
          tornadoes,
          floods,
          outbreak,
          quarantine,
          resourceLimits,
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
      households.clear();
      jobs.clear();
      reservations.clear();
      fires.clear();
      tornadoes.clear();
      floods.clear();
      outbreak.clear();
      quarantine.clear();
      installed.dispose();
    },
  };

  function triggerTornado(input: TornadoTriggerCommandInput): boolean {
    const event = tornadoes.schedule(input, world.terrain, tick);
    emitTornadoWarning(event, tick);
    if (event.targetTick <= tick) activateDueTornadoes(tick);
    return true;
  }

  function activateDueTornadoes(targetTick: number): void {
    const result = tornadoes.update({
      tick: targetTick,
      terrain: world.terrain,
      costGrid: world.costGrid,
      markTileDirty: world.markTileDirty,
      nodes: resourceNodes,
      buildings,
    });
    for (const report of result.reports) emitTornadoDamageReport(report, targetTick);
    for (const destroyed of result.destroyedBuildings)
      handleTornadoDestroyedBuilding(destroyed, targetTick);
  }

  function triggerFlood(input: FloodTriggerCommandInput): boolean {
    const report = floods.trigger(input, {
      tick,
      terrain: world.terrain,
      buildings,
    });
    notifications.emit({
      kind: "flood",
      eventKind: "flood",
      severity: report.ruinedCrops > 0 ? "orange" : "yellow",
      tick,
      buildingId: report.ruinedCropBuildingIds[0] ?? null,
      message: floodReportMessage(report),
    });
    return true;
  }

  function triggerOutbreak(input: OutbreakTriggerCommandInput): boolean {
    const targetTick =
      input.targetTick === undefined ? tick : Math.max(0, Math.trunc(input.targetTick));
    const citizenId =
      input.citizenId === undefined ? null : Math.max(0, Math.trunc(input.citizenId)) || null;
    outbreak.scheduleOutbreak(targetTick, citizenId);
    if (targetTick <= tick) activateDueOutbreaks(tick);
    return true;
  }

  function emitTornadoWarning(event: TornadoEventSnapshot, notificationTick: number): void {
    notifications.emit({
      kind: "tornado",
      eventKind: "tornado",
      severity: "orange",
      tick: notificationTick,
      tileX: event.startX,
      tileY: event.startY,
      message: tornadoWarningMessage(event),
    });
  }

  function emitTornadoDamageReport(
    report: TornadoDamageReportSnapshot,
    notificationTick: number,
  ): void {
    notifications.emit({
      kind: "tornado",
      eventKind: "tornado",
      severity: report.damagedBuildings > 0 ? "red" : "yellow",
      tick: notificationTick,
      buildingId: report.damagedBuildingIds[0] ?? null,
      tileX: report.endX,
      tileY: report.endY,
      message: tornadoDamageReportMessage(report),
    });
  }

  function handleTornadoDestroyedBuilding(
    result: NonNullable<ReturnType<typeof buildings.demolish>>,
    notificationTick: number,
  ): void {
    cleanupRemovedBuilding(result);
    notifications.emit({
      kind: "tornado",
      eventKind: "tornado",
      severity: "red",
      buildingId: result.building.id,
      tileX: result.building.deliveryTileX,
      tileY: result.building.deliveryTileY,
      tick: notificationTick,
      message: result.building.name + " #" + result.building.id + " was destroyed by tornado",
    });
  }

  function activateDueOutbreaks(targetTick: number): void {
    const result = outbreak.update(targetTick);
    for (const event of result.activated) {
      const patient = seedOutbreakPatient(event, targetTick);
      emitOutbreakAlert(event, patient, targetTick);
    }
  }

  function seedOutbreakPatient(
    event: OutbreakEventSnapshot,
    notificationTick: number,
  ): {
    readonly citizenId: number;
    readonly name: string;
    readonly tileX: number;
    readonly tileY: number;
    readonly newlySick: boolean;
  } | null {
    const preferred =
      event.sourceCitizenId === null ? null : citizens.getEntity(event.sourceCitizenId);
    const patient =
      (preferred && livingCitizenCanSeed(preferred) ? preferred : null) ??
      citizenEntities(citizens).find(livingCitizenCanSeed) ??
      null;
    if (!patient) return null;
    const identity = patient.getComponent(Identity);
    const needs = patient.getComponent(Needs);
    const position = patient.getComponent(Position);
    if (!identity || !needs || !position) return null;
    const newlySick = startSickness(needs, notificationTick);
    if (newlySick) {
      recomputeHealthForCitizen(identity, needs);
      quarantine.recordNewSickness(notificationTick);
      notifications.emit({
        kind: "sick",
        eventKind: "sick",
        severity: "orange",
        citizenId: identity.citizenId,
        tileX: position.tileX,
        tileY: position.tileY,
        tick: notificationTick,
        message: identity.name + " is sick",
      });
    }
    return {
      citizenId: identity.citizenId,
      name: identity.name,
      tileX: position.tileX,
      tileY: position.tileY,
      newlySick,
    };
  }

  function emitOutbreakAlert(
    _event: OutbreakEventSnapshot,
    patient: {
      readonly citizenId: number;
      readonly name: string;
      readonly tileX: number;
      readonly tileY: number;
    } | null,
    notificationTick: number,
  ): void {
    notifications.emit({
      kind: "outbreak",
      eventKind: "outbreak",
      severity: "orange",
      citizenId: patient?.citizenId ?? null,
      tileX: patient?.tileX ?? null,
      tileY: patient?.tileY ?? null,
      tick: notificationTick,
      message: patient
        ? "Disease outbreak reported: " + patient.name + " is sick"
        : "Disease outbreak reported",
    });
  }

  function emitQuarantineToggle(active: boolean, notificationTick: number): void {
    notifications.emit({
      kind: "quarantine",
      eventKind: "quarantine",
      severity: active ? "orange" : "info",
      tick: notificationTick,
      message: active ? "Quarantine declared; citizens will stay home" : "Quarantine lifted",
    });
  }

  function emitQuarantineEnded(notificationTick: number): void {
    notifications.emit({
      kind: "quarantine",
      eventKind: "quarantine",
      severity: "info",
      tick: notificationTick,
      message: "Quarantine ended after 7 days with no new sickness",
    });
  }

  function igniteFireAt(
    tileX: number,
    tileY: number,
    intensity = 6,
    cause: FireIgnitionCause = "test",
  ): FireSnapshot | null {
    const x = Math.trunc(tileX);
    const y = Math.trunc(tileY);
    if (!world.terrain.inBounds(x, y)) return null;
    if (world.terrain.get(x, y) === TILE_WATER) return null;
    const building = buildings.getAtTile(x, y);
    const existing = fires.getAtTile(x, y);
    const fire = fires.ignite({
      tileX: x,
      tileY: y,
      tick,
      intensity,
      cause,
      buildingId: building?.id ?? null,
    });
    if (fire && !existing) emitFireAlert(fire, tick);
    return fire;
  }

  function emitFireAlert(fire: FireSnapshot, notificationTick: number): void {
    const building =
      fire.buildingId === null
        ? buildings.getAtTile(fire.tileX, fire.tileY)
        : buildings.get(fire.buildingId);
    const duplicate = notifications
      .all()
      .some((notification) => notification.kind === "fire" && notification.fireId === fire.id);
    if (duplicate) return;
    notifications.emit({
      kind: "fire",
      eventKind: "fire",
      severity: "red",
      fireId: fire.id,
      buildingId: building?.id ?? null,
      tileX: fire.tileX,
      tileY: fire.tileY,
      tick: notificationTick,
      message: fireAlertMessage(fire, building),
    });
  }

  function handleFireDestroyedBuilding(
    result: NonNullable<ReturnType<typeof buildings.demolish>>,
    notificationTick: number,
  ): void {
    cleanupRemovedBuilding(result);
    notifications.emit({
      kind: "fire",
      eventKind: "fire",
      severity: "red",
      buildingId: result.building.id,
      tileX: result.building.deliveryTileX,
      tileY: result.building.deliveryTileY,
      tick: notificationTick,
      message: result.building.name + " #" + result.building.id + " was lost to fire",
    });
  }

  function cleanupRemovedBuilding(
    result: NonNullable<ReturnType<typeof buildings.demolish>>,
  ): void {
    households.removeByBuildingId(result.building.id);
    clearDemolishedHomeAssignments(result.occupantIds, citizens, households);
    cancelConstructionJobs(result.building.id, citizens, jobs, reservations, looseItems);
    for (const tile of result.footprintTiles) {
      world.costGrid.setCostForSyntheticEdit(
        tile.x,
        tile.y,
        terrainCost(world.terrain.get(tile.x, tile.y)),
      );
    }
  }

  function takeTradableResource(resourceId: string, count: number): boolean {
    let remaining = Math.max(0, Math.trunc(count));
    if (remaining <= 0) return true;
    if (countTradableResource(resourceId) < remaining) return false;
    for (const zone of stockpiles.all().sort((left, right) => left.id - right.id)) {
      for (let slotIndex = 0; slotIndex < zone.slots.length && remaining > 0; slotIndex += 1) {
        const slot = zone.slots[slotIndex];
        if (!slot || slot.resourceId !== resourceId || slot.count <= 0) continue;
        const taken = stockpiles.take(zone.id, slotIndex, Math.min(remaining, slot.count));
        if (taken?.resourceId === resourceId) remaining -= taken.count;
      }
      if (remaining <= 0) return true;
    }
    for (const building of buildings.all().sort((left, right) => left.id - right.id)) {
      if (remaining <= 0) return true;
      const held = buildings.internalCount(building.id, resourceId);
      if (held <= 0) continue;
      const taken = buildings.takeInternal(building.id, resourceId, Math.min(remaining, held));
      if (taken?.resourceId === resourceId) remaining -= taken.count;
    }
    return remaining <= 0;
  }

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
  readonly households: ReturnType<typeof createHouseholdRegistry>;
  readonly jobs: ReturnType<typeof createJobQueue>;
  readonly reservations: ReservationLedger;
  readonly buildingCatalog: ReturnType<typeof createBuildingCatalog>;
  readonly pathfinding: PathfindingService;
  readonly notifications: NotificationCenter;
  readonly populationStats: ReturnType<typeof createPopulationStatsRegistry>;
  readonly graphStats: ReturnType<typeof createGraphStatsRegistry>;
  readonly professions: ProfessionAssignment;
  readonly resourceLimits: ReturnType<typeof createResourceLimits>;
  readonly trade: ReturnType<typeof createTradeManager>;
}): void {
  const runtime = options.snapshot.runtime;
  options.resourceNodes.restore(runtime.resourceNodes as readonly ResourceNodeSnapshot[]);
  options.looseItems.restore(runtime.looseItems);
  options.stockpiles.restore(runtime.stockpiles as readonly StockpileZoneSnapshot[]);
  options.buildings.restore(runtime.buildings as BuildingSnapshot[]);
  options.households.restore(runtime.households as readonly HouseholdSnapshot[]);
  wrapHomesIntoHouseholds(options.buildings, options.households, runtime.citizenHomes);
  restoreBuildingCosts(options.world, options.buildings.all(), options.buildingCatalog);
  options.jobs.restore(runtime.jobs as unknown as readonly JobSnapshot[]);
  options.reservations.restore(runtime.reservations);
  options.notifications.restore(
    runtime.notifications as unknown as readonly CitizenNotification[],
    runtime.notificationSnoozes as never,
  );
  options.populationStats.restore(runtime.populationStats);
  options.graphStats.restore(runtime.graphStats);
  if (runtime.professions) {
    options.professions.restore(runtime.professions);
  }
  options.resourceLimits.restore(runtime.resourceLimits);
  options.trade.restore(runtime.trade);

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
    spawned.identity.lifeStage = (identity?.lifeStage ??
      spawned.identity.lifeStage) as typeof spawned.identity.lifeStage;
    spawned.identity.professionId = identity?.professionId ?? null;
    spawned.identity.partnerId = identity?.partnerId ?? null;
    spawned.identity.householdId = identity?.householdId ?? null;
    spawned.identity.parentIds = restoreParentIds(identity?.parentIds);
    spawned.identity.bornAt = identity?.bornAt ?? null;
    spawned.identity.lifespanYears = identity?.lifespanYears ?? null;
    spawned.identity.deceasedAt = identity?.deceasedAt ?? null;
    spawned.identity.deathCause = restoreDeathCause(identity?.deathCause);
    spawned.identity.corpseUntil = identity?.corpseUntil ?? null;
    spawned.identity.pregnant = identity?.pregnant ?? false;
    spawned.identity.gestationStart = identity?.gestationStart ?? null;
    spawned.identity.lastBirth = identity?.lastBirth ?? null;
    spawned.identity.followCitizenId = identity?.followCitizenId ?? null;
    spawned.identity.toolDurability = clampToolDurability(
      identity?.toolDurability ?? spawned.identity.toolDurability,
    );
    spawned.identity.clothingDurability = clampClothingDurability(
      identity?.clothingDurability ?? spawned.identity.clothingDurability,
    );
    spawned.identity.schoolAttendanceDays = Math.max(
      0,
      Math.trunc(identity?.schoolAttendanceDays ?? 0),
    );
    spawned.identity.schoolEligibleDays = Math.max(
      0,
      Math.trunc(identity?.schoolEligibleDays ?? 0),
    );
    spawned.identity.educated = identity?.educated ?? false;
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
      spawned.needs.hungerAccumulator = needs.hungerAccumulator ?? 0;
      spawned.needs.starvationQuarters = needs.starvationQuarters ?? 0;
      spawned.needs.coldQuarters = needs.coldQuarters ?? 0;
      spawned.needs.health = Math.min(
        10,
        Math.max(0, Math.trunc(needs.health ?? spawned.needs.health)),
      );
      spawned.needs.healthDrivers = [...normalizeHealthDrivers(needs.healthDrivers)];
      spawned.needs.sick = needs.sick ?? false;
      spawned.needs.sickStart = needs.sickStart ?? null;
      spawned.needs.sickDurationTicks = Math.max(0, Math.trunc(needs.sickDurationTicks ?? 0));
      spawned.needs.treatedAt = needs.treatedAt ?? null;
      spawned.needs.treatmentsReceived = Math.max(0, Math.trunc(needs.treatmentsReceived ?? 0));
      spawned.needs.happiness = clampHappiness(needs.happiness ?? spawned.needs.happiness);
      spawned.needs.happinessDrivers = [...normalizeHappinessDrivers(needs.happinessDrivers)];
      spawned.needs.spiritualSatisfaction = clampSpiritualSatisfaction(
        needs.spiritualSatisfaction ?? spawned.needs.spiritualSatisfaction,
      );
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
      spawned.home.householdId =
        home.householdId ??
        (home.homeId === null ? null : (options.buildings.get(home.homeId)?.householdId ?? null));
      spawned.home.atHome = home.atHome;
      spawned.home.homelessWarningDay = home.homelessWarningDay ?? spawned.home.homelessWarningDay;
      spawned.identity.householdId = spawned.home.householdId;
      if (spawned.home.householdId !== null) {
        options.households.addMember(spawned.home.householdId, spawned.identity.citizenId);
      }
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

function restoreParentIds(value: readonly number[] | null | undefined): [number, number] | null {
  if (!value || value.length < 2) return null;
  const left = value[0] ?? 0;
  const right = value[1] ?? 0;
  if (left <= 0 || right <= 0) return null;
  return [left >>> 0, right >>> 0];
}

function restoreDeathCause(value: unknown): Identity["deathCause"] {
  if (
    value === "oldAge" ||
    value === "cold" ||
    value === "starvation" ||
    value === "sickness" ||
    value === "accident"
  ) {
    return value;
  }
  return null;
}

function ensureBuildingHousehold(
  building: BuildingSnapshot,
  buildings: ReturnType<typeof createBuildingRegistry>,
  households: ReturnType<typeof createHouseholdRegistry>,
): HouseholdSnapshot | null {
  if (building.capacity <= 0) return null;
  const household = households.ensureForBuilding(building.id, building.householdId);
  if (building.householdId !== household.id) buildings.setHouseholdId(building.id, household.id);
  for (const citizenId of building.occupantIds) households.addMember(household.id, citizenId);
  const refreshed = households.get(household.id) ?? household;
  buildings.setOvercrowded(building.id, refreshed.memberIds.length > building.capacity);
  return refreshed;
}

function wrapHomesIntoHouseholds(
  buildings: ReturnType<typeof createBuildingRegistry>,
  households: ReturnType<typeof createHouseholdRegistry>,
  citizenHomes: SnapshotRuntimeState["citizenHomes"],
): void {
  const homesByBuildingId = new Map<number, number[]>();
  for (const home of citizenHomes) {
    if (home.homeId === null) continue;
    const members = homesByBuildingId.get(home.homeId) ?? [];
    members.push(home.citizenId);
    homesByBuildingId.set(home.homeId, members);
  }

  for (const building of buildings.all()) {
    if (building.capacity <= 0) continue;
    const household = ensureBuildingHousehold(building, buildings, households);
    if (!household) continue;
    for (const citizenId of homesByBuildingId.get(building.id) ?? [])
      households.addMember(household.id, citizenId);
    const refreshed = households.get(household.id);
    buildings.setOvercrowded(building.id, (refreshed?.memberIds.length ?? 0) > building.capacity);
  }
}

function clearDemolishedHomeAssignments(
  occupantIds: readonly number[],
  citizens: ReturnType<typeof createCitizenRegistry>,
  households: ReturnType<typeof createHouseholdRegistry>,
): void {
  for (const citizenId of occupantIds) {
    const entity = citizens.getEntity(citizenId);
    const home = entity?.getComponent(Home);
    const identity = entity?.getComponent(Identity);
    if (home?.householdId !== null && home?.householdId !== undefined) {
      households.removeMember(home.householdId, citizenId);
    }
    if (home) {
      home.homeId = null;
      home.householdId = null;
      home.atHome = false;
    }
    if (identity) identity.householdId = null;
  }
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

function absoluteDayFromTick(tick: number): number {
  return Math.trunc(Math.max(0, tick) / TICKS_PER_DAY) + 1;
}

interface WarningSource {
  readonly citizenId?: number | null;
  readonly buildingId?: number | null;
  readonly tileX?: number | null;
  readonly tileY?: number | null;
}

function foodWarningSource(
  citizens: readonly CitizenRenderSnapshot[],
  buildings: readonly BuildingSnapshot[],
  stockpiles: readonly StockpileZoneSnapshot[],
  resourceCatalog: ReturnType<typeof createResourceCatalog>,
): WarningSource {
  const foodBuilding = buildings.find((building) =>
    building.internalInventory.some(
      (line) => line.count > 0 && resourceCatalog.isEdible(line.resourceId),
    ),
  );
  if (foodBuilding) return buildingWarningSource(foodBuilding);

  const granary = buildings.find(
    (building) => building.defId === BUILDING_GRANARY && building.state === "built",
  );
  if (granary) return buildingWarningSource(granary);

  const stockpileTile =
    firstFoodStockpileTile(stockpiles, resourceCatalog) ?? firstStockpileTile(stockpiles);
  if (stockpileTile) return { tileX: stockpileTile.x, tileY: stockpileTile.y };

  return citizenWarningSource(citizens[0] ?? null);
}

function buildingWarningSource(building: BuildingSnapshot | null | undefined): WarningSource {
  return building
    ? { buildingId: building.id, tileX: building.deliveryTileX, tileY: building.deliveryTileY }
    : {};
}

function citizenWarningSource(citizen: CitizenRenderSnapshot | null | undefined): WarningSource {
  return citizen ? { citizenId: citizen.id, tileX: citizen.tileX, tileY: citizen.tileY } : {};
}

function firstHomelessCitizen(
  citizens: readonly CitizenRenderSnapshot[],
): CitizenRenderSnapshot | null {
  return citizens.find((citizen) => citizen.homeId === null) ?? citizens[0] ?? null;
}

function firstFoodStockpileTile(
  stockpiles: readonly StockpileZoneSnapshot[],
  resourceCatalog: ReturnType<typeof createResourceCatalog>,
): { readonly x: number; readonly y: number } | null {
  for (const stockpile of stockpiles) {
    for (let slotIndex = 0; slotIndex < stockpile.slots.length; slotIndex += 1) {
      const slot = stockpile.slots[slotIndex];
      if (!slot?.resourceId || slot.count <= 0 || !resourceCatalog.isEdible(slot.resourceId))
        continue;
      return stockpileSlotTile(stockpile, slotIndex);
    }
  }
  return null;
}

function firstStockpileTile(
  stockpiles: readonly StockpileZoneSnapshot[],
): { readonly x: number; readonly y: number } | null {
  const stockpile = stockpiles[0];
  return stockpile ? { x: stockpile.x, y: stockpile.y } : null;
}

function stockpileSlotTile(
  stockpile: StockpileZoneSnapshot,
  slotIndex: number,
): { readonly x: number; readonly y: number } {
  return {
    x: stockpile.x + (slotIndex % stockpile.w),
    y: stockpile.y + Math.trunc(slotIndex / stockpile.w),
  };
}

function runtimeSnapshot(
  resourceNodes: readonly ResourceNodeSnapshot[],
  fishStocks: readonly FishStockSnapshot[],
  looseItems: readonly LooseItemSnapshot[],
  stockpiles: readonly StockpileZoneSnapshot[],
  buildings: readonly BuildingSnapshot[],
  households: readonly HouseholdSnapshot[],
  citizens: readonly CitizenRenderSnapshot[],
  citizenRegistry: ReturnType<typeof createCitizenRegistry>,
  jobs: readonly JobSnapshot[],
  reservations: ReservationLedger,
  rngDraws: number,
  tick: number,
  coldWarningEmitted: boolean,
  scenario: SnapshotRuntimeState["scenario"],
  notifications: NotificationCenter,
  populationStats: ReturnType<typeof createPopulationStatsRegistry>,
  graphStats: ReturnType<typeof createGraphStatsRegistry>,
  professions: ProfessionAssignment,
  trade: ReturnType<typeof createTradeManager>,
  weather: ReturnType<typeof createWeatherEventState>,
  fires: ReturnType<typeof createFireState>,
  tornadoes: ReturnType<typeof createTornadoState>,
  floods: ReturnType<typeof createFloodState>,
  outbreak: ReturnType<typeof createOutbreakState>,
  quarantine: ReturnType<typeof createQuarantinePolicy>,
  resourceLimits: ReturnType<typeof createResourceLimits>,
): SnapshotRuntimeState {
  const citizenIds = citizenRegistry.ids();
  const environment = environmentFromTick(tick, coldWarningEmitted, scenario?.climate);
  const weatherTemperatureModifier = weather.temperatureModifierC(tick);
  return {
    calendar: calendarFromTick(tick),
    environment: {
      ...environment,
      temperatureC: environment.temperatureC + weatherTemperatureModifier,
      tileHeatC: environment.tileHeatC + weatherTemperatureModifier,
    },
    scenario,
    resourceNodes,
    fishStocks,
    looseItems,
    stockpiles,
    buildings,
    households,
    rngDraws,
    citizenHomes: citizenIds
      .map((citizenId) => {
        const home = citizenRegistry.getEntity(citizenId)?.getComponent(Home);
        return {
          citizenId,
          homeId: home?.homeId ?? null,
          householdId: home?.householdId ?? null,
          atHome: home?.atHome ?? false,
          homelessWarningDay: home?.homelessWarningDay ?? -1,
        };
      })
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenNeeds: citizens
      .map((citizen) => ({
        citizenId: citizen.id,
        hunger: citizen.hunger,
        cold: citizen.cold,
        hungerAccumulator: citizen.hungerAccumulator,
        starvationQuarters: citizen.starvationQuarters,
        coldQuarters: citizen.coldQuarters,
        health: citizen.health,
        healthDrivers: citizen.healthDrivers.map((driver) => ({ ...driver })),
        sick: citizen.sick,
        sickStart: citizen.sickStart,
        sickDurationTicks: citizen.sickDurationTicks,
        treatedAt: citizen.treatedAt,
        treatmentsReceived: citizen.treatmentsReceived,
        happiness: citizen.happiness,
        happinessDrivers: citizen.happinessDrivers.map((driver) => ({ ...driver })),
        spiritualSatisfaction: citizen.spiritualSatisfaction,
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
    citizenIdentities: citizenIds
      .map((citizenId) => {
        const identity = citizenRegistry.getEntity(citizenId)?.getComponent(Identity);
        return identity
          ? {
              citizenId,
              name: identity.name,
              ageYears: identity.ageYears,
              lifeStage: identity.lifeStage,
              professionId: identity.professionId,
              partnerId: identity.partnerId,
              householdId: identity.householdId,
              parentIds: identity.parentIds,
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
            }
          : {
              citizenId,
              name: "Citizen " + citizenId,
              ageYears: 2,
              lifeStage: "child",
              professionId: null,
              partnerId: null,
              householdId: null,
              parentIds: null,
              bornAt: null,
              lifespanYears: null,
              deceasedAt: null,
              deathCause: null,
              corpseUntil: null,
              pregnant: false,
              gestationStart: null,
              lastBirth: null,
              followCitizenId: null,
              toolDurability: 0,
              clothingDurability: 0,
              schoolAttendanceDays: 0,
              schoolEligibleDays: 0,
              educated: false,
            };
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
    professions: professions.snapshot(),
    trade: trade.snapshot(),
    weather: weather.snapshot(),
    fires: fires.snapshot(),
    tornadoes: tornadoes.snapshot(),
    floods: floods.snapshot(),
    outbreak: outbreak.snapshot(),
    quarantine: quarantine.snapshot(),
    resourceLimits: resourceLimits.snapshot(),
    notifications: notifications.all().map((notification) => ({ ...notification })),
    notificationSnoozes: notifications.snoozes().map((snooze) => ({ ...snooze })),
    populationStats: populationStats.snapshot(),
    graphStats: graphStats.snapshot(),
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

function manhattan(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}

function citizenEntities(citizens: ReturnType<typeof createCitizenRegistry>): Entity[] {
  return citizens
    .ids()
    .map((citizenId) => citizens.getEntity(citizenId))
    .filter((entity): entity is Entity => entity !== null)
    .sort((left, right) => {
      const leftIdentity = left.getComponent(Identity);
      const rightIdentity = right.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });
}

function livingCitizenCanSeed(entity: Entity): boolean {
  const identity = entity.getComponent(Identity);
  const needs = entity.getComponent(Needs);
  return Boolean(identity && needs && identity.lifeStage !== "dead" && !needs.sick);
}

function resourceSourceOrder(
  left:
    | { readonly kind: "building"; readonly buildingId: number; readonly distance: number }
    | {
        readonly kind: "stockpile";
        readonly zoneId: number;
        readonly slotIndex: number;
        readonly distance: number;
      },
  right:
    | { readonly kind: "building"; readonly buildingId: number; readonly distance: number }
    | {
        readonly kind: "stockpile";
        readonly zoneId: number;
        readonly slotIndex: number;
        readonly distance: number;
      },
): number {
  if (left.distance !== right.distance) return left.distance - right.distance;
  if (left.kind !== right.kind) return left.kind === "building" ? -1 : 1;
  if (left.kind === "building" && right.kind === "building")
    return left.buildingId - right.buildingId;
  if (left.kind === "stockpile" && right.kind === "stockpile") {
    return left.zoneId - right.zoneId || left.slotIndex - right.slotIndex;
  }
  return 0;
}
