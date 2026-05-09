import {
  type Camera,
  clampCamera,
  panCamera,
  type Point,
  scaledZoomStep,
  type ViewportSize,
  type WorldPixelBounds,
  zoomCameraAt,
} from "../../render/camera";

export const TOUCH_LONG_PRESS_MS = 500;
export const TOUCH_TAP_SLOP_PX = 10;

export interface TouchPoint extends Point {
  readonly pointerId: number;
}

export type TouchGesture =
  | { readonly type: "tap"; readonly point: Point }
  | { readonly type: "longPress"; readonly point: Point }
  | { readonly type: "twoFingerPan"; readonly delta: Point }
  | { readonly type: "pinchZoom"; readonly center: Point; readonly scale: number };

interface ActivePointer {
  readonly pointerId: number;
  start: Point;
  current: Point;
  previous: Point;
}

export interface TouchGestureTrackerOptions {
  readonly longPressMs?: number;
  readonly tapSlopPx?: number;
}

export class TouchGestureTracker {
  private readonly longPressMs: number;
  private readonly tapSlopPx: number;
  private readonly pointers = new Map<number, ActivePointer>();
  private singleStartAtMs: number | null = null;
  private longPressFired = false;
  private multiTouchActive = false;

  constructor(options: TouchGestureTrackerOptions = {}) {
    this.longPressMs = options.longPressMs ?? TOUCH_LONG_PRESS_MS;
    this.tapSlopPx = options.tapSlopPx ?? TOUCH_TAP_SLOP_PX;
  }

  pointerDown(point: TouchPoint, atMs: number): void {
    this.pointers.set(point.pointerId, {
      pointerId: point.pointerId,
      start: { x: point.x, y: point.y },
      current: { x: point.x, y: point.y },
      previous: { x: point.x, y: point.y },
    });
    if (this.pointers.size === 1) {
      this.singleStartAtMs = atMs;
      this.longPressFired = false;
      this.multiTouchActive = false;
      return;
    }
    this.singleStartAtMs = null;
    this.longPressFired = false;
    this.multiTouchActive = true;
  }

  pointerMove(point: TouchPoint): TouchGesture[] {
    const pointer = this.pointers.get(point.pointerId);
    if (!pointer) return [];
    pointer.previous = pointer.current;
    pointer.current = { x: point.x, y: point.y };
    if (this.pointers.size === 1) {
      if (distance(pointer.start, pointer.current) > this.tapSlopPx) {
        this.singleStartAtMs = null;
      }
      return [];
    }
    const [first, second] = [...this.pointers.values()].sort(
      (left, right) => left.pointerId - right.pointerId,
    );
    if (!first || !second) return [];
    const previousCenter = midpoint(first.previous, second.previous);
    const currentCenter = midpoint(first.current, second.current);
    const previousDistance = Math.max(1, distance(first.previous, second.previous));
    const currentDistance = Math.max(1, distance(first.current, second.current));
    return [
      {
        type: "twoFingerPan",
        delta: {
          x: currentCenter.x - previousCenter.x,
          y: currentCenter.y - previousCenter.y,
        },
      },
      {
        type: "pinchZoom",
        center: currentCenter,
        scale: currentDistance / previousDistance,
      },
    ];
  }

  pointerUp(pointerId: number): TouchGesture[] {
    const pointer = this.pointers.get(pointerId);
    if (!pointer) return [];
    this.pointers.delete(pointerId);
    const wasMultiTouch = this.multiTouchActive;
    const wasLongPress = this.longPressFired;
    const isTap = !wasMultiTouch && !wasLongPress && distance(pointer.start, pointer.current) <= this.tapSlopPx;
    if (this.pointers.size === 0) {
      this.singleStartAtMs = null;
      this.longPressFired = false;
      this.multiTouchActive = false;
    } else {
      this.singleStartAtMs = null;
      this.longPressFired = false;
      this.multiTouchActive = true;
    }
    return isTap ? [{ type: "tap", point: pointer.current }] : [];
  }

  pointerCancel(pointerId: number): void {
    this.pointers.delete(pointerId);
    if (this.pointers.size === 0) {
      this.singleStartAtMs = null;
      this.longPressFired = false;
      this.multiTouchActive = false;
    }
  }

  advance(atMs: number): TouchGesture[] {
    if (this.singleStartAtMs === null || this.longPressFired || this.pointers.size !== 1) {
      return [];
    }
    const pointer = [...this.pointers.values()][0];
    if (!pointer) return [];
    if (distance(pointer.start, pointer.current) > this.tapSlopPx) {
      this.singleStartAtMs = null;
      return [];
    }
    if (atMs - this.singleStartAtMs < this.longPressMs) return [];
    this.longPressFired = true;
    return [{ type: "longPress", point: pointer.current }];
  }

  activePointerCount(): number {
    return this.pointers.size;
  }
}

export function applyTouchCameraGesture(
  camera: Camera,
  gesture: Extract<TouchGesture, { type: "twoFingerPan" | "pinchZoom" }>,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  if (gesture.type === "twoFingerPan") {
    panCamera(camera, -gesture.delta.x / camera.zoom, -gesture.delta.y / camera.zoom);
    clampCamera(camera, bounds, viewport);
    return;
  }
  const nextZoom = scaledZoomStep(camera.zoom, gesture.scale);
  zoomCameraAt(camera, gesture.center, nextZoom, bounds, viewport);
}

function midpoint(left: Point, right: Point): Point {
  return { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
}

function distance(left: Point, right: Point): number {
  return Math.hypot(left.x - right.x, left.y - right.y);
}
