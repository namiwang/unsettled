import { TILE_WATER } from "./generator";
import type { Terrain } from "./terrain";

export const MAX_FISH_STOCK = 100;
export const MONTHLY_FISH_STOCK_RECOVERY = 1;

export interface FishStockSnapshot {
  readonly id: number;
  readonly stock: number;
  readonly maxStock: number;
  readonly tileCount: number;
  readonly originX: number;
  readonly originY: number;
}

interface MutableFishStockCluster {
  id: number;
  stock: number;
  maxStock: number;
  tileCount: number;
  originX: number;
  originY: number;
}

export class FishStockMap {
  readonly width: number;
  readonly height: number;
  private readonly clusterIdByTile: Uint32Array;
  private readonly clustersById = new Map<number, MutableFishStockCluster>();

  constructor(terrain: Terrain, snapshots: readonly FishStockSnapshot[] = []) {
    this.width = terrain.width;
    this.height = terrain.height;
    this.clusterIdByTile = new Uint32Array(this.width * this.height);
    this.discoverClusters(terrain);
    this.restore(snapshots);
  }

  all(): FishStockSnapshot[] {
    return Array.from(this.clustersById.values())
      .sort((left, right) => left.id - right.id)
      .map(snapshotCluster);
  }

  get(clusterId: number): FishStockSnapshot | null {
    const cluster = this.clustersById.get(Math.trunc(clusterId));
    return cluster ? snapshotCluster(cluster) : null;
  }

  getAtTile(tileX: number, tileY: number): FishStockSnapshot | null {
    const cluster = this.mutableClusterAtTile(tileX, tileY);
    return cluster ? snapshotCluster(cluster) : null;
  }

  stockAtTile(tileX: number, tileY: number): number | null {
    return this.mutableClusterAtTile(tileX, tileY)?.stock ?? null;
  }

  findAdjacentCluster(
    tiles: readonly { readonly x: number; readonly y: number }[],
  ): FishStockSnapshot | null {
    const cluster = this.mutableAdjacentCluster(tiles);
    return cluster ? snapshotCluster(cluster) : null;
  }

  depleteAtTile(tileX: number, tileY: number, amount: number): number {
    const cluster = this.mutableClusterAtTile(tileX, tileY);
    return cluster ? depleteCluster(cluster, amount) : 0;
  }

  depleteAdjacent(
    tiles: readonly { readonly x: number; readonly y: number }[],
    amount: number,
  ): number {
    const cluster = this.mutableAdjacentCluster(tiles);
    return cluster ? depleteCluster(cluster, amount) : 0;
  }

  recoverMonthly(amount = MONTHLY_FISH_STOCK_RECOVERY): number {
    const recovery = Math.max(0, Math.trunc(amount));
    if (recovery <= 0) return 0;
    let recoveredClusters = 0;
    for (const cluster of this.sortedMutableClusters()) {
      const nextStock = Math.min(cluster.maxStock, cluster.stock + recovery);
      if (nextStock === cluster.stock) continue;
      cluster.stock = nextStock;
      recoveredClusters += 1;
    }
    return recoveredClusters;
  }

  restore(snapshots: readonly FishStockSnapshot[]): void {
    const snapshotsById = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
    for (const cluster of this.sortedMutableClusters()) {
      const snapshot = snapshotsById.get(cluster.id);
      const maxStock = clampStock(snapshot?.maxStock ?? MAX_FISH_STOCK);
      cluster.maxStock = maxStock > 0 ? maxStock : MAX_FISH_STOCK;
      cluster.stock = clampStock(snapshot?.stock ?? cluster.maxStock, cluster.maxStock);
    }
  }

