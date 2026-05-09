import { type MutableRefObject, type RefObject, useEffect } from "react";

import type { Camera } from "../../render/camera";
import { TILE_SIZE } from "../../render/constants";
import type { HoverTile, PickedTile } from "../../render/picking";
import type { RenderSurface } from "../../render/types";
import type { BuildingPlacementValidation, SimRuntime } from "../../runtime/sim";
import {
  cancelPlacement,
  finishPlacement,
  type PlacementState,
  rotatePlacement,
  updatePlacementHover,
} from "../placement";
import {
  TOUCH_LONG_PRESS_MS,
  type TouchGesture,
  TouchGestureTracker,
  type TouchPoint,
} from "./touch";

interface InputControllerProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  cameraRef: MutableRefObject<Camera>;
  hoverRef: MutableRefObject<HoverTile | null>;
  surfaceRef: MutableRefObject<RenderSurface>;
  runtime: SimRuntime | null;
  selectedCitizenIds: readonly number[];
  onCitizenSelectionChange: (ids: readonly number[]) => void;
  onBuildingSelectionChange: (buildingId: number | null) => void;
  placement: PlacementState;
  onPlacementChange: (placement: PlacementState) => void;
  onBuildMenuOpen: () => void;
  pickAtScreen: (screenX: number, screenY: number) => PickedTile | null;
  onPick: (tile: PickedTile | null) => void;
}

const SIM_NOT_READY: BuildingPlacementValidation = {
  ok: false,
  code: "unknown-definition",
  reason: "blocked: sim not ready",
};

