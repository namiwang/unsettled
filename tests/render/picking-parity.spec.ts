import "./three/mockThree";

import { describe, expect, it, vi } from "vitest";

import { createCamera } from "../../src/render/camera";
import { TILE_SIZE } from "../../src/render/constants";
import { tileToScreen } from "../../src/render/picking";
import { TileRenderer } from "../../src/render/primitives/TileRenderer";
import type { RenderCitizen } from "../../src/render/three/entities/CitizenMesh";
import { ThreeRenderer } from "../../src/render/three/Renderer";
import type { RendererFrameInput, RenderSurface } from "../../src/render/types";
import type { BuildingSnapshot, SimRuntime } from "../../src/runtime/sim";
import {
  type ResourceNodeSnapshot,
  Terrain,
  TILE_FOREST,
  TILE_GRASS,
  TILE_WATER,
} from "../../src/runtime/world";
import type { StockpileZoneSnapshot } from "../../src/runtime/zones";
import { resetThreeMock } from "./three/mockThree";

const MATRIX_SIZE = 16;
const SURFACE: RenderSurface = {
  width: MATRIX_SIZE * TILE_SIZE,
  height: MATRIX_SIZE * TILE_SIZE,
  dpr: 1,
  bufferWidth: MATRIX_SIZE * TILE_SIZE,
  bufferHeight: MATRIX_SIZE * TILE_SIZE,
};

