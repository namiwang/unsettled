import "./mockThree";

import { describe, expect, it } from "vitest";

import { EMPTY_RUNTIME_STATE, type SnapshotState } from "../../../src/engine/snapshot";
import { createCamera } from "../../../src/render/camera";
import {
  createEmptyRenderSnapshot,
  updateRenderSnapshotFromSnapshotState,
} from "../../../src/render/snapshot-decoder";
import { ThreeCameraController } from "../../../src/render/three/Camera";
import { ThreeRenderer } from "../../../src/render/three/Renderer";
import type { RendererFrameInput, RenderSurface } from "../../../src/render/types";
import { getThreeMock, resetThreeMock } from "./mockThree";

const SURFACE: RenderSurface = {
  width: 320,
  height: 180,
  dpr: 2,
  bufferWidth: 640,
  bufferHeight: 360,
};

const FRAME_INPUT: RendererFrameInput = {
  runtime: null,
  camera: createCamera(),
  surface: SURFACE,
  overlays: 0,
  hover: null,
  picked: null,
  selectedCitizenIds: [],
  selectedBuildingId: null,
  tickAlpha: 1,
  pathOverlayHeld: false,
  placementGhost: null,
};

describe("three renderer scaffold", () => {
  it("mounts a WebGL renderer, draws an empty scene, and disposes cleanly", () => {
    resetThreeMock();
    const canvas = document.createElement("canvas");
    const renderer = new ThreeRenderer();

    expect(renderer.mount(canvas)).toBe(true);
    renderer.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
    renderer.frame(0, FRAME_INPUT);

    const webgl = getThreeMock().instances[0];
    expect(webgl).toBeDefined();
    expect(webgl?.domElement).toBe(canvas);
    expect(webgl?.setPixelRatio).toHaveBeenCalledWith(2);
    expect(webgl?.setSize).toHaveBeenCalledWith(320, 180, false);
    expect(webgl?.setClearColor).toHaveBeenCalledWith("#121821", 1);
    expect(webgl?.render).toHaveBeenCalledTimes(1);

    renderer.dispose();
    expect(webgl?.dispose).toHaveBeenCalledTimes(1);
    expect(webgl?.forceContextLoss).not.toHaveBeenCalled();
  });

  it("does not force context loss across a dev remount", () => {
    resetThreeMock();
    const canvas = document.createElement("canvas");
    const renderer = new ThreeRenderer();

    expect(renderer.mount(canvas)).toBe(true);
    const firstWebgl = getThreeMock().instances[0];

    renderer.dispose();
    expect(renderer.mount(canvas)).toBe(true);
    const secondWebgl = getThreeMock().instances[1];

    expect(firstWebgl?.dispose).toHaveBeenCalledTimes(1);
    expect(firstWebgl?.forceContextLoss).not.toHaveBeenCalled();
    expect(secondWebgl).toBeDefined();
    expect(secondWebgl?.domElement).toBe(canvas);
  });

  it("pauses render calls while the WebGL context is lost and resumes after restore", () => {
    resetThreeMock();
    const canvas = document.createElement("canvas");
    const renderer = new ThreeRenderer();
    expect(renderer.mount(canvas)).toBe(true);
    const webgl = getThreeMock().instances[0];

    renderer.frame(0, FRAME_INPUT);
    canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    renderer.frame(16, FRAME_INPUT);
    expect(webgl?.render).toHaveBeenCalledTimes(1);

    canvas.dispatchEvent(new Event("webglcontextrestored"));
    renderer.frame(32, FRAME_INPUT);
    expect(webgl?.render).toHaveBeenCalledTimes(2);
  });

  it("walks a decoded snapshot view without drawing terrain or entities yet", () => {
    const renderer = new ThreeRenderer();
    const view = createEmptyRenderSnapshot();
    const state: SnapshotState = {
      tick: 7,
      seed: 5n,
      contentVersion: "base@test",
      width: 2,
      height: 2,
      terrain: new Uint8Array([0, 1, 2, 3]),
      entityCount: 1,
      citizens: [
        {
          id: 1,
          tileX: 1,
          tileY: 1,
          prevTileX: 0,
          prevTileY: 1,
          state: 0,
          facing: 0,
          pathStep: 0,
          targetTileX: 1,
          targetTileY: 1,
          stuckCount: 0,
          ticksAtLastTile: 0,
          path: new Uint8Array(),
        },
      ],
      runtime: {
        ...EMPTY_RUNTIME_STATE,
        resourceNodes: [
          {
            id: 1,
            kind: "tree",
            tileX: 0,
            tileY: 0,
            hits: 1,
            maxHits: 2,
            dropResource: "resource.log",
            dropCount: 1,
          },
        ],
        looseItems: [{ id: 1, resourceId: "resource.log", count: 1, tileX: 1, tileY: 0 }],
        stockpiles: [
          {
            id: 1,
            kind: "stockpile",
            x: 0,
            y: 1,
            w: 1,
            h: 1,
            acceptFlags: [],
            reservedCount: 0,
            occupancy: 0,
            slots: [],
          },
        ],
        buildings: [{ id: 1, x: 1, y: 1 }],
      },
    };

    renderer.render(updateRenderSnapshotFromSnapshotState(state, view));

    expect(renderer.getLastSnapshotStats()).toMatchObject({
      terrainCells: 4,
      citizens: 1,
      resourceNodes: 1,
      looseItems: 1,
      stockpiles: 1,
      buildings: 1,
    });
  });

  it("maps the existing top-down camera pan and zoom into a perspective camera", async () => {
    const { PerspectiveCamera } = await import("three");
    const controller = new ThreeCameraController();
    const camera = new PerspectiveCamera(50, 1, 0.1, 4096);
    const source = { x: 240, y: 480, zoom: 1 as const };

    controller.sync(camera, source, { width: 240, height: 120, dpr: 1, bufferWidth: 240, bufferHeight: 120 });
    const zoomOneHeight = camera.position.y;
    expect(camera.position.x).toBeCloseTo(15);
    expect(camera.position.z).toBeLessThan(22.5);

    controller.sync(camera, { ...source, zoom: 2 }, { width: 240, height: 120, dpr: 1, bufferWidth: 240, bufferHeight: 120 });
    expect(camera.position.y).toBeLessThan(zoomOneHeight);
  });
});
