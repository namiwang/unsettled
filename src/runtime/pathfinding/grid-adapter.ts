import type { IPathfindingMap, IPathNode, IPoint } from "@esengine/pathfinding";

import type { CostGrid } from "../world/costGrid";
import { COST_IMPASSABLE } from "../world/costGrid";
import { movementCost, octileHeuristic } from "./cost-adapter";
import type { TilePoint } from "./output";

export class CostGridPathMap implements IPathfindingMap {
  private readonly minimumCost: number;

  constructor(private readonly costGrid: CostGrid) {
    this.minimumCost = costGrid.minWalkableCost();
  }

  getNodeAt(tileX: number, tileY: number): IPathNode | null {
    if (!this.costGrid.inBounds(tileX, tileY)) return null;
    const cost = this.costGrid.get(tileX, tileY);
    return {
      id: tileY * this.costGrid.width + tileX,
      position: { x: tileX, y: tileY },
      cost,
      walkable: cost !== COST_IMPASSABLE,
    };
  }

  getNeighbors(node: IPathNode): IPathNode[] {
    const neighbors: IPathNode[] = [];
    const origin = node.position;
    for (const neighbor of neighborPoints(origin, this.costGrid)) {
      const next = this.getNodeAt(neighbor.x, neighbor.y);
      if (next) neighbors.push(next);
    }
    return neighbors;
  }

  heuristic(from: IPoint, to: IPoint): number {
    return octileHeuristic(from, to, this.minimumCost);
  }

  getMovementCost(from: IPathNode, to: IPathNode): number {
    return movementCost(from.position, to.position, this.costGrid);
  }

  isWalkable(tileX: number, tileY: number): boolean {
    return this.costGrid.isWalkable(tileX, tileY);
  }
}

export function neighborPoints(origin: TilePoint, costGrid: CostGrid): TilePoint[] {
  const neighbors: TilePoint[] = [];
  for (let offsetY = -1; offsetY <= 1; offsetY++) {
    for (let offsetX = -1; offsetX <= 1; offsetX++) {
      if (offsetX === 0 && offsetY === 0) continue;
      const tileX = origin.x + offsetX;
      const tileY = origin.y + offsetY;
      if (!costGrid.isWalkable(tileX, tileY)) continue;
      if (offsetX !== 0 && offsetY !== 0) {
        if (!costGrid.isWalkable(origin.x + offsetX, origin.y)) continue;
        if (!costGrid.isWalkable(origin.x, origin.y + offsetY)) continue;
      }
      neighbors.push({ x: tileX, y: tileY });
    }
  }
  return neighbors.sort((leftPoint, rightPoint) => {
    const leftIndex = leftPoint.y * costGrid.width + leftPoint.x;
    const rightIndex = rightPoint.y * costGrid.width + rightPoint.x;
    return leftIndex - rightIndex;
  });
}
