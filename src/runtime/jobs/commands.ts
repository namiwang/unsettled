import type { CostGrid, ResourceNodeRegistry } from "../world";
import type { JobQueue } from "./queue";
import { findAdjacentWorkTile } from "./targets";
import type { JobSnapshot } from "./types";

export function enqueueChopJob(
  jobs: JobQueue,
  nodes: ResourceNodeRegistry,
  costGrid: CostGrid,
  nodeId: number,
  origin: { readonly x: number; readonly y: number },
  createdTick: number,
  priority = 50,
): JobSnapshot | null {
  const node = nodes.get(nodeId);
  if (!node || node.kind !== "tree") return null;
  if (jobs.hasActive((job) => job.kind === "chop" && job.nodeId === nodeId)) return null;
  const workTile = findAdjacentWorkTile(costGrid, { x: node.tileX, y: node.tileY }, origin);
  if (!workTile) return null;
  return jobs.enqueue({
    kind: "chop",
    priority,
    createdTick,
    nodeId,
    workTileX: workTile.x,
    workTileY: workTile.y,
  });
}

export function enqueueGatherJob(
  jobs: JobQueue,
  nodes: ResourceNodeRegistry,
  costGrid: CostGrid,
  nodeId: number,
  origin: { readonly x: number; readonly y: number },
  createdTick: number,
  priority = 55,
): JobSnapshot | null {
  const node = nodes.get(nodeId);
  if (!node || node.kind !== "berryBush") return null;
  if (jobs.hasActive((job) => job.kind === "gather" && job.nodeId === nodeId)) return null;
  const workTile = findAdjacentWorkTile(costGrid, { x: node.tileX, y: node.tileY }, origin);
  if (!workTile) return null;
  return jobs.enqueue({
    kind: "gather",
    priority,
    createdTick,
    nodeId,
    workTileX: workTile.x,
    workTileY: workTile.y,
  });
}
