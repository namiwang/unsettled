import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef } from "react";

import type { AudioBus } from "../audio/AudioBus";
import type { BuildingDef } from "../engine/content/schema";
import type { SimRuntime } from "../runtime/sim";
import { overlayMaskFromDigit } from "../ui/debug/overlays";
import { CameraController } from "../ui/input/CameraController";
import { InputController } from "../ui/input/InputController";
import { digitFromOverlayKey, isEditableTarget, isOverlayChordPrefix } from "../ui/input/keyboard";
import { placementGhostForState, type PlacementState } from "../ui/placement";
import { centerCamera, centerCameraOnTile, createCamera } from "./camera";
import { RENDER_STATS_REFRESH_MS } from "./constants";
import { createRenderLoop } from "./loop";
import type { HoverTile, PickedTile } from "./picking";
import type { Renderer } from "./Renderer";
import { createRenderStatsSampler, type RenderStatsSnapshot } from "./stats";
import type { ShadowQuality } from "./three/lighting/shadows";
import { ThreeRenderer } from "./three/Renderer";
import {
  type RendererFrameInput,
  type RenderSurface,
  resolveCanvasSize,
  worldBoundsForRuntime,
} from "./types";

interface RenderRootProps {
  runtime: SimRuntime | null;
  focusTarget: MapFocusTarget | null;
  overlayMask: number;
  onOverlayMaskChange: Dispatch<SetStateAction<number>>;
  onPick: (tile: PickedTile | null) => void;
  onRenderStats: (stats: RenderStatsSnapshot) => void;
  selectedCitizenIds: readonly number[];
  selectedBuildingId: number | null;
  onCitizenSelectionChange: (ids: readonly number[]) => void;
  onBuildingSelectionChange: (buildingId: number | null) => void;
  buildingDefinitions: readonly BuildingDef[];
  placement: PlacementState;
  shadowQuality: ShadowQuality;
  audioBus: AudioBus;
  reducedMotion: boolean;
  onPlacementChange: (placement: PlacementState) => void;
  onBuildMenuOpen: () => void;
}

export interface MapFocusTarget {
  readonly tileX: number;
  readonly tileY: number;
  readonly requestId: number;
}

const INITIAL_SURFACE: RenderSurface = {
  width: 1,
  height: 1,
  dpr: 1,
  bufferWidth: 1,
  bufferHeight: 1,
};

