import { type ChunkCoord, type ChunkGrid, createChunkGrid } from "../world";
import type { CostGrid } from "../world/costGrid";
import type { TilePoint } from "./output";

export interface PathCluster extends ChunkCoord {
  readonly center: TilePoint;
}

export interface ClusterGateway {
  readonly id: number;
  readonly fromClusterId: number;
  readonly toClusterId: number;
  readonly from: TilePoint;
  readonly to: TilePoint;
}

export interface ClusterGraph {
  readonly width: number;
  readonly height: number;
  readonly version: number;
  readonly chunks: ChunkGrid;
  readonly clusters: readonly PathCluster[];
  readonly gateways: readonly ClusterGateway[];
  readonly gatewaysByCluster: ReadonlyMap<number, readonly ClusterGateway[]>;
}

export function buildClusterGraph(costGrid: CostGrid): ClusterGraph {
  const chunks = createChunkGrid({ width: costGrid.width, height: costGrid.height });
  const clusters = chunks.allChunks().map<PathCluster>((chunk) => ({
    ...chunk,
    center: clusterCenter(chunk),
  }));
  const gateways = collectGateways(costGrid, chunks);
  const gatewayBuckets = new Map<number, ClusterGateway[]>();
  for (const gateway of gateways) {
    const bucket = gatewayBuckets.get(gateway.fromClusterId) ?? [];
    bucket.push(gateway);
    gatewayBuckets.set(gateway.fromClusterId, bucket);
  }
  const gatewaysByCluster = new Map<number, readonly ClusterGateway[]>();
  for (const [clusterId, bucket] of gatewayBuckets) {
    gatewaysByCluster.set(clusterId, bucket.sort(compareGateway));
  }
  return {
    width: costGrid.width,
    height: costGrid.height,
    version: costGrid.version,
    chunks,
    clusters,
    gateways,
    gatewaysByCluster,
  };
}

export function clusterForPoint(graph: ClusterGraph, point: TilePoint): PathCluster {
  return graph.clusters[graph.chunks.chunkIdForTile(point.x, point.y)] as PathCluster;
}

export function compareGateway(left: ClusterGateway, right: ClusterGateway): number {
  return left.id - right.id;
}

function collectGateways(costGrid: CostGrid, chunks: ChunkGrid): ClusterGateway[] {
  const gateways: ClusterGateway[] = [];
  for (const chunk of chunks.allChunks()) {
    if (chunk.chunkX + 1 < chunks.columns) {
      gateways.push(...borderGateways(costGrid, chunks, chunk, "east"));
    }
    if (chunk.chunkY + 1 < chunks.rows) {
      gateways.push(...borderGateways(costGrid, chunks, chunk, "south"));
    }
  }
  return gateways.sort(compareGateway);
}

function borderGateways(
  costGrid: CostGrid,
  chunks: ChunkGrid,
  chunk: ChunkCoord,
  side: "east" | "south",
): ClusterGateway[] {
  const runs: ClusterGateway[] = [];
  const neighbor =
    side === "east"
      ? chunks.chunkAt(chunk.chunkX + 1, chunk.chunkY)
      : chunks.chunkAt(chunk.chunkX, chunk.chunkY + 1);
  let runStart = -1;
  let runEnd = -1;
  const start = side === "east" ? chunk.minY : chunk.minX;
  const end = side === "east" ? chunk.maxY : chunk.maxX;
  for (let cursor = start; cursor < end; cursor += 1) {
    const from =
      side === "east" ? { x: chunk.maxX - 1, y: cursor } : { x: cursor, y: chunk.maxY - 1 };
    const to = side === "east" ? { x: chunk.maxX, y: cursor } : { x: cursor, y: chunk.maxY };
    const open = costGrid.isWalkable(from.x, from.y) && costGrid.isWalkable(to.x, to.y);
    if (open) {
      if (runStart < 0) runStart = cursor;
      runEnd = cursor;
      continue;
    }
    appendRunGateway(runs, chunk, neighbor, side, runStart, runEnd);
    runStart = -1;
    runEnd = -1;
  }
  appendRunGateway(runs, chunk, neighbor, side, runStart, runEnd);
  return runs.flatMap((gateway) => [
    gateway,
    {
      id: reverseGatewayId(gateway),
      fromClusterId: gateway.toClusterId,
      toClusterId: gateway.fromClusterId,
      from: gateway.to,
      to: gateway.from,
    },
  ]);
}

function appendRunGateway(
  output: ClusterGateway[],
  chunk: ChunkCoord,
  neighbor: ChunkCoord,
  side: "east" | "south",
  runStart: number,
  runEnd: number,
): void {
  if (runStart < 0 || runEnd < runStart) return;
  const cursor = Math.trunc((runStart + runEnd) / 2);
  const from =
    side === "east" ? { x: chunk.maxX - 1, y: cursor } : { x: cursor, y: chunk.maxY - 1 };
  const to = side === "east" ? { x: chunk.maxX, y: cursor } : { x: cursor, y: chunk.maxY };
  output.push({
    id: gatewayId(chunk.id, neighbor.id, from),
    fromClusterId: chunk.id,
    toClusterId: neighbor.id,
    from,
    to,
  });
}

function clusterCenter(chunk: ChunkCoord): TilePoint {
  return {
    x: Math.trunc((chunk.minX + chunk.maxX - 1) / 2),
    y: Math.trunc((chunk.minY + chunk.maxY - 1) / 2),
  };
}

function gatewayId(fromClusterId: number, toClusterId: number, from: TilePoint): number {
  return fromClusterId * 1_000_000_000 + toClusterId * 1_000_000 + from.y * 1024 + from.x;
}

function reverseGatewayId(gateway: ClusterGateway): number {
  return (
    gateway.toClusterId * 1_000_000_000 +
    gateway.fromClusterId * 1_000_000 +
    gateway.to.y * 1024 +
    gateway.to.x
  );
}
