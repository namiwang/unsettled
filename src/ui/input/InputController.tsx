import { type MutableRefObject, type RefObject, useEffect } from "react";

import type { Camera } from "../../render/camera";
import { type HoverTile, type PickedTile, pickTile } from "../../render/picking";
import type { RenderSurface } from "../../render/types";
import type { SimRuntime } from "../../runtime/sim";

interface InputControllerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cameraRef: MutableRefObject<Camera>;
  hoverRef: MutableRefObject<HoverTile | null>;
  surfaceRef: MutableRefObject<RenderSurface>;
  runtime: SimRuntime | null;
  onPick: (tile: PickedTile | null) => void;
}

export function InputController({
  canvasRef,
  cameraRef,
  hoverRef,
  surfaceRef,
  runtime,
  onPick,
}: InputControllerProps) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const getPick = (event: MouseEvent): PickedTile | null => {
      const terrain = runtime?.sim.getWorld().terrain;
      if (!terrain) return null;
      const point = eventPoint(canvas, event);
      return pickTile(point.x, point.y, cameraRef.current, surfaceRef.current.dpr, terrain);
    };

    const onMouseMove = (event: MouseEvent) => {
      const terrain = runtime?.sim.getWorld().terrain;
      if (!terrain) {
        hoverRef.current = null;
        return;
      }
      const point = eventPoint(canvas, event);
      const picked = pickTile(point.x, point.y, cameraRef.current, surfaceRef.current.dpr, terrain);
      hoverRef.current = picked ? { ...picked, screenX: point.x, screenY: point.y } : null;
    };

    const onMouseLeave = () => {
      hoverRef.current = null;
    };

    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      onPick(getPick(event));
    };

    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("click", onClick);

    return () => {
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, [cameraRef, canvasRef, hoverRef, onPick, runtime, surfaceRef]);

  return null;
}

function eventPoint(canvas: HTMLCanvasElement, event: MouseEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}