describe("primitive/three picking parity", () => {
  it("returns identical tile-id values for a 256-click matrix", () => {
    resetThreeMock();
    const terrain = createMatrixTerrain();
    const primitive = new TileRenderer();
    const three = new ThreeRenderer();
    const input = frameInputForTerrain(terrain);
    try {
      expect(primitive.mount(mockCanvas())).toBe(true);
      expect(three.mount(document.createElement("canvas"))).toBe(true);
      primitive.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.frame(0, input);
      expect(three.getTerrainDebugInfo()).toMatchObject({
        width: MATRIX_SIZE,
        height: MATRIX_SIZE,
        season: 1,
      });

      let checked = 0;
      for (let tileY = 0; tileY < MATRIX_SIZE; tileY += 1) {
        for (let tileX = 0; tileX < MATRIX_SIZE; tileX += 1) {
          const screen = tileToScreen(tileX, tileY, input.camera);
          const screenX = screen.x + TILE_SIZE / 2;
          const screenY = screen.y + TILE_SIZE / 2;
          const primitivePick = primitive.pick({ screenX, screenY, frame: input });
          const threePick = three.pick({ screenX, screenY, frame: input });
          expect(threePick?.tileId).toBe(primitivePick?.tileId);
          checked += 1;
        }
      }
      expect(checked).toBe(256);
    } finally {
      primitive.dispose();
      three.dispose();
    }
  });

  it("returns identical entity ids for citizen, building, and resource clicks", () => {
    resetThreeMock();
    const terrain = createMatrixTerrain();
    const citizen = citizenAt(101, 2, 2);
    const building = buildingAt(202, 5, 4, 2, 2);
    const resourceNode = resourceNodeAt(303, 8, 3);
    const runtime = runtimeForEntities(terrain, {
      citizens: [citizen],
      buildings: [building],
      resourceNodes: [resourceNode],
    });
    const primitive = new TileRenderer();
    const three = new ThreeRenderer();
    const input = frameInputForRuntime(runtime);
    try {
      expect(primitive.mount(mockCanvas())).toBe(true);
      expect(three.mount(document.createElement("canvas"))).toBe(true);
      primitive.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.frame(0, input);

      for (const fixture of [
        { tileX: citizen.tileX, tileY: citizen.tileY, kind: "citizen", id: citizen.id },
        { tileX: building.x, tileY: building.y, kind: "building", id: building.id },
        {
          tileX: resourceNode.tileX,
          tileY: resourceNode.tileY,
          kind: "resource-node",
          id: resourceNode.id,
        },
      ] as const) {
        const screen = tileToScreen(fixture.tileX, fixture.tileY, input.camera);
        const screenX = screen.x + TILE_SIZE / 2;
        const screenY = screen.y + TILE_SIZE / 2;
        const primitivePick = primitive.pick({ screenX, screenY, frame: input });
        const threePick = three.pick({ screenX, screenY, frame: input });
        expect(threePick?.tileId).toBe(primitivePick?.tileId);
        expect(primitivePick?.entity).toMatchObject({ kind: fixture.kind, id: fixture.id });
        expect(threePick?.entity).toMatchObject(primitivePick?.entity ?? {});
      }
    } finally {
      primitive.dispose();
      three.dispose();
    }
  });

  it("returns matching tile ids for non-origin building and stockpile footprint clicks", () => {
    resetThreeMock();
    const terrain = createMatrixTerrain();
    const building = buildingAt(404, 5, 4, 3, 2);
    const stockpile = stockpileAt(505, 10, 6, 3, 2);
    const runtime = runtimeForEntities(terrain, {
      citizens: [],
      buildings: [building],
      resourceNodes: [],
      stockpiles: [stockpile],
    });
    const primitive = new TileRenderer();
    const three = new ThreeRenderer();
    const input = frameInputForRuntime(runtime);
    try {
      expect(primitive.mount(mockCanvas())).toBe(true);
      expect(three.mount(document.createElement("canvas"))).toBe(true);
      primitive.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
      three.frame(0, input);

      for (const fixture of [
        { tileX: building.x + 2, tileY: building.y + 1, kind: "building", id: building.id },
        { tileX: stockpile.x + 2, tileY: stockpile.y + 1, kind: "stockpile", id: stockpile.id },
      ] as const) {
        const screen = tileToScreen(fixture.tileX, fixture.tileY, input.camera);
        const screenX = screen.x + TILE_SIZE / 2;
        const screenY = screen.y + TILE_SIZE / 2;
        const primitivePick = primitive.pick({ screenX, screenY, frame: input });
        const threePick = three.pick({ screenX, screenY, frame: input });
        expect(primitivePick?.tileId).toBe(fixture.tileY * MATRIX_SIZE + fixture.tileX);
        expect(threePick?.tileId).toBe(primitivePick?.tileId);
        expect(primitivePick?.entity).toMatchObject({ kind: fixture.kind, id: fixture.id });
        expect(threePick?.entity).toMatchObject(primitivePick?.entity ?? {});
      }
    } finally {
      primitive.dispose();
      three.dispose();
    }
  });
});

function createMatrixTerrain(): Terrain {
  const terrain = new Terrain({ width: MATRIX_SIZE, height: MATRIX_SIZE });
  for (let tileY = 0; tileY < MATRIX_SIZE; tileY += 1) {
    for (let tileX = 0; tileX < MATRIX_SIZE; tileX += 1) {
      const terrainId =
        (tileX + tileY) % 11 === 0
          ? TILE_WATER
          : (tileX * 3 + tileY) % 7 === 0
            ? TILE_FOREST
            : TILE_GRASS;
      terrain.set(tileX, tileY, terrainId);
    }
  }
  return terrain;
}

function frameInputForTerrain(terrain: Terrain): RendererFrameInput {
  return frameInputForRuntime(runtimeForTerrain(terrain));
}