  private discoverClusters(terrain: Terrain): void {
    const visited = new Uint8Array(terrain.width * terrain.height);
    const queue = new Uint32Array(terrain.width * terrain.height);
    let nextClusterId = 1;

    for (let index = 0; index < terrain.cells.length; index += 1) {
      if (visited[index] || terrain.cells[index] !== TILE_WATER) continue;
      const originX = index % terrain.width;
      const originY = Math.trunc(index / terrain.width);
      let head = 0;
      let tail = 0;
      let tileCount = 0;
      queue[tail] = index;
      tail += 1;
      visited[index] = 1;
      this.clusterIdByTile[index] = nextClusterId;

      while (head < tail) {
        const current = queue[head] as number;
        head += 1;
        tileCount += 1;
        const tileX = current % terrain.width;
        const tileY = Math.trunc(current / terrain.width);
        for (const neighbor of cardinalNeighbors(tileX, tileY)) {
          if (!terrain.inBounds(neighbor.x, neighbor.y)) continue;
          const neighborIndex = neighbor.y * terrain.width + neighbor.x;
          if (visited[neighborIndex] || terrain.cells[neighborIndex] !== TILE_WATER) continue;
          visited[neighborIndex] = 1;
          this.clusterIdByTile[neighborIndex] = nextClusterId;
          queue[tail] = neighborIndex;
          tail += 1;
        }
      }

      this.clustersById.set(nextClusterId, {
        id: nextClusterId,
        stock: MAX_FISH_STOCK,
        maxStock: MAX_FISH_STOCK,
        tileCount,
        originX,
        originY,
      });
      nextClusterId += 1;
    }
  }

  private mutableClusterAtTile(tileX: number, tileY: number): MutableFishStockCluster | null {
    if (!this.inBounds(tileX, tileY)) return null;
    const clusterId = this.clusterIdByTile[tileY * this.width + tileX] ?? 0;
    if (clusterId === 0) return null;
    return this.clustersById.get(clusterId) ?? null;
  }

  private mutableAdjacentCluster(
    tiles: readonly { readonly x: number; readonly y: number }[],
  ): MutableFishStockCluster | null {
    let best: MutableFishStockCluster | null = null;
    for (const tile of [...tiles].sort(compareTiles)) {
      for (const neighbor of cardinalNeighbors(tile.x, tile.y)) {
        const cluster = this.mutableClusterAtTile(neighbor.x, neighbor.y);
        if (!cluster) continue;
        if (
          !best ||
          cluster.stock > best.stock ||
          (cluster.stock === best.stock && cluster.id < best.id)
        ) {
          best = cluster;
        }
      }
    }
    return best;
  }

  private inBounds(tileX: number, tileY: number): boolean {
    return tileX >= 0 && tileY >= 0 && tileX < this.width && tileY < this.height;
  }

  private sortedMutableClusters(): MutableFishStockCluster[] {
    return Array.from(this.clustersById.values()).sort((left, right) => left.id - right.id);
  }
}

export function createFishStockMap(
  terrain: Terrain,
  snapshots: readonly FishStockSnapshot[] = [],
): FishStockMap {
  return new FishStockMap(terrain, snapshots);
}

export function fishStockYieldModifier(stock: number): number {
  return clampStock(stock) / MAX_FISH_STOCK;
}

export function applyFishStockYield(count: number, stock: number): number {
  const normalized = Math.max(0, Math.trunc(count));
  if (normalized <= 0) return 0;
  const modifier = fishStockYieldModifier(stock);
  if (modifier <= 0) return 0;
  return Math.max(1, Math.ceil(normalized * modifier));
}

function depleteCluster(cluster: MutableFishStockCluster, amount: number): number {
  const depletion = Math.max(0, Math.trunc(amount));
  if (depletion <= 0) return 0;
  const before = cluster.stock;
  cluster.stock = Math.max(0, cluster.stock - depletion);
  return before - cluster.stock;
}

function snapshotCluster(cluster: MutableFishStockCluster): FishStockSnapshot {
  return {
    id: cluster.id,
    stock: cluster.stock,
    maxStock: cluster.maxStock,
    tileCount: cluster.tileCount,
    originX: cluster.originX,
    originY: cluster.originY,
  };
}

function cardinalNeighbors(
  tileX: number,
  tileY: number,
): readonly { readonly x: number; readonly y: number }[] {
  return [
    { x: tileX - 1, y: tileY },
    { x: tileX + 1, y: tileY },
    { x: tileX, y: tileY - 1 },
    { x: tileX, y: tileY + 1 },
  ];
}

function compareTiles(
  left: { readonly x: number; readonly y: number },
  right: { readonly x: number; readonly y: number },
): number {
  return left.y - right.y || left.x - right.x;
}

function clampStock(value: number, maxStock = MAX_FISH_STOCK): number {
  if (!Number.isFinite(value)) return maxStock;
  return Math.min(maxStock, Math.max(0, Math.trunc(value)));
}
