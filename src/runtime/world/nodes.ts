import { RESOURCE_BERRY, RESOURCE_HERBS, RESOURCE_LOG } from "../resources";
import { TILE_FOREST } from "./costGrid";
import { TILE_GRASS } from "./generator";
import type { World } from "./index";

export const RESOURCE_NODE_KINDS = ["tree", "berryBush", "sapling", "herb"] as const;
export type ResourceNodeKind = (typeof RESOURCE_NODE_KINDS)[number];

export interface ResourceNodeSnapshot {
  readonly id: number;
  readonly kind: ResourceNodeKind;
  readonly tileX: number;
  readonly tileY: number;
  readonly hits: number;
  readonly maxHits: number;
  readonly dropResource: string;
  readonly dropCount: number;
  readonly createdTick: number;
  readonly matureTick: number | null;
}

export class ResourceNodeRegistry {
  private nextNodeId = 1;
  private readonly nodesById = new Map<number, ResourceNodeSnapshot>();
  private readonly nodeIdByTile = new Map<string, number>();

  create(
    input: Omit<ResourceNodeSnapshot, "id" | "createdTick" | "matureTick"> &
      Partial<Pick<ResourceNodeSnapshot, "createdTick" | "matureTick">>,
  ): ResourceNodeSnapshot {
    const node: ResourceNodeSnapshot = {
      ...input,
      id: this.nextNodeId++,
      createdTick: input.createdTick ?? 0,
      matureTick: input.matureTick ?? null,
    };
    this.nodesById.set(node.id, node);
    this.nodeIdByTile.set(tileKey(node.tileX, node.tileY), node.id);
    return node;
  }

  get(nodeId: number): ResourceNodeSnapshot | null {
    return this.nodesById.get(nodeId) ?? null;
  }

  getAtTile(tileX: number, tileY: number): ResourceNodeSnapshot | null {
    const nodeId = this.nodeIdByTile.get(tileKey(tileX, tileY));
    return nodeId === undefined ? null : this.get(nodeId);
  }

  all(): ResourceNodeSnapshot[] {
    return Array.from(this.nodesById.values()).sort(
      (leftNode, rightNode) => leftNode.id - rightNode.id,
    );
  }

  restore(nodes: readonly ResourceNodeSnapshot[]): void {
    this.clear();
    let maxNodeId = 0;
    for (const node of [...nodes].sort((left, right) => left.id - right.id)) {
      this.nodesById.set(node.id, {
        ...node,
        createdTick: node.createdTick ?? 0,
        matureTick: node.matureTick ?? null,
      });
      this.nodeIdByTile.set(tileKey(node.tileX, node.tileY), node.id);
      maxNodeId = Math.max(maxNodeId, node.id);
    }
    this.nextNodeId = maxNodeId + 1;
  }

  byKind(kind: ResourceNodeKind): ResourceNodeSnapshot[] {
    return this.all().filter((node) => node.kind === kind);
  }

  countByKind(kind: ResourceNodeKind): number {
    let count = 0;
    for (const node of this.nodesById.values()) {
      if (node.kind === kind) count += 1;
    }
    return count;
  }

  matureSaplings(tick: number): number {
    let matured = 0;
    for (const node of this.all()) {
      if (node.kind !== "sapling" || node.matureTick === null || tick < node.matureTick) continue;
      const next: ResourceNodeSnapshot = {
        ...node,
        kind: "tree",
        hits: 6,
        maxHits: 6,
        dropResource: RESOURCE_LOG,
        dropCount: 1,
        matureTick: null,
      };
      this.nodesById.set(node.id, next);
      matured += 1;
    }
    return matured;
  }

  damage(nodeId: number, hits: number): ResourceNodeSnapshot | null {
    const current = this.nodesById.get(nodeId);
    if (!current) return null;
    const nextHits = Math.max(0, current.hits - hits);
    const next: ResourceNodeSnapshot = { ...current, hits: nextHits };
    this.nodesById.set(nodeId, next);
    return next;
  }

  remove(nodeId: number): ResourceNodeSnapshot | null {
    const node = this.nodesById.get(nodeId) ?? null;
    if (!node) return null;
    this.nodesById.delete(nodeId);
    this.nodeIdByTile.delete(tileKey(node.tileX, node.tileY));
    return node;
  }

  clear(): void {
    this.nextNodeId = 1;
    this.nodesById.clear();
    this.nodeIdByTile.clear();
  }
}

export function createResourceNodeRegistry(world: World): ResourceNodeRegistry {
  const registry = new ResourceNodeRegistry();
  world.terrain.forEach((tileX, tileY, terrainId) => {
    if (terrainId === TILE_FOREST) {
      registry.create({
        kind: "tree",
        tileX,
        tileY,
        hits: 6,
        maxHits: 6,
        dropResource: RESOURCE_LOG,
        dropCount: 1,
        createdTick: 0,
        matureTick: null,
      });
      return;
    }
    if (terrainId === TILE_GRASS && shouldSpawnBerryBush(world.seed, tileX, tileY)) {
      registry.create({
        kind: "berryBush",
        tileX,
        tileY,
        hits: 3,
        maxHits: 3,
        dropResource: RESOURCE_BERRY,
        dropCount: 2,
        createdTick: 0,
        matureTick: null,
      });
      return;
    }
    if (
      terrainId === TILE_GRASS &&
      shouldSpawnHerb(world.seed, tileX, tileY) &&
      hasForestNeighbor(world, tileX, tileY)
    ) {
      registry.create({
        kind: "herb",
        tileX,
        tileY,
        hits: 1,
        maxHits: 1,
        dropResource: RESOURCE_HERBS,
        dropCount: 1,
        createdTick: 0,
        matureTick: null,
      });
    }
  });
  return registry;
}

export function nearestResourceNode(
  nodes: readonly ResourceNodeSnapshot[],
  origin: { readonly x: number; readonly y: number },
): ResourceNodeSnapshot | null {
  let bestNode: ResourceNodeSnapshot | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const distance = Math.abs(node.tileX - origin.x) + Math.abs(node.tileY - origin.y);
    if (distance < bestDistance || (distance === bestDistance && node.id < (bestNode?.id ?? 0))) {
      bestNode = node;
      bestDistance = distance;
    }
  }
  return bestNode;
}

function shouldSpawnBerryBush(seed: bigint, tileX: number, tileY: number): boolean {
  return tileHash(seed, tileX, tileY) % 100 < 1;
}

function shouldSpawnHerb(seed: bigint, tileX: number, tileY: number): boolean {
  return tileHash(seed ^ 0x9d8a7n, tileX, tileY) % 100 < 2;
}

function hasForestNeighbor(world: World, tileX: number, tileY: number): boolean {
  for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
    for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
      if (offsetX === 0 && offsetY === 0) continue;
      const neighborX = tileX + offsetX;
      const neighborY = tileY + offsetY;
      if (!world.terrain.inBounds(neighborX, neighborY)) continue;
      if (world.terrain.get(neighborX, neighborY) === TILE_FOREST) return true;
    }
  }
  return false;
}

function tileHash(seed: bigint, tileX: number, tileY: number): number {
  let value = Number(BigInt.asUintN(32, seed));
  value ^= Math.imul(tileX + 0x9e3779b9, 0x85ebca6b);
  value ^= Math.imul(tileY + 0xc2b2ae35, 0x27d4eb2f);
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b);
  value ^= value >>> 16;
  return value >>> 0;
}

function tileKey(tileX: number, tileY: number): string {
  return tileX + ":" + tileY;
}
