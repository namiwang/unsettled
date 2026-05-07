import {
  type CitizenNotification,
  type CitizenRenderSnapshot,
  citizenSnapshotFromEntity,
  createCitizenRegistry,
  Movement,
  MovementSystem,
  NotificationCenter,
  Position,
  spawnInitialCitizens,
} from "../../runtime/citizens";
import {
  createPathfindingService,
  type PathfindingDiagnostics,
  PathfindingSystem,
} from "../../runtime/pathfinding";
import type { TileCoord } from "../../runtime/protocol";
import { createWorld, type World } from "../../runtime/world";
import { TICK_DURATION_S } from "../clock";
import { type SimSnapshot, takeSnapshot } from "../snapshot";
import { installCore, type InstalledCore } from "./core";
import {
  createPhaseTrace,
  FirstPhaseSystem,
  FourthPhaseSystem,
  PHASE_FIRST,
  PHASE_FOURTH,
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
  getPathfindingDiagnostics(): PathfindingDiagnostics;
  getLatestNotification(): CitizenNotification | null;
  takeSnapshot(): SimSnapshot;
  dispose(): void;
}

export interface SimOptions {
  seed?: bigint;
  contentVersion?: string;
  width?: number;
  height?: number;
  trace?: PhaseTrace;
  citizenCount?: number;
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

  spawnInitialCitizens(
    installed.scene,
    citizens,
    world,
    options.citizenCount ?? DEFAULT_CITIZEN_COUNT,
  );

  const pathfindingSystem = new PathfindingSystem(pathfinding);
  pathfindingSystem.updateOrder = PHASE_FIRST - 10;
  const movementSystem = new MovementSystem({ pathfinding, notifications, getTick: () => tick });
  movementSystem.updateOrder = PHASE_FOURTH - 10;

  installed.scene.addSystem(pathfindingSystem);
  installed.scene.addSystem(new FirstPhaseSystem(trace));
  installed.scene.addSystem(new SecondPhaseSystem(trace));
  installed.scene.addSystem(new ThirdPhaseSystem(trace));
  installed.scene.addSystem(movementSystem);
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
      if (!position || !movement) return false;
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
    getPathfindingDiagnostics(): PathfindingDiagnostics {
      return pathfinding.diagnostics();
    },
    getLatestNotification(): CitizenNotification | null {
      return notifications.latest();
    },
    takeSnapshot(): SimSnapshot {
      return takeSnapshot({ tick, contentVersion, world, citizens: readCitizens() });
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      citizens.clear();
      notifications.clear();
      installed.dispose();
    },
  };

  return sim;
}
