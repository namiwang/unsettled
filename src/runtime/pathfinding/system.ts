import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { CostGrid } from "../world/costGrid";
import { MAX_PATHS_PER_TICK, maxNodesForMap, PATH_CACHE_MAX_ENTRIES } from "./budget";
import { PathCache } from "./cache";
import type { PackedPathResult } from "./finder";
import { createHierarchicalPathfinder, type HierarchicalPathfinder } from "./hpa";
import type { TilePoint } from "./output";
import { PathRequestQueue, type PathRequestReason } from "./queue";

export interface CompletedPath {
  readonly citizenId: number;
  readonly target: TilePoint;
  readonly reason: PathRequestReason;
  readonly result: PackedPathResult;
}

export interface PathfindingDiagnostics {
  readonly pathRequests: number;
  readonly servicedThisTick: number;
  readonly cacheHits: number;
  readonly cacheMisses: number;
  readonly cacheHitRate: number;
  readonly queueDepth: number;
  readonly abandonedOverNodes: number;
  readonly nodesSearchedLastTick: number;
  readonly hierarchicalRequests: number;
  readonly hierarchicalMemoizedRoutes: number;
}

export class PathfindingService {
  private readonly queue = new PathRequestQueue();
  private readonly cache = new PathCache(PATH_CACHE_MAX_ENTRIES);
  private readonly completed = new Map<number, CompletedPath>();
  private pathRequests = 0;
  private servicedThisTick = 0;
  private abandonedOverNodes = 0;
  private nodesSearchedLastTick = 0;
  private hierarchicalRequests = 0;
  private readonly hierarchical: HierarchicalPathfinder;

  constructor(readonly costGrid: CostGrid) {
    this.hierarchical = createHierarchicalPathfinder(costGrid);
  }

  requestPath(
    citizenId: number,
    from: TilePoint,
    target: TilePoint,
    reason: PathRequestReason,
  ): void {
    this.completed.delete(citizenId);
    this.queue.enqueue({ citizenId, from, target, reason });
    this.pathRequests += 1;
  }

  clearCitizen(citizenId: number): void {
    this.completed.delete(citizenId);
    this.queue.removeCitizen(citizenId);
  }

  processTick(): void {
    this.servicedThisTick = 0;
    this.nodesSearchedLastTick = 0;
    const maxNodes = maxNodesForMap(this.costGrid.width, this.costGrid.height);
    const requests = this.queue.drain(MAX_PATHS_PER_TICK);
    this.servicedThisTick = requests.length;

    for (const request of requests) {
      const citizenId = request.citizenId;
      const from = { x: request.from.x, y: request.from.y };
      const target = { x: request.target.x, y: request.target.y };
      const reason = request.reason;
      this.queue.release(request);
      const fromIndex = from.y * this.costGrid.width + from.x;
      const toIndex = target.y * this.costGrid.width + target.x;
      let result = this.cache.get(fromIndex, toIndex, this.costGrid.version);
      if (!result) {
        const hierarchicalResult = this.hierarchical.findPath(from, target, { maxNodes });
        if (hierarchicalResult.tier === "hpa") this.hierarchicalRequests += 1;
        result = hierarchicalResult;
        if (!result.found && result.nodesSearched >= maxNodes) this.abandonedOverNodes += 1;
        this.cache.set(fromIndex, toIndex, this.costGrid.version, result);
      }
      this.nodesSearchedLastTick += result.nodesSearched;
      this.completed.set(citizenId, {
        citizenId,
        target,
        reason,
        result,
      });
    }
  }

  takeCompleted(citizenId: number): CompletedPath | null {
    const completed = this.completed.get(citizenId) ?? null;
    this.completed.delete(citizenId);
    return completed;
  }

  diagnostics(): PathfindingDiagnostics {
    const cacheStats = this.cache.stats();
    const hpaStats = this.hierarchical.stats();
    return {
      pathRequests: this.pathRequests,
      servicedThisTick: this.servicedThisTick,
      cacheHits: cacheStats.hits,
      cacheMisses: cacheStats.misses,
      cacheHitRate: cacheStats.hitRate,
      queueDepth: this.queue.depth(),
      abandonedOverNodes: this.abandonedOverNodes,
      nodesSearchedLastTick: this.nodesSearchedLastTick,
      hierarchicalRequests: this.hierarchicalRequests,
      hierarchicalMemoizedRoutes: hpaStats.memoizedRoutes,
    };
  }
}

export class PathfindingSystem extends EntitySystem {
  constructor(private readonly service: PathfindingService) {
    super(Matcher.empty());
  }

  protected override process(): void {
    this.service.processTick();
  }
}

export function createPathfindingService(costGrid: CostGrid): PathfindingService {
  return new PathfindingService(costGrid);
}
