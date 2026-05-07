import type { CostGrid } from "../world/costGrid";
import { COST_IMPASSABLE } from "../world/costGrid";
import type { TilePoint } from "./output";

export const CARDINAL_COST = 100;
export const DIAGONAL_COST = 141;

export function movementCost(from: TilePoint, to: TilePoint, costGrid: CostGrid): number {
  const targetCost = costGrid.get(to.x, to.y);
  if (targetCost === COST_IMPASSABLE) return Number.MAX_SAFE_INTEGER;
  const deltaX = Math.abs(to.x - from.x);
  const deltaY = Math.abs(to.y - from.y);
  const baseCost = deltaX === 1 && deltaY === 1 ? DIAGONAL_COST : CARDINAL_COST;
  return Math.trunc((baseCost * targetCost) / 100);
}

export function octileHeuristic(from: TilePoint, to: TilePoint, minimumCost: number): number {
  const deltaX = Math.abs(to.x - from.x);
  const deltaY = Math.abs(to.y - from.y);
  const diagonalSteps = Math.min(deltaX, deltaY);
  const straightSteps = Math.max(deltaX, deltaY) - diagonalSteps;
  const raw = diagonalSteps * DIAGONAL_COST + straightSteps * CARDINAL_COST;
  return Math.trunc((raw * minimumCost) / 100);
}