export function InputController({
  canvasRef,
  cameraRef,
  hoverRef,
  surfaceRef,
  runtime,
  selectedCitizenIds,
  onCitizenSelectionChange,
  onBuildingSelectionChange,
  placement,
  onPlacementChange,
  onBuildMenuOpen,
  pickAtScreen,
  onPick,
}: InputControllerProps) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let dragStart: { x: number; y: number } | null = null;
    let dragActive = false;
    let zoneDragActive = false;
    let zoneKeyHeld = false;
    const touchTracker = new TouchGestureTracker();
    let touchLongPressTimer: number | null = null;

    const getPick = (point: { x: number; y: number }): PickedTile | null => {
      return pickAtScreen(point.x, point.y);
    };

    const validatePlacement = (picked: PickedTile | null): BuildingPlacementValidation => {
      if (placement.mode !== "placing" || !placement.defId || !picked || !runtime) return SIM_NOT_READY;
      return runtime.sim.validateBuildingPlacement({
        defId: placement.defId,
        x: picked.x,
        y: picked.y,
        rotation: placement.rotation,
      });
    };

    const clearTouchLongPressTimer = () => {
      if (touchLongPressTimer === null) return;
      window.clearTimeout(touchLongPressTimer);
      touchLongPressTimer = null;
    };

    const handleTouchGestures = (gestures: readonly TouchGesture[]) => {
      for (const gesture of gestures) {
        if (gesture.type === "tap") {
          handleTapAction(gesture.point, false);
        } else if (gesture.type === "longPress") {
          performContextAction(gesture.point);
        }
      }
    };

    const scheduleTouchLongPress = (event: PointerEvent) => {
      clearTouchLongPressTimer();
      const startedAt = event.timeStamp;
      touchLongPressTimer = window.setTimeout(() => {
        touchLongPressTimer = null;
        handleTouchGestures(touchTracker.advance(startedAt + TOUCH_LONG_PRESS_MS));
      }, TOUCH_LONG_PRESS_MS);
    };

    const handleTapAction = (point: { x: number; y: number }, shiftKey: boolean) => {
      if (placement.mode === "placing") {
        const picked = getPick(point);
        onPick(picked);
        const validation = validatePlacement(picked);
        if (runtime && picked && placement.defId && validation.ok) {
          runtime.sim.commandPlaceBuilding({
            defId: placement.defId,
            x: picked.x,
            y: picked.y,
            rotation: placement.rotation,
          });
          onPlacementChange(finishPlacement());
          return;
        }
        if (picked) onPlacementChange(updatePlacementHover(placement, picked.x, picked.y, validation));
        return;
      }

      const picked = getPick(point);
      onPick(picked);
      if (!picked || !runtime) {
        onBuildingSelectionChange(null);
        onCitizenSelectionChange([]);
        return;
      }
      if (picked.entity?.kind === "building") {
        onBuildingSelectionChange(picked.entity.id);
        onCitizenSelectionChange([]);
        return;
      }
      if (picked.entity?.kind === "citizen") {
        onBuildingSelectionChange(null);
        selectCitizen(picked.entity.id, shiftKey, selectedCitizenIds, onCitizenSelectionChange);
        return;
      }
      if (picked.entity) {
        onBuildingSelectionChange(null);
        onCitizenSelectionChange([]);
        return;
      }
      const building = runtime.sim.getBuildingAtTile(picked.x, picked.y);
      if (building) {
        onBuildingSelectionChange(building.id);
        onCitizenSelectionChange([]);
        return;
      }
      onBuildingSelectionChange(null);
      const citizen = runtime.sim.getCitizenAtTile(picked.x, picked.y);
      if (!citizen) {
        onCitizenSelectionChange([]);
        return;
      }
      if (shiftKey) {
        const existing = new Set(selectedCitizenIds);
        if (existing.has(citizen.id)) existing.delete(citizen.id);
        else existing.add(citizen.id);
        onCitizenSelectionChange(Array.from(existing).sort((leftId, rightId) => leftId - rightId));
      } else {
        onCitizenSelectionChange([citizen.id]);
      }
    };

    const performContextAction = (point: { x: number; y: number }) => {
      if (placement.mode === "placing") {
        onPlacementChange(cancelPlacement(placement));
        return;
      }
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

    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === "z") zoneKeyHeld = true;
      if (key === "b") {
        event.preventDefault();
        onBuildMenuOpen();
        return;
      }
      if (placement.mode !== "placing") return;
      if (key === "r") {
        event.preventDefault();
        onPlacementChange(rotatePlacement(placement));
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onPlacementChange(cancelPlacement(placement));
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "z") zoneKeyHeld = false;
    };

    const onMouseMove = (event: MouseEvent) => {
      const point = eventPoint(canvas, event);
      const picked = getPick(point);
      hoverRef.current = picked ? { ...picked, screenX: point.x, screenY: point.y } : null;
      if (placement.mode === "placing" && picked) {
        onPlacementChange(updatePlacementHover(placement, picked.x, picked.y, validatePlacement(picked)));
      }
    };

    const onMouseLeave = () => {
      hoverRef.current = null;
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        touchTracker.pointerDown(touchPoint(canvas, event), event.timeStamp);
        if (touchTracker.activePointerCount() === 1) scheduleTouchLongPress(event);
        else clearTouchLongPressTimer();
        return;
      }
      if (event.button !== 0) return;
      dragStart = eventPoint(canvas, event);
      dragActive = false;
      zoneDragActive = zoneKeyHeld;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        const gestures = touchTracker.pointerMove(touchPoint(canvas, event));
        if (touchTracker.activePointerCount() !== 1) clearTouchLongPressTimer();
        handleTouchGestures(gestures);
        return;
      }
      if (!dragStart || event.buttons !== 1) return;
      const point = eventPoint(canvas, event);
      const distance = Math.abs(point.x - dragStart.x) + Math.abs(point.y - dragStart.y);
      if (distance > 6) dragActive = true;
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        event.preventDefault();
        clearTouchLongPressTimer();
        handleTouchGestures(touchTracker.pointerUp(event.pointerId));
        return;
      }
      if (event.button !== 0 || !dragStart) return;
      const end = eventPoint(canvas, event);
      const start = dragStart;
      dragStart = null;

      if (placement.mode === "placing") {
        dragActive = false;
        zoneDragActive = false;
        const picked = getPick(end);
        onPick(picked);
        const validation = validatePlacement(picked);
        if (runtime && picked && placement.defId && validation.ok) {
          runtime.sim.commandPlaceBuilding({
            defId: placement.defId,
            x: picked.x,
            y: picked.y,
            rotation: placement.rotation,
          });
          onPlacementChange(finishPlacement());
          return;
        }
        if (picked) onPlacementChange(updatePlacementHover(placement, picked.x, picked.y, validation));
        return;
      }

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
        onBuildingSelectionChange(null);
        onCitizenSelectionChange(citizensInScreenRect(runtime, cameraRef.current, start, end));
        return;
      }
      zoneDragActive = false;

      handleTapAction(end, event.shiftKey);
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      clearTouchLongPressTimer();
      touchTracker.pointerCancel(event.pointerId);
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const point = eventPoint(canvas, event);
      performContextAction(point);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    canvas.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("mouseleave", onMouseLeave);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("contextmenu", onContextMenu);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("mouseleave", onMouseLeave);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("contextmenu", onContextMenu);
      clearTouchLongPressTimer();
    };
  }, [
    cameraRef,
    canvasRef,
    hoverRef,
    onBuildMenuOpen,
    onBuildingSelectionChange,
    onCitizenSelectionChange,
    onPick,
    onPlacementChange,
    pickAtScreen,
    placement,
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

function touchPoint(canvas: HTMLCanvasElement, event: PointerEvent): TouchPoint {
  const rect = canvas.getBoundingClientRect();
  return {
    pointerId: event.pointerId,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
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

function selectCitizen(
  citizenId: number,
  shiftKey: boolean,
  selectedCitizenIds: readonly number[],
  onCitizenSelectionChange: (ids: readonly number[]) => void,
): void {
  if (!shiftKey) {
    onCitizenSelectionChange([citizenId]);
    return;
  }
  const existing = new Set(selectedCitizenIds);
  if (existing.has(citizenId)) existing.delete(citizenId);
  else existing.add(citizenId);
  onCitizenSelectionChange(Array.from(existing).sort((leftId, rightId) => leftId - rightId));
}
