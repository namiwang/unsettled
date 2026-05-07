import { type MutableRefObject, type RefObject, useEffect } from "react";

import type { Camera } from "../../render/camera";
import { TILE_SIZE } from "../../render/constants";
import { type HoverTile, type PickedTile, pickTile } from "../../render/picking";
import type { RenderSurface } from "../../render/types";
import type { SimRuntime } from "../../runtime/sim";

interface InputControllerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cameraRef: MutableRefObject<Camera>;
  hoverRef: MutableRefObject<HoverTile | null>;
  surfaceRef: MutableRefObject<RenderSurface>;
  runtime: SimRuntime | null;
  selectedCitizenIds: readonly number[];
  onCitizenSelectionChange: (ids: readonly number[]) => void;
  onPick: (tile: PickedTile | null) => void;
}

export function InputController({
  canvasRef,
  cameraRef,
  hoverRef,
  surfaceRef,
  runtime,
  selectedCitizenIds,
  onCitizenSelectionChange,
  onPick,
}: InputControllerProps) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let dragStart: { x: number; y: number } | null = null;
    let dragActive = false;
    let zoneDragActive = false;
    let zoneKeyHeld = false;

    const getPick = (point: { x: number; y: number }): PickedTile | null => {
      const terrain = runtime?.sim.getWorld().terrain;
      if (!terrain) return null;
      return pickTile(point.x, point.y, cameraRef.current, surfaceRef.current.dpr, terrain);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "z") zoneKeyHeld = true;
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "z") zoneKeyHeld = false;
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

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragStart = eventPoint(canvas, event);
      dragActive = false;
      zoneDragActive = zoneKeyHeld;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragStart || event.buttons !== 1) return;
      const point = eventPoint(canvas, event);
      const distance = Math.abs(point.x - dragStart.x) + Math.abs(point.y - dragStart.y);
      if (distance > 6) dragActive = true;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !dragStart) return;
      const end = eventPoint(canvas, event);
      const start = dragStart;
      dragStart = null;

      if (dragActive) {
        dragActive = false;
        if (zoneDragActive) {
          zoneDragActive = false;
          const startTile = getPick(start);
          const endTile = getPick(end);
          if (runtime && startTile && endTile) {
            const minX = Math.min(startTile.x, endTile.x);
            const minY = Math.min(startTile.y, endTile.y);
            const maxX = Math.max(startTile.x, endTile.x);
            const maxY = Math.max(startTile.y, endTile.y);
            runtime.sim.commandCreateStockpile({
              x: minX,
              y: minY,
              w: Math.min(10, maxX - minX + 1),
              h: Math.min(10, maxY - minY + 1),
            });
          }
          return;
        }
        onCitizenSelectionChange(citizensInScreenRect(runtime, cameraRef.current, start, end));
        return;
      }
      zoneDragActive = false;

      const picked = getPick(end);
      onPick(picked);
      if (!picked || !runtime) {
        onCitizenSelectionChange([]);
        return;
      }
      const citizen = runtime.sim.getCitizenAtTile(picked.x, picked.y);
      if (!citizen) {
        onCitizenSelectionChange([]);
        return;
      }
      if (event.shiftKey) {
        const existing = new Set(selectedCitizenIds);
        if (existing.has(citizen.id)) existing.delete(citizen.id);
        else existing.add(citizen.id);
        onCitizenSelectionChange(Array.from(existing).sort((leftId, rightId) => leftId - rightId));
      } else {
        onCitizenSelectionChange([citizen.id]);
      }
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const point = eventPoint(canvas, event);
      const picked = getPick(point);
      onPick(picked);
      if (!runtime || !picked) return;
      const resourceNode = runtime.sim.getResourceNodeAtTile(picked.x, picked.y);
      if (resourceNode?.kind === "tree") {
        runtime.sim.commandEnqueueChop(resourceNode.id);
        return;
      }
      if (resourceNode?.kind === "berryBush") {
        runtime.sim.commandEnqueueGather(resourceNode.id);
        return;
      }
      const selected = selectedCitizenIds.length > 0 ? selectedCitizenIds : [];
      if (selected.length === 0) {
        const citizen = runtime.sim.getCitizenAtTile(picked.x, picked.y);
        if (citizen) onCitizenSelectionChange([citizen.id]);
        return;
      }
      runtime.sim.commandGotoMany(selected, { x: picked.x, y: picked.y });
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("contextmenu", onContextMenu);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("contextmenu", onContextMenu);
    };
  }, [
    cameraRef,
    canvasRef,
    hoverRef,
    onCitizenSelectionChange,
    onPick,
    runtime,
    selectedCitizenIds,
    surfaceRef,
  ]);

  return null;
}

function eventPoint(canvas: HTMLCanvasElement, event: MouseEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function citizensInScreenRect(
  runtime: SimRuntime | null,
  camera: Camera,
  start: { x: number; y: number },
  end: { x: number; y: number },
): number[] {
  if (!runtime) return [];
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  const selected: number[] = [];
  for (const citizen of runtime.sim.getCitizens()) {
    const screenX = (citizen.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x) * camera.zoom;
    const screenY = (citizen.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y) * camera.zoom;
    if (screenX >= minX && screenX <= maxX && screenY >= minY && screenY <= maxY) {
      selected.push(citizen.id);
    }
  }
  return selected.sort((leftId, rightId) => leftId - rightId);
}
