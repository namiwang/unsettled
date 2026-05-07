import {
  type CitizenNotification,
  type CitizenRenderSnapshot,
  citizenSnapshotFromEntity,
  createCitizenRegistry,
  Movement,
  MovementSystem,
  NeedsSystem,
  NotificationCenter,
  Position,
  spawnInitialCitizens,
} from "../../runtime/citizens";
import { createLooseItemRegistry, type LooseItemSnapshot } from "../../runtime/items";
import { Work } from "../../runtime/jobs";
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
  PathfindingSystem,
} from "../../runtime/pathfinding";
import type { SimCommand, TileCoord } from "../../runtime/protocol";
import { createResourceCatalog } from "../../runtime/resources";
import {
  createResourceNodeRegistry,
  createWorld,
  type ResourceNodeSnapshot,
  type World,
} from "../../runtime/world";
import {
  createStockpileRegistry,
  type StockpileCreateInput,
  type StockpileZoneSnapshot,
} from "../../runtime/zones";
import { TICK_DURATION_S } from "../clock";
import type { ContentBundle,RawMaterialFlag } from "../content/schema";
import { type SimSnapshot, type SnapshotRuntimeState,takeSnapshot } from "../snapshot";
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
  getJobs(): JobSnapshot[];
  getReservations(): ReservationSnapshot[];
  commandEnqueueChop(nodeId: number): boolean;
  commandEnqueueGather(nodeId: number): boolean;
  commandCreateStockpile(input: StockpileCreateInput): boolean;
  commandDeleteStockpile(zoneId: number): boolean;
  commandSetStockpileFlags(zoneId: number, acceptFlags: readonly RawMaterialFlag[]): boolean;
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
}

const DEFAULT_SEED = 0n;
const DEFAULT_CONTENT_VERSION = "base@0.0.0";
const DEFAULT_CITIZEN_COUNT = 5;

export function createSim(options: SimOptions = {}): Sim {
  const trace = options.trace ?? createPhaseTrace();
  const seed = options.seed ?? DEFAULT_SEED;
  const contentVersion = options.contentVersion ?? DEFAULT_CONTENT_VERSION;
  const world = createWorld({
    seed,
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
  });

  const installed: InstalledCore = installCore();
  const citizens = createCitizenRegistry();
  const notifications = new NotificationCenter();
  const pathfinding = createPathfindingService(world.costGrid);
  const resourceCatalog = createResourceCatalog(options.contentBundle);
  const resourceNodes = createResourceNodeRegistry(world);
  const looseItems = createLooseItemRegistry();
  const stockpiles = createStockpileRegistry(world.terrain.width, world.terrain.height);
  const jobs = createJobQueue();
  const reservations: ReservationLedger = createReservationLedger();
  const autonomousJobs =
    options.autonomousJobs ?? Boolean(options.contentBundle && options.contentBundle.resources.length > 0);
  const shouldCreateDefaultStockpile = options.defaultStockpile ?? autonomousJobs;

  spawnInitialCitizens(
    installed.scene,
    citizens,
    world,
    options.citizenCount ?? DEFAULT_CITIZEN_COUNT,
  );
  if (shouldCreateDefaultStockpile) createDefaultStockpile(stockpiles, world);

  const pathfindingSystem = new PathfindingSystem(pathfinding);
  pathfindingSystem.updateOrder = PHASE_FIRST - 10;
  const needsSystem = new NeedsSystem({ notifications, getTick: () => tick });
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
  });
  workSystem.updateOrder = PHASE_FOURTH - 5;

  installed.scene.addSystem(pathfindingSystem);
  installed.scene.addSystem(new FirstPhaseSystem(trace));
  installed.scene.addSystem(needsSystem);
  installed.scene.addSystem(new SecondPhaseSystem(trace));
  installed.scene.addSystem(jobMarketSystem);
  installed.scene.addSystem(new ThirdPhaseSystem(trace));
  installed.scene.addSystem(movementSystem);
  installed.scene.addSystem(workSystem);
  installed.scene.addSystem(new FourthPhaseSystem(trace));

  let tick = 0;
  let disposed = false;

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
      tick = (tick + 1) >>> 0;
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
      return stockpiles.all((zoneId) => reservations.countForZone(zoneId));
    },
    getStockpileAtTile(tileX: number, tileY: number): StockpileZoneSnapshot | null {
      return stockpiles.atTile(tileX, tileY, (zoneId) => reservations.countForZone(zoneId));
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
    getPathfindingDiagnostics(): PathfindingDiagnostics {
      return pathfinding.diagnostics();
    },
    getLatestNotification(): CitizenNotification | null {
      return notifications.latest();
    },
    takeSnapshot(): SimSnapshot {
      return takeSnapshot({
        tick,
        contentVersion,
        world,
        citizens: readCitizens(),
        runtime: runtimeSnapshot(resourceNodes.all(), looseItems.all(), sim.getStockpiles(), jobs.all(), reservations),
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
      jobs.clear();
      reservations.clear();
      installed.dispose();
    },
  };

  return sim;
}

function createDefaultStockpile(stockpiles: ReturnType<typeof createStockpileRegistry>, world: World): void {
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

function rectWalkable(world: World, x: number, y: number, w: number, h: number): boolean {
  if (x < 0 || y < 0 || x + w > world.terrain.width || y + h > world.terrain.height) return false;
  for (let tileY = y; tileY < y + h; tileY++) {
    for (let tileX = x; tileX < x + w; tileX++) {
      if (!world.costGrid.isWalkable(tileX, tileY)) return false;
    }
  }
  return true;
}

function firstCitizenOrigin(citizens: readonly CitizenRenderSnapshot[]): { x: number; y: number } | null {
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
  jobs: readonly JobSnapshot[],
  reservations: ReservationLedger,
): SnapshotRuntimeState {
  return {
    resourceNodes,
    looseItems,
    stockpiles,
    jobs: jobs.map((job) => ({ ...job })),
    reservations: reservations.all(),
  };
}