function frameInputForRuntime(runtime: SimRuntime): RendererFrameInput {
  return {
    runtime,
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
}

function runtimeForTerrain(terrain: Terrain): SimRuntime {
  return {
    sim: {
      getWorld: () => ({ terrain }),
      getCalendar: () => ({ season: "Summer" }),
      getCitizens: () => [],
      getResourceNodes: () => [],
      getLooseItems: () => [],
      getStockpiles: () => [],
      getBuildings: () => [],
    },
    getTick: () => 0,
    getTickAlpha: () => 1,
    getStats: () => ({ tick: 0, tps: 0, speed: 1, paused: false, simMs: 0 }),
    paused: () => false,
  } as unknown as SimRuntime;
}

function runtimeForEntities(
  terrain: Terrain,
  entities: {
    readonly citizens: readonly RenderCitizen[];
    readonly buildings: readonly BuildingSnapshot[];
    readonly resourceNodes: readonly ResourceNodeSnapshot[];
    readonly stockpiles?: readonly StockpileZoneSnapshot[];
  },
): SimRuntime {
  const stockpiles = entities.stockpiles ?? [];
  return {
    sim: {
      getWorld: () => ({ terrain }),
      getCalendar: () => ({ season: "Summer" }),
      getCitizens: () => entities.citizens,
      getResourceNodes: () => entities.resourceNodes,
      getLooseItems: () => [],
      getStockpiles: () => stockpiles,
      getBuildings: () => entities.buildings,
      getCitizenAtTile: (tileX: number, tileY: number) =>
        entities.citizens.find((citizen) => citizen.tileX === tileX && citizen.tileY === tileY) ??
        null,
      getBuildingAtTile: (tileX: number, tileY: number) =>
        entities.buildings.find((building) =>
          building.footprintTiles.some((tile) => tile.x === tileX && tile.y === tileY),
        ) ?? null,
      getResourceNodeAtTile: (tileX: number, tileY: number) =>
        entities.resourceNodes.find((node) => node.tileX === tileX && node.tileY === tileY) ??
        null,
      getLooseItemsAtTile: () => [],
      getStockpileAtTile: (tileX: number, tileY: number) =>
        stockpiles.find(
          (stockpile) =>
            tileX >= stockpile.x &&
            tileY >= stockpile.y &&
            tileX < stockpile.x + stockpile.w &&
            tileY < stockpile.y + stockpile.h,
        ) ?? null,
    },
    getTick: () => 0,
    getTickAlpha: () => 1,
    getStats: () => ({ tick: 0, tps: 0, speed: 1, paused: false, simMs: 0 }),
    paused: () => false,
  } as unknown as SimRuntime;
}

function citizenAt(id: number, tileX: number, tileY: number): RenderCitizen {
  return {
    id,
    tileX,
    tileY,
    prevTileX: tileX,
    prevTileY: tileY,
    lifeStage: "adult",
    professionId: "profession.laborer",
    atHome: false,
  };
}

function resourceNodeAt(id: number, tileX: number, tileY: number): ResourceNodeSnapshot {
  return {
    id,
    kind: "tree",
    tileX,
    tileY,
    hits: 6,
    maxHits: 6,
    dropResource: "resource.log",
    dropCount: 1,
    createdTick: 0,
    matureTick: null,
  };
}

function buildingAt(id: number, x: number, y: number, w: number, h: number): BuildingSnapshot {
  return {
    id,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    x,
    y,
    rotation: 0,
    w,
    h,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 0,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: x,
    deliveryTileY: y,
    footprintTiles: Array.from({ length: w * h }, (_unused, index) => ({
      x: x + (index % w),
      y: y + Math.trunc(index / w),
    })),
    buildCost: [],
    reservations: [],
  };
}

function stockpileAt(id: number, x: number, y: number, w: number, h: number): StockpileZoneSnapshot {
  return {
    id,
    kind: "stockpile",
    x,
    y,
    w,
    h,
    acceptFlags: ["Wood", "Construction"],
    reservedCount: 0,
    occupancy: 0,
    slots: Array.from({ length: w * h }, () => ({ resourceId: null, count: 0 })),
  };
}

function mockCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  vi.spyOn(canvas, "getContext").mockImplementation((contextId) =>
    contextId === "2d" ? mockContext() : null,
  );
  return canvas;
}

function mockContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 24 })),
    setLineDash: vi.fn(),
    imageSmoothingEnabled: true,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
  } as unknown as CanvasRenderingContext2D;
}