export function RenderRoot({
  runtime,
  focusTarget,
  overlayMask,
  onOverlayMaskChange,
  onPick,
  onRenderStats,
  selectedCitizenIds,
  selectedBuildingId,
  onCitizenSelectionChange,
  onBuildingSelectionChange,
  buildingDefinitions,
  placement,
  shadowQuality,
  audioBus,
  reducedMotion,
  onPlacementChange,
  onBuildMenuOpen,
}: RenderRootProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef(createCamera());
  const surfaceRef = useRef<RenderSurface>(INITIAL_SURFACE);
  const hoverRef = useRef<HoverTile | null>(null);
  const pickedRef = useRef<PickedTile | null>(null);
  const runtimeRef = useRef<SimRuntime | null>(runtime);
  const overlayRef = useRef(overlayMask);
  const shadowQualityRef = useRef(shadowQuality);
  const audioBusRef = useRef(audioBus);
  const reducedMotionRef = useRef(reducedMotion);
  const selectedCitizenIdsRef = useRef<readonly number[]>(selectedCitizenIds);
  const selectedBuildingIdRef = useRef<number | null>(selectedBuildingId);
  const pathOverlayHeldRef = useRef(false);
  const centeredRef = useRef(false);
  const renderer = useMemo<Renderer>(() => new ThreeRenderer(), []);
  const rendererKey = renderer.kind;
  const placementGhost = useMemo(
    () => placementGhostForState(placement, buildingDefinitions),
    [buildingDefinitions, placement],
  );
  const placementGhostRef = useRef(placementGhost);

  runtimeRef.current = runtime;
  overlayRef.current = overlayMask;
  shadowQualityRef.current = shadowQuality;
  audioBusRef.current = audioBus;
  reducedMotionRef.current = reducedMotion;
  selectedCitizenIdsRef.current = selectedCitizenIds;
  selectedBuildingIdRef.current = selectedBuildingId;

  const getWorldBounds = useCallback(() => worldBoundsForRuntime(runtimeRef.current), []);
  placementGhostRef.current = placementGhost;

  const getRendererFrameInput = useCallback(
    (rafNow: DOMHighResTimeStamp): RendererFrameInput => ({
      runtime: runtimeRef.current,
      camera: cameraRef.current,
      surface: surfaceRef.current,
      overlays: import.meta.env.DEV ? overlayRef.current : 0,
      hover: hoverRef.current,
      picked: pickedRef.current,
      selectedCitizenIds: selectedCitizenIdsRef.current,
      selectedBuildingId: selectedBuildingIdRef.current,
      tickAlpha: runtimeRef.current?.getTickAlpha(rafNow) ?? 1,
      pathOverlayHeld: pathOverlayHeldRef.current,
      placementGhost: placementGhostRef.current,
      shadowQuality: shadowQualityRef.current,
      audioBus: audioBusRef.current,
      reducedMotion: reducedMotionRef.current,
    }),
    [],
  );

  const pickAtScreen = useCallback(
    (screenX: number, screenY: number): PickedTile | null =>
      renderer.pick({ screenX, screenY, frame: getRendererFrameInput(0) }),
    [getRendererFrameInput, renderer],
  );

  const handlePick = useCallback(
    (tile: PickedTile | null) => {
      pickedRef.current = tile;
      onPick(tile);
    },
    [onPick],
  );

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;

    let armed = false;
    let clearTimer: number | null = null;

    const disarm = () => {
      armed = false;
      if (clearTimer !== null) {
        window.clearTimeout(clearTimer);
        clearTimer = null;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (isOverlayChordPrefix(event.key)) {
        event.preventDefault();
        armed = true;
        if (clearTimer !== null) window.clearTimeout(clearTimer);
        clearTimer = window.setTimeout(disarm, 750);
        return;
      }
      if (!armed) return;
      const digit = digitFromOverlayKey(event.key);
      if (digit === null) return;
      event.preventDefault();
      onOverlayMaskChange((mask) => overlayMaskFromDigit(mask, digit));
      disarm();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      disarm();
    };
  }, [onOverlayMaskChange]);

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.key.toLowerCase() === "p") pathOverlayHeldRef.current = true;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "p") pathOverlayHeldRef.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      pathOverlayHeldRef.current = false;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    if (!renderer.mount(canvas)) return undefined;
    const stats = import.meta.env.DEV ? createRenderStatsSampler() : null;
    let lastStatsEmit = 0;
    let resizeHandle: number | null = null;

    const resizeNow = () => {
      const rect = canvas.getBoundingClientRect();
      const next = resolveCanvasSize(
        rect.width || canvas.clientWidth || window.innerWidth,
        rect.height || canvas.clientHeight || window.innerHeight,
        window.devicePixelRatio,
      );
      canvas.width = next.bufferWidth;
      canvas.height = next.bufferHeight;
      surfaceRef.current = next;
      renderer.resize(next.width, next.height, next.dpr);
      if (!centeredRef.current) {
        centerCamera(cameraRef.current, getWorldBounds(), next);
        centeredRef.current = true;
      }
    };

    const scheduleResize = () => {
      if (resizeHandle !== null) return;
      resizeHandle = requestAnimationFrame(() => {
        resizeHandle = null;
        resizeNow();
      });
    };

    resizeNow();

    const loop = createRenderLoop({
      renderer,
      getFrameInput: getRendererFrameInput,
      ...(import.meta.env.DEV
        ? {
            onFrame: (sample) => {
              if (!stats) return;
              const snapshot = stats.record({
                now: sample.rafNow,
                frameMs: sample.frameMs,
                renderMs: sample.renderMs,
                simMs: sample.simMs,
              });
              if (sample.rafNow - lastStatsEmit >= RENDER_STATS_REFRESH_MS) {
                lastStatsEmit = sample.rafNow;
                onRenderStats(snapshot);
              }
            },
          }
        : {}),
    });

    const onVisibility = () => {
      if (document.hidden) {
        loop.stop();
        stats?.reset();
        return;
      }
      loop.start();
    };

    let observer: ResizeObserver | null = null;
    if (window.ResizeObserver) {
      observer = new window.ResizeObserver(scheduleResize);
      observer.observe(canvas);
    } else {
      window.addEventListener("resize", scheduleResize);
    }

    document.addEventListener("visibilitychange", onVisibility);
    if (!document.hidden) loop.start();

    return () => {
      loop.stop();
      document.removeEventListener("visibilitychange", onVisibility);
      observer?.disconnect();
      window.removeEventListener("resize", scheduleResize);
      if (resizeHandle !== null) cancelAnimationFrame(resizeHandle);
      renderer.dispose();
    };
  }, [getRendererFrameInput, getWorldBounds, onRenderStats, renderer]);

  useEffect(() => {
    if (!focusTarget) return;
    centerCameraOnTile(
      cameraRef.current,
      focusTarget.tileX,
      focusTarget.tileY,
      getWorldBounds(),
      surfaceRef.current,
    );
  }, [focusTarget, getWorldBounds]);

  return (
    <>
      <canvas
        key={rendererKey}
        ref={canvasRef}
        className="render-root"
        data-testid="render-root"
        data-renderer={rendererKey}
        aria-label="settlement map"
      />
      <CameraController
        key={`camera-${rendererKey}`}
        canvasRef={canvasRef}
        cameraRef={cameraRef}
        surfaceRef={surfaceRef}
        getWorldBounds={getWorldBounds}
      />
      <InputController
        key={`input-${rendererKey}`}
        canvasRef={canvasRef}
        cameraRef={cameraRef}
        hoverRef={hoverRef}
        surfaceRef={surfaceRef}
        runtime={runtime}
        selectedCitizenIds={selectedCitizenIds}
        onCitizenSelectionChange={onCitizenSelectionChange}
        onBuildingSelectionChange={onBuildingSelectionChange}
        placement={placement}
        onPlacementChange={onPlacementChange}
        onBuildMenuOpen={onBuildMenuOpen}
        pickAtScreen={pickAtScreen}
        onPick={handlePick}
      />
    </>
  );
}
