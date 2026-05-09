import { type MutableRefObject, type RefObject, useEffect } from "react";

import {
  type Camera,
  clampCamera,
  edgeScrollVelocity,
  nextZoomStep,
  panByArrowKey,
  panCamera,
  type ViewportSize,
  type WorldPixelBounds,
  zoomCameraAt,
} from "../../render/camera";
import type { RenderSurface } from "../../render/types";
import { isEditableTarget } from "./keyboard";
import {
  applyTouchCameraGesture,
  TouchGestureTracker,
  type TouchPoint,
} from "./touch";

interface CameraControllerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cameraRef: MutableRefObject<Camera>;
  surfaceRef: MutableRefObject<RenderSurface>;
  getWorldBounds: () => WorldPixelBounds;
}

const EDGE_SCROLL_DEFAULT_FRAME_SECONDS = 1 / 60;
const EDGE_SCROLL_MAX_FRAME_SECONDS = 0.1;

export function CameraController({
  canvasRef,
  cameraRef,
  surfaceRef,
  getWorldBounds,
}: CameraControllerProps) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let edgePoint: { x: number; y: number } | null = null;
    let edgeFrameHandle: number | null = null;
    let lastEdgeFrame: number | null = null;
    const touchTracker = new TouchGestureTracker();

    const viewport = (): ViewportSize => ({
      width: surfaceRef.current.width,
      height: surfaceRef.current.height,
    });

    const clamp = () => clampCamera(cameraRef.current, getWorldBounds(), viewport());

    const hasEdgeScrollVelocity = (point: { x: number; y: number }) => {
      const velocity = edgeScrollVelocity(point, viewport());
      return velocity.x !== 0 || velocity.y !== 0;
    };

    const cancelPendingEdgeFrame = () => {
      if (edgeFrameHandle === null) return;
      window.cancelAnimationFrame(edgeFrameHandle);
      edgeFrameHandle = null;
    };

    const stopEdgeScroll = () => {
      edgePoint = null;
      lastEdgeFrame = null;
      cancelPendingEdgeFrame();
    };

    const runEdgeScroll = (now: DOMHighResTimeStamp) => {
      edgeFrameHandle = null;
      if (!edgePoint || dragging) {
        lastEdgeFrame = null;
        return;
      }

      const velocity = edgeScrollVelocity(edgePoint, viewport());
      if (velocity.x === 0 && velocity.y === 0) {
        lastEdgeFrame = null;
        return;
      }

      const elapsedSeconds =
        lastEdgeFrame === null
          ? EDGE_SCROLL_DEFAULT_FRAME_SECONDS
          : Math.min(EDGE_SCROLL_MAX_FRAME_SECONDS, Math.max(0, (now - lastEdgeFrame) / 1000));
      lastEdgeFrame = now;
      panCamera(
        cameraRef.current,
        (velocity.x * elapsedSeconds) / cameraRef.current.zoom,
        (velocity.y * elapsedSeconds) / cameraRef.current.zoom,
      );
      clamp();
      edgeFrameHandle = window.requestAnimationFrame(runEdgeScroll);
    };

    const scheduleEdgeScroll = () => {
      if (edgeFrameHandle !== null) return;
      edgeFrameHandle = window.requestAnimationFrame(runEdgeScroll);
    };

    const updateEdgeScrollFromPointer = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      if (point.x < 0 || point.y < 0 || point.x > rect.width || point.y > rect.height) {
        stopEdgeScroll();
        return;
      }

      edgePoint = point;
      if (dragging || !hasEdgeScrollVelocity(point)) {
        lastEdgeFrame = null;
        cancelPendingEdgeFrame();
        return;
      }
      scheduleEdgeScroll();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        touchTracker.pointerDown(touchPoint(canvas, event), event.timeStamp);
        canvas.setPointerCapture?.(event.pointerId);
        stopEdgeScroll();
        return;
      }
      if (event.button !== 2) return;
      event.preventDefault();
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.style.cursor = "grabbing";
      canvas.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        const gestures = touchTracker.pointerMove(touchPoint(canvas, event));
        for (const gesture of gestures) {
          if (gesture.type === "twoFingerPan" || gesture.type === "pinchZoom") {
            applyTouchCameraGesture(cameraRef.current, gesture, getWorldBounds(), viewport());
          }
        }
        return;
      }
      updateEdgeScrollFromPointer(event);
      if (!dragging) return;
      event.preventDefault();
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      panCamera(cameraRef.current, -dx / cameraRef.current.zoom, -dy / cameraRef.current.zoom);
      clamp();
    };

    const endDrag = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        touchTracker.pointerUp(event.pointerId);
        canvas.releasePointerCapture?.(event.pointerId);
        return;
      }
      if (!dragging) return;
      dragging = false;
      canvas.style.cursor = "crosshair";
      canvas.releasePointerCapture?.(event.pointerId);
      if (edgePoint && hasEdgeScrollVelocity(edgePoint)) scheduleEdgeScroll();
    };

    const onPointerLeave = () => {
      stopEdgeScroll();
    };

    const onPointerCancel = (event: PointerEvent) => {
      stopEdgeScroll();
      if (event.pointerType === "touch") {
        touchTracker.pointerCancel(event.pointerId);
        canvas.releasePointerCapture?.(event.pointerId);
        return;
      }
      endDrag(event);
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const next = nextZoomStep(cameraRef.current.zoom, event.deltaY < 0 ? 1 : -1);
      zoomCameraAt(
        cameraRef.current,
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        next,
        getWorldBounds(),
        viewport(),
      );
    };

    const onContextMenu = (event: MouseEvent) => event.preventDefault();

    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (!panByArrowKey(event.key, cameraRef.current)) return;
      event.preventDefault();
      clamp();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endDrag);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      stopEdgeScroll();
    };
  }, [cameraRef, canvasRef, getWorldBounds, surfaceRef]);

  return null;
}

function touchPoint(canvas: HTMLCanvasElement, event: PointerEvent): TouchPoint {
  const rect = canvas.getBoundingClientRect();
  return {
    pointerId: event.pointerId,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}
