import { createObjectPool, type ObjectPool } from "../../engine/util/pool";
import type { CostGrid } from "../world/costGrid";
import { maxNodesForMap } from "./budget";
import {
  buildClusterGraph,
  clusterForPoint,
  type ClusterGateway,
  type ClusterGraph,
} from "./clusters";
import { movementCost } from "./cost-adapter";
import { findPath, type FindPathOptions, type PackedPathResult } from "./finder";
import { packPathDirections, type TilePoint } from "./output";

export const HPA_LONG_PATH_TILE_THRESHOLD = 64;

interface ClusterSearchNode {
  clusterId: number;
  parentClusterId: number;
  gateway: ClusterGateway | null;
}

export interface HierarchicalPathStats {
  readonly graphVersion: number;
  readonly clusters: number;
  readonly gateways: number;
  readonly memoizedRoutes: number;
  readonly poolActive: number;
  readonly poolRetained: number;
}

export interface HierarchicalPathResult extends PackedPathResult {
  readonly tier: "astar" | "hpa";
  readonly clusterPath: readonly number[];
}

export class HierarchicalPathfinder {
  private graph: ClusterGraph | null = null;
  private graphVersion = -1;
  private readonly routeMemo = new Map<string, readonly ClusterGateway[] | null>();
  private readonly segmentMemo = new Map<string, PackedPathResult>();
  private readonly nodePool: ObjectPool<ClusterSearchNode> = createObjectPool<ClusterSearchNode>({
    create: () => ({ clusterId: -1, parentClusterId: -1, gateway: null }),
    reset: (node) => {
      node.clusterId = -1;
      node.parentClusterId = -1;
      node.gateway = null;
    },
    maxRetained: 2048,
  });

  constructor(private readonly costGrid: CostGrid) {}

  findPath(
    start: TilePoint,
    target: TilePoint,
    options: FindPathOptions = {},
  ): HierarchicalPathResult {
    if (!shouldUseHierarchicalPath(this.costGrid, start, target)) {
      return { ...findPath(this.costGrid, start, target, options), tier: "astar", clusterPath: [] };
    }
    const graph = this.getGraph();
    const startCluster = clusterForPoint(graph, start);
    const targetCluster = clusterForPoint(graph, target);
    if (startCluster.id === targetCluster.id) {
      return { ...findPath(this.costGrid, start, target, options), tier: "astar", clusterPath: [] };
    }
    const route = this.clusterRoute(graph, startCluster.id, targetCluster.id);
    if (!route || route.length === 0) {
      return { ...findPath(this.costGrid, start, target, options), tier: "astar", clusterPath: [] };
    }
    const refined = refineClusterRoute(
      this.costGrid,
      start,
      target,
      route,
      options,
      this.segmentMemo,
      this.graphVersion,
    );
    if (!refined.found) {
      return { ...findPath(this.costGrid, start, target, options), tier: "astar", clusterPath: [] };
    }
    return {
      ...refined,
      tier: "hpa",
      clusterPath: [startCluster.id, ...route.map((gateway) => gateway.toClusterId)],
    };
  }

  stats(): HierarchicalPathStats {
    const graph = this.getGraph();
    const pool = this.nodePool.stats();
    return {
      graphVersion: this.graphVersion,
      clusters: graph.clusters.length,
      gateways: graph.gateways.length,
      memoizedRoutes: this.routeMemo.size,
      poolActive: pool.active,
      poolRetained: pool.retained,
    };
  }

  private getGraph(): ClusterGraph {
    if (!this.graph || this.graphVersion !== this.costGrid.version) {
      this.graph = buildClusterGraph(this.costGrid);
      this.graphVersion = this.costGrid.version;
      this.routeMemo.clear();
      this.segmentMemo.clear();
    }
    return this.graph;
  }

  private clusterRoute(
    graph: ClusterGraph,
    fromClusterId: number,
    toClusterId: number,
  ): readonly ClusterGateway[] | null {
    const key = `${this.graphVersion}:${fromClusterId}:${toClusterId}`;
    if (this.routeMemo.has(key)) return this.routeMemo.get(key) ?? null;
    const route = findClusterRoute(graph, fromClusterId, toClusterId, this.nodePool);
    this.routeMemo.set(key, route);
    return route;
  }
}

export function shouldUseHierarchicalPath(
  costGrid: Pick<CostGrid, "width" | "height">,
  start: TilePoint,
  target: TilePoint,
): boolean {
  if (Math.max(costGrid.width, costGrid.height) <= 256) return false;
  const dx = Math.abs(target.x - start.x);
  const dy = Math.abs(target.y - start.y);
  return Math.max(dx, dy) >= HPA_LONG_PATH_TILE_THRESHOLD;
}

export function createHierarchicalPathfinder(costGrid: CostGrid): HierarchicalPathfinder {
  return new HierarchicalPathfinder(costGrid);
}

