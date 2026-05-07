export interface TilePoint {
  readonly x: number;
  readonly y: number;
}

export const DIRECTION_NE = 0;
export const DIRECTION_E = 1;
export const DIRECTION_SE = 2;
export const DIRECTION_S = 3;
export const DIRECTION_SW = 4;
export const DIRECTION_W = 5;
export const DIRECTION_NW = 6;
export const DIRECTION_N = 7;

export type DirectionCode =
  | typeof DIRECTION_NE
  | typeof DIRECTION_E
  | typeof DIRECTION_SE
  | typeof DIRECTION_S
  | typeof DIRECTION_SW
  | typeof DIRECTION_W
  | typeof DIRECTION_NW
  | typeof DIRECTION_N;

export const EMPTY_PATH = new Uint8Array(0);

export const DIRECTION_DELTAS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
];

export function directionCodeFromDelta(deltaX: number, deltaY: number): DirectionCode {
  for (let directionCode = 0; directionCode < DIRECTION_DELTAS.length; directionCode++) {
    const delta = DIRECTION_DELTAS[directionCode];
    if (delta && delta.x === deltaX && delta.y === deltaY) return directionCode as DirectionCode;
  }
  throw new RangeError("path contains a non-adjacent step");
}

export function applyDirection(point: TilePoint, directionCode: DirectionCode): TilePoint {
  const delta = DIRECTION_DELTAS[directionCode];
  if (!delta) throw new RangeError("invalid direction code");
  return { x: point.x + delta.x, y: point.y + delta.y };
}

export function packPathDirections(points: readonly TilePoint[]): Uint8Array {
  if (points.length <= 1) return EMPTY_PATH;
  const packed = new Uint8Array(points.length - 1);
  for (let pointIndex = 1; pointIndex < points.length; pointIndex++) {
    const previous = points[pointIndex - 1];
    const current = points[pointIndex];
    if (!previous || !current) throw new RangeError("path point missing");
    packed[pointIndex - 1] = directionCodeFromDelta(current.x - previous.x, current.y - previous.y);
  }
  return packed;
}

export function unpackPathDirections(start: TilePoint, path: Uint8Array): TilePoint[] {
  const points: TilePoint[] = [{ x: start.x, y: start.y }];
  let current = start;
  for (const directionCode of path) {
    current = applyDirection(current, directionCode as DirectionCode);
    points.push(current);
  }
  return points;
}

export function remainingPathPoints(start: TilePoint, path: Uint8Array, step: number): TilePoint[] {
  const points: TilePoint[] = [{ x: start.x, y: start.y }];
  let current = start;
  for (let pathIndex = Math.max(0, step); pathIndex < path.length; pathIndex++) {
    current = applyDirection(current, path[pathIndex] as DirectionCode);
    points.push(current);
  }
  return points;
}
