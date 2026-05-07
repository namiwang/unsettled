import { type MutableRefObject, type RefObject, useEffect } from "react";

import {
  type Camera,
  clampCamera,
  nextZoomStep,
  panByArrowKey,
  panCamera,
  type ViewportSize,
  type WorldPixelBounds,
  zoomCameraAt,
} from "../../render/camera";
import type { RenderSurface } from "../../render/types";
import { isEditableTarget } from "./keyboard";

interface CameraControllerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cameraRef: MutableRefObject<Camera>;
  surfaceRef: MutableRefObject<RenderSurface>;
  getWorldBounds: () => WorldPixelBounds;
}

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

    const viewport = (): ViewportSize => ({
      width: surfaceRef.current.width,
      height: surfaceRef.current.height,
    });

    const clamp = () => clampCamera(cameraRef.current, getWorldBounds(), viewport());

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 2) return;
      event.preventDefault();
      dragging = true;
      lastX = event.clientX;
      lastY = event.clientY;
      canvas.style.cursor = "grabbing";
      canvas.setPointerCapture?.(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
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
      if (!dragging) return;
      dragging = false;
      canvas.style.cursor = "crosshair";
      canvas.releasePointerCapture?.(event.pointerId);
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
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endDrag);
      canvas.removeEventListener("pointercancel", endDrag);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cameraRef, canvasRef, getWorldBounds, surfaceRef]);

  return null;
}
