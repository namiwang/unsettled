import "./three/mockThree";

import { describe, expect, it, vi } from "vitest";

import buildingsJson from "../../content/base/buildings.json";
import manifestJson from "../../content/base/manifest.json";
import professionsJson from "../../content/base/professions.json";
import resourcesJson from "../../content/base/resources.json";
import tradersJson from "../../content/base/traders.json";
import type { ContentBundle } from "../../src/engine/content/schema";
import { createSim, type Sim } from "../../src/engine/ecs";
import { createCamera } from "../../src/render/camera";
import { TileRenderer } from "../../src/render/primitives/TileRenderer";
import type { Renderer } from "../../src/render/Renderer";
import { ThreeRenderer } from "../../src/render/three/Renderer";
import type { RendererFrameInput, RenderSurface } from "../../src/render/types";
import type { SimRuntime } from "../../src/runtime/sim";
import { resetThreeMock } from "./three/mockThree";

const BASE_CONTENT = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson,
  buildings: buildingsJson,
  professions: professionsJson,
  traders: tradersJson,
} as unknown as ContentBundle;

const SURFACE: RenderSurface = {
  width: 320,
  height: 240,
  dpr: 1,
  bufferWidth: 320,
  bufferHeight: 240,
};

interface ParityScenario {
  readonly name: string;
  readonly ticks: number;
  createSim(): Sim;
  applyCommands?(sim: Sim): void;
}

const SCENARIOS: readonly ParityScenario[] = [
  {
    name: "phase-1.2-style empty seeded world",
    ticks: 64,
    createSim: () =>
      createSim({
        seed: 12n,
        contentVersion: "base@parity",
        width: 16,
        height: 16,
        citizenCount: 0,
      }),
  },
  {
    name: "phase-1.4-style pathing citizens",
    ticks: 96,
    createSim: () =>
      createSim({
        seed: 14n,
        contentVersion: "base@parity",
        width: 64,
        height: 64,
        citizenCount: 12,
      }),
    applyCommands: (sim) => {
      for (const citizen of sim.getCitizens()) {
        sim.commandGoto(citizen.id, {
          x: Math.min(63, citizen.tileX + 5),
          y: citizen.tileY,
        });
      }
    },
  },
  {
    name: "phase-2.5-style survival content",
    ticks: 360,
    createSim: () =>
      createSim({
        seed: 25n,
        contentBundle: BASE_CONTENT,
        contentVersion: `base@${BASE_CONTENT.contentVersion}`,
        width: 48,
        height: 48,
        citizenCount: 5,
        autonomousJobs: true,
        defaultStockpile: true,
      }),
  },
];

describe("renderer sim-byte parity", () => {
  for (const scenario of SCENARIOS) {
    it(`keeps snapshot bytes equal for ${scenario.name}`, () => {
      resetThreeMock();
      const primitive = runScenarioWithRenderer(scenario, () => new TileRenderer());
      resetThreeMock();
      const three = runScenarioWithRenderer(scenario, () => new ThreeRenderer());

      expect(three).toEqual(primitive);
    });
  }
});

function runScenarioWithRenderer(
  scenario: ParityScenario,
  createRenderer: () => Renderer,
): readonly number[] {
  const sim = scenario.createSim();
  const renderer = createRenderer();
  try {
    scenario.applyCommands?.(sim);
    const canvas = mountCanvas(renderer);
    expect(renderer.mount(canvas)).toBe(true);
    renderer.resize(SURFACE.width, SURFACE.height, SURFACE.dpr);
    const input = frameInputForSim(sim);
    renderer.frame(0, input);
    for (let tick = 0; tick < scenario.ticks; tick += 1) {
      if (tick % 24 === 0) renderer.frame(tick * 16, input);
      sim.tickOnce();
    }
    renderer.frame(scenario.ticks * 16, input);
    return Array.from(sim.takeSnapshot().bytes);
  } finally {
    renderer.dispose();
    sim.dispose();
  }
}

function frameInputForSim(sim: Sim): RendererFrameInput {
  return {
    runtime: runtimeForSim(sim),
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

function runtimeForSim(sim: Sim): SimRuntime {
  return {
    sim,
    paused: () => false,
    getTick: () => sim.getTick(),
    getStats: () => ({
      tick: sim.getTick(),
      tps: 0,
      speed: 1,
      paused: false,
      simMs: 0,
    }),
  } as unknown as SimRuntime;
}

function mountCanvas(renderer: Renderer): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  if (renderer.kind === "primitive") {
    const ctx = mockContext();
    vi.spyOn(canvas, "getContext").mockImplementation((contextId) =>
      contextId === "2d" ? ctx : null,
    );
  }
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
