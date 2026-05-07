import type { CostGrid } from "../world/costGrid";
import { movementCost, octileHeuristic } from "./cost-adapter";
import { neighborPoints } from "./grid-adapter";
import { packPathDirections, type TilePoint } from "./output";

export interface FindPathOptions {
  readonly maxNodes?: number;
}

export interface PackedPathResult {
  readonly found: boolean;
  readonly points: readonly TilePoint[];
  readonly path: Uint8Array;
  readonly cost: number;
  readonly nodesSearched: number;
}

const NOT_VISITED = 0;
const OPEN = 1;
const CLOSED = 2;
const NO_PARENT = -1;
const INF = 0x3fffffff;

export function findPath(
  costGrid: CostGrid,
  start: TilePoint,
  target: TilePoint,
  options: FindPathOptions = {},
): PackedPathResult {
  const maxNodes = options.maxNodes ?? costGrid.width * costGrid.height;
  if (!costGrid.isWalkable(start.x, start.y) || !costGrid.isWalkable(target.x, target.y)) {
    return emptyResult(0);
  }

  const startIndex = flatIndex(start, costGrid.width);
  const targetIndex = flatIndex(target, costGrid.width);
  if (startIndex === targetIndex) {
    return { found: true, points: [start], path: new Uint8Array(0), cost: 0, nodesSearched: 1 };
  }

  const tileCount = costGrid.width * costGrid.height;
  const scores = new Int32Array(tileCount);
  const estimates = new Int32Array(tileCount);
  const parents = new Int32Array(tileCount);
  const states = new Uint8Array(tileCount);
  scores.fill(INF);
  estimates.fill(INF);
  parents.fill(NO_PARENT);

  const heap = createHeap(estimates);
  const minimumCost = costGrid.minWalkableCost();
  scores[startIndex] = 0;
  estimates[startIndex] = octileHeuristic(start, target, minimumCost);
  states[startIndex] = OPEN;
  heap.push(startIndex);

  let nodesSearched = 0;
  while (!heap.isEmpty() && nodesSearched < maxNodes) {
    const currentIndex = heap.pop();
    if (currentIndex === null) break;
    if (states[currentIndex] === CLOSED) continue;
    states[currentIndex] = CLOSED;
    nodesSearched += 1;

    if (currentIndex === targetIndex) {
      return buildResult(
        currentIndex,
        start,
        costGrid,
        parents,
        scores[currentIndex] ?? INF,
        nodesSearched,
      );
    }

    const currentPoint = pointFromIndex(currentIndex, costGrid.width);
    for (const neighbor of neighborPoints(currentPoint, costGrid)) {
      const neighborIndex = flatIndex(neighbor, costGrid.width);
      if (states[neighborIndex] === CLOSED) continue;

      const currentScore = scores[currentIndex] ?? INF;
      const neighborScore = scores[neighborIndex] ?? INF;
      const candidateScore = currentScore + movementCost(currentPoint, neighbor, costGrid);
      const parentIndex = parents[neighborIndex] ?? NO_PARENT;
      const shouldUpdate =
        states[neighborIndex] === NOT_VISITED ||
        candidateScore < neighborScore ||
        (candidateScore === neighborScore && currentIndex < parentIndex);

      if (!shouldUpdate) continue;
      parents[neighborIndex] = currentIndex;
      scores[neighborIndex] = candidateScore;
      estimates[neighborIndex] = candidateScore + octileHeuristic(neighbor, target, minimumCost);
      states[neighborIndex] = OPEN;
      heap.push(neighborIndex);
    }
  }

  return emptyResult(nodesSearched);
}

function emptyResult(nodesSearched: number): PackedPathResult {
  return { found: false, points: [], path: new Uint8Array(0), cost: 0, nodesSearched };
}

function buildResult(
  targetIndex: number,
  start: TilePoint,
  costGrid: CostGrid,
  parents: Int32Array,
  cost: number,
  nodesSearched: number,
): PackedPathResult {
  const reversed: TilePoint[] = [];
  let currentIndex = targetIndex;
  while (currentIndex !== NO_PARENT) {
    reversed.push(pointFromIndex(currentIndex, costGrid.width));
    currentIndex = parents[currentIndex] ?? NO_PARENT;
  }
  reversed.reverse();
  if (reversed.length === 0 || reversed[0]?.x !== start.x || reversed[0]?.y !== start.y) {
    reversed.unshift(start);
  }
  return {
    found: true,
    points: reversed,
    path: packPathDirections(reversed),
    cost,
    nodesSearched,
  };
}

function flatIndex(point: TilePoint, width: number): number {
  return point.y * width + point.x;
}

function pointFromIndex(cellIndex: number, width: number): TilePoint {
  return { x: cellIndex % width, y: Math.trunc(cellIndex / width) };
}

function createHeap(estimates: Int32Array): {
  push(cellIndex: number): void;
  pop(): number | null;
  isEmpty(): boolean;
} {
  const heap: number[] = [];

  const less = (leftIndex: number, rightIndex: number): boolean => {
    const leftScore = estimates[leftIndex] as number;
    const rightScore = estimates[rightIndex] as number;
    return leftScore === rightScore ? leftIndex < rightIndex : leftScore < rightScore;
  };

  const swap = (firstIndex: number, secondIndex: number): void => {
    const firstValue = heap[firstIndex] as number;
    heap[firstIndex] = heap[secondIndex] as number;
    heap[secondIndex] = firstValue;
  };

  return {
    push(cellIndex: number): void {
      heap.push(cellIndex);
      let cursor = heap.length - 1;
      while (cursor > 0) {
        const parent = Math.trunc((cursor - 1) / 2);
        const currentValue = heap[cursor] as number;
        const parentValue = heap[parent] as number;
        if (!less(currentValue, parentValue)) break;
        swap(cursor, parent);
        cursor = parent;
      }
    },
    pop(): number | null {
      if (heap.length === 0) return null;
      const result = heap[0] as number;
      const last = heap.pop();
      if (heap.length > 0 && last !== undefined) {
        heap[0] = last;
        let cursor = 0;
        while (true) {
          const leftChild = cursor * 2 + 1;
          const rightChild = leftChild + 1;
          let smallest = cursor;
          if (
            leftChild < heap.length &&
            less(heap[leftChild] as number, heap[smallest] as number)
          ) {
            smallest = leftChild;
          }
          if (
            rightChild < heap.length &&
            less(heap[rightChild] as number, heap[smallest] as number)
          ) {
            smallest = rightChild;
          }
          if (smallest === cursor) break;
          swap(cursor, smallest);
          cursor = smallest;
        }
      }
      return result;
    },
    isEmpty(): boolean {
      return heap.length === 0;
    },
  };
}
