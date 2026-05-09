import {
  CAMERA_EDGE_SCROLL_MARGIN_PX,
  CAMERA_EDGE_SCROLL_SPEED_PX_PER_SECOND,
  CAMERA_KEY_PAN_PX,
  DEFAULT_MAP_TILES,
  TILE_SIZE,
  ZOOM_STEPS,
  type ZoomStep,
} from "./constants";

export interface Camera {
  /** world-space x coordinate at the left edge of the viewport */
  x: number;
  /** world-space y coordinate at the top edge of the viewport */
  y: number;
  zoom: ZoomStep;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WorldPixelBounds {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface EdgeScrollVelocity {
  x: number;
  y: number;
}

export function createCamera(): Camera {
  return { x: 0, y: 0, zoom: 1 };
}

export function defaultWorldBounds(tileSize = TILE_SIZE): WorldPixelBounds {
  return {
    width: DEFAULT_MAP_TILES * tileSize,
    height: DEFAULT_MAP_TILES * tileSize,
  };
}

export function centerCamera(
  camera: Camera,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  camera.x = bounds.width / 2 - viewport.width / (2 * camera.zoom);
  camera.y = bounds.height / 2 - viewport.height / (2 * camera.zoom);
  clampCamera(camera, bounds, viewport);
}

export function centerCameraOnPoint(
  camera: Camera,
  point: Point,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  camera.x = point.x - viewport.width / (2 * camera.zoom);
  camera.y = point.y - viewport.height / (2 * camera.zoom);
  clampCamera(camera, bounds, viewport);
}

export function centerCameraOnTile(
  camera: Camera,
  tileX: number,
  tileY: number,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
  tileSize = TILE_SIZE,
): void {
  centerCameraOnPoint(
    camera,
    {
      x: (Math.trunc(tileX) + 0.5) * tileSize,
      y: (Math.trunc(tileY) + 0.5) * tileSize,
    },
    bounds,
    viewport,
  );
}

export function panCamera(camera: Camera, dxWorld: number, dyWorld: number): void {
  camera.x += dxWorld;
  camera.y += dyWorld;
}

export function clampCamera(
  camera: Camera,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  const halfViewWidth = viewport.width / (2 * camera.zoom);
  const halfViewHeight = viewport.height / (2 * camera.zoom);
  const centerX = clamp(camera.x + halfViewWidth, 0, bounds.width);
  const centerY = clamp(camera.y + halfViewHeight, 0, bounds.height);
  camera.x = centerX - halfViewWidth;
  camera.y = centerY - halfViewHeight;
}

export function screenToWorld(screen: Point, camera: Camera): Point {
  return {
    x: camera.x + screen.x / camera.zoom,
    y: camera.y + screen.y / camera.zoom,
  };
}

export function worldToScreen(world: Point, camera: Camera): Point {
  return {
    x: (world.x - camera.x) * camera.zoom,
    y: (world.y - camera.y) * camera.zoom,
  };
}

export function nextZoomStep(current: ZoomStep, direction: 1 | -1): ZoomStep {
  const index = ZOOM_STEPS.indexOf(current);
  const next = clamp(index + direction, 0, ZOOM_STEPS.length - 1);
  return ZOOM_STEPS[next] ?? current;
}

export function nearestZoomStep(value: number): ZoomStep {
  let best: ZoomStep = ZOOM_STEPS[0];
  let bestDistance = Math.abs(value - best);
  for (const step of ZOOM_STEPS) {
    const distance = Math.abs(value - step);
    if (distance < bestDistance) {
      best = step;
      bestDistance = distance;
    }
  }
  return best;
}

export function scaledZoomStep(current: ZoomStep, scale: number): ZoomStep {
  if (!Number.isFinite(scale) || scale <= 0) return current;
  return nearestZoomStep(current * scale);
}

export function zoomCameraAt(
  camera: Camera,
  screenPoint: Point,
  nextZoom: ZoomStep,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  const before = screenToWorld(screenPoint, camera);
  camera.zoom = nextZoom;
  camera.x = before.x - screenPoint.x / nextZoom;
  camera.y = before.y - screenPoint.y / nextZoom;
  clampCamera(camera, bounds, viewport);
}

export function panByArrowKey(key: string, camera: Camera): boolean {
  const amount = CAMERA_KEY_PAN_PX / camera.zoom;
  switch (key) {
    case "ArrowUp":
      panCamera(camera, 0, -amount);
      return true;
    case "ArrowDown":
      panCamera(camera, 0, amount);
      return true;
    case "ArrowLeft":
      panCamera(camera, -amount, 0);
      return true;
    case "ArrowRight":
      panCamera(camera, amount, 0);
      return true;
    default:
      return false;
  }
}

export function edgeScrollVelocity(
  point: Point,
  viewport: ViewportSize,
  marginPx = CAMERA_EDGE_SCROLL_MARGIN_PX,
  speedPxPerSecond = CAMERA_EDGE_SCROLL_SPEED_PX_PER_SECOND,
): EdgeScrollVelocity {
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    marginPx <= 0 ||
    speedPxPerSecond <= 0 ||
    point.x < 0 ||
    point.y < 0 ||
    point.x > viewport.width ||
    point.y > viewport.height
  ) {
    return { x: 0, y: 0 };
  }

  return {
    x: edgeAxisVelocity(point.x, viewport.width, marginPx, speedPxPerSecond),
    y: edgeAxisVelocity(point.y, viewport.height, marginPx, speedPxPerSecond),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function edgeAxisVelocity(
  position: number,
  size: number,
  marginPx: number,
  speedPxPerSecond: number,
): number {
  const margin = Math.min(marginPx, size / 2);
  if (margin <= 0) return 0;
  if (position < margin) return -speedPxPerSecond * ((margin - position) / margin);
  if (position > size - margin) return speedPxPerSecond * ((position - (size - margin)) / margin);
  return 0;
}