function findClusterRoute(
  graph: ClusterGraph,
  fromClusterId: number,
  toClusterId: number,
  pool: ObjectPool<ClusterSearchNode>,
): readonly ClusterGateway[] | null {
  const queue: ClusterSearchNode[] = [];
  const visited = new Map<number, ClusterSearchNode>();
  const acquired: ClusterSearchNode[] = [];
  const start = acquireNode(pool, acquired, fromClusterId, -1, null);
  queue.push(start);
  visited.set(fromClusterId, start);
  let cursor = 0;
  try {
    while (cursor < queue.length) {
      const current = queue[cursor] as ClusterSearchNode;
      cursor += 1;
      if (current.clusterId === toClusterId) return buildGatewayRoute(current, visited);
      const gateways = graph.gatewaysByCluster.get(current.clusterId) ?? [];
      for (const gateway of gateways) {
        if (visited.has(gateway.toClusterId)) continue;
        const next = acquireNode(pool, acquired, gateway.toClusterId, current.clusterId, gateway);
        visited.set(next.clusterId, next);
        queue.push(next);
      }
    }
    return null;
  } finally {
    for (const node of acquired) pool.release(node);
  }
}

function refineClusterRoute(
  costGrid: CostGrid,
  start: TilePoint,
  target: TilePoint,
  route: readonly ClusterGateway[],
  options: FindPathOptions,
  segmentMemo: Map<string, PackedPathResult>,
  graphVersion: number,
): PackedPathResult {
  const waypoints: TilePoint[] = [start];
  for (const gateway of route) {
    appendWaypoint(waypoints, gateway.from);
    appendWaypoint(waypoints, gateway.to);
  }
  appendWaypoint(waypoints, target);

  const points: TilePoint[] = [];
  let totalCost = 0;
  let nodesSearched = 0;
  const segmentMaxNodes = Math.max(options.maxNodes ?? 0, maxNodesForMap(64, 64));
  for (let index = 1; index < waypoints.length; index += 1) {
    const from = waypoints[index - 1] as TilePoint;
    const to = waypoints[index] as TilePoint;
    const { result: segment, nodesSearched: segmentNodes } = findSegmentPath(
      costGrid,
      from,
      to,
      segmentMaxNodes,
      segmentMemo,
      graphVersion,
    );
    nodesSearched += segmentNodes;
    if (!segment.found)
      return { found: false, points: [], path: new Uint8Array(0), cost: 0, nodesSearched };
    totalCost += segment.cost;
    if (points.length === 0) points.push(...segment.points);
    else points.push(...segment.points.slice(1));
  }
  return {
    found: true,
    points,
    path: packPathDirections(points),
    cost: totalCost,
    nodesSearched,
  };
}

function findSegmentPath(
  costGrid: CostGrid,
  from: TilePoint,
  to: TilePoint,
  maxNodes: number,
  segmentMemo: Map<string, PackedPathResult>,
  graphVersion: number,
): { readonly result: PackedPathResult; readonly nodesSearched: number } {
  const key = `${graphVersion}:${from.y * costGrid.width + from.x}:${to.y * costGrid.width + to.x}`;
  const cached = segmentMemo.get(key);
  if (cached) return { result: cached, nodesSearched: 0 };
  const result = tryStraightPath(costGrid, from, to) ?? findPath(costGrid, from, to, { maxNodes });
  if (result.found) {
    if (segmentMemo.size >= 2048) {
      const oldest = segmentMemo.keys().next().value as string | undefined;
      if (oldest !== undefined) segmentMemo.delete(oldest);
    }
    segmentMemo.set(key, result);
  }
  return { result, nodesSearched: result.nodesSearched };
}

function tryStraightPath(
  costGrid: CostGrid,
  start: TilePoint,
  target: TilePoint,
): PackedPathResult | null {
  if (!costGrid.isWalkable(start.x, start.y) || !costGrid.isWalkable(target.x, target.y)) {
    return null;
  }
  const points: TilePoint[] = [{ x: start.x, y: start.y }];
  let current = start;
  let cost = 0;
  while (current.x !== target.x || current.y !== target.y) {
    const dx = Math.sign(target.x - current.x);
    const dy = Math.sign(target.y - current.y);
    const next = { x: current.x + dx, y: current.y + dy };
    if (!costGrid.isWalkable(next.x, next.y)) return null;
    if (dx !== 0 && dy !== 0) {
      if (!costGrid.isWalkable(current.x + dx, current.y)) return null;
      if (!costGrid.isWalkable(current.x, current.y + dy)) return null;
    }
    cost += movementCost(current, next, costGrid);
    points.push(next);
    current = next;
  }
  return {
    found: true,
    points,
    path: packPathDirections(points),
    cost,
    nodesSearched: 0,
  };
}

function buildGatewayRoute(
  targetNode: ClusterSearchNode,
  visited: ReadonlyMap<number, ClusterSearchNode>,
): readonly ClusterGateway[] {
  const reversed: ClusterGateway[] = [];
  let current: ClusterSearchNode | undefined = targetNode;
  while (current?.gateway) {
    reversed.push(current.gateway);
    current = visited.get(current.parentClusterId);
  }
  return reversed.reverse();
}

function acquireNode(
  pool: ObjectPool<ClusterSearchNode>,
  acquired: ClusterSearchNode[],
  clusterId: number,
  parentClusterId: number,
  gateway: ClusterGateway | null,
): ClusterSearchNode {
  const node = pool.acquire();
  node.clusterId = clusterId;
  node.parentClusterId = parentClusterId;
  node.gateway = gateway;
  acquired.push(node);
  return node;
}

function appendWaypoint(points: TilePoint[], point: TilePoint): void {
  const previous = points[points.length - 1];
  if (previous && previous.x === point.x && previous.y === point.y) return;
  points.push(point);
}
