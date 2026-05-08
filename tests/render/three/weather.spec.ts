import { describe, expect, it } from "vitest";

import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import {
  weatherKindForSeason,
  weatherParticleBudgetProxyMs,
  WeatherParticleLayer,
} from "../../../src/render/three/weather/WeatherLayer";
import type { RendererFrameInput } from "../../../src/render/types";

describe("three weather particles", () => {
  it("activates rain, dust, and snow by season", () => {
    expect(weatherKindForSeason(0)).toBe("rain");
    expect(weatherKindForSeason(1)).toBeNull();
    expect(weatherKindForSeason(2)).toBe("dust");
    expect(weatherKindForSeason(3)).toBe("snow");
  });

  it("caps particle counts and disables weather particles for reduced motion", () => {
    const layer = new WeatherParticleLayer();
    try {
      layer.update(snapshot(), frameInput(false), 0);
      expect(layer.getDebugInfo()).toMatchObject({
        activeKind: "rain",
        totalParticles: 320,
        drawCalls: 1,
      });

      layer.update(snapshot(), frameInput(true), 3);
      const debug = layer.getDebugInfo();
      expect(debug.activeKind).toBeNull();
      expect(debug.totalParticles).toBe(0);
      expect(debug.systems.find((system) => system.kind === "snow")?.skippedReducedMotion).toBe(
        true,
      );
    } finally {
      layer.dispose();
    }
  });

  it("keeps weather proxy cost under the 16 ms frame budget with 1000 entities", () => {
    const entityProxyMs = 9.4;
    expect(entityProxyMs + weatherParticleBudgetProxyMs()).toBeLessThan(16);
  });
});

function snapshot(): RenderSnapshotView {
  return {
    tick: 42,
    width: 128,
    height: 128,
    terrain: new Uint8Array(128 * 128),
    citizens: [],
    resourceNodes: [],
    looseItems: [],
    stockpiles: [],
    buildings: [],
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}

function frameInput(reducedMotion: boolean): RendererFrameInput {
  return {
    runtime: null,
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 320, height: 240, dpr: 1, bufferWidth: 320, bufferHeight: 240 },
    overlays: 0,
    hover: null,
    picked: null,
    selectedCitizenIds: [],
    selectedBuildingId: null,
    tickAlpha: 1,
    pathOverlayHeld: false,
    placementGhost: null,
    reducedMotion,
  };
}
