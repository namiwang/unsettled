import { describe, expect, it } from "vitest";

import {
  buildClusterGraph,
  createHierarchicalPathfinder,
  shouldUseHierarchicalPath,
} from "../../../src/runtime/pathfinding";
import { COST_GRASS, COST_IMPASSABLE, CostGrid } from "../../../src/runtime/world/costGrid";

describe("hierarchical pathfinding", () => {
  it("keeps short paths on base A* and routes long 384² paths through HPA*", () => {
    const grid = openGrid(384, 384);
    const hpa = createHierarchicalPathfinder(grid);

    expect(shouldUseHierarchicalPath(grid, { x: 10, y: 10 }, { x: 20, y: 20 })).toBe(false);
    expect(shouldUseHierarchicalPath(grid, { x: 1, y: 1 }, { x: 380, y: 380 })).toBe(true);

    const result = hpa.findPath({ x: 1, y: 1 }, { x: 380, y: 380 });
    expect(result.found).toBe(true);
    expect(result.tier).toBe("hpa");
    expect(result.points[0]).toEqual({ x: 1, y: 1 });
    expect(result.points.at(-1)).toEqual({ x: 380, y: 380 });
    expect(result.clusterPath).toEqual([...result.clusterPath].sort((left, right) => left - right));
    expect(hpa.stats().memoizedRoutes).toBe(1);
  });

  it("precomputes deterministic sorted gateways by cluster", () => {
    const grid = openGrid(96, 64);
    grid.setCostForSyntheticEdit(31, 8, COST_IMPASSABLE);
    grid.setCostForSyntheticEdit(32, 8, COST_IMPASSABLE);
    const graph = buildClusterGraph(grid);
    const gateways = graph.gatewaysByCluster.get(0) ?? [];

    expect(graph.clusters.map((cluster) => cluster.id)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(gateways.length).toBeGreaterThan(0);
    expect(gateways.map((gateway) => gateway.id)).toEqual(
      [...gateways].map((gateway) => gateway.id).sort((left, right) => left - right),
    );
    expect(gateways.every((gateway) => gateway.fromClusterId === 0)).toBe(true);
  });
});

function openGrid(width: number, height: number): CostGrid {
  return new CostGrid({ width, height }, new Uint8Array(width * height).fill(COST_GRASS));
}
