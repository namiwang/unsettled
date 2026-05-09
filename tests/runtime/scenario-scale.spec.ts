import { describe, expect, it } from "vitest";

import {
  parseScenarioManifestJson,
  SCENARIO_EXPERIMENTAL_MAX_SIZE,
  SCENARIO_SUPPORTED_MAX_SIZE,
} from "../../src/runtime/scenario";

describe("scenario scale gates", () => {
  it("accepts 384² scenario JSON without opening the editor clamp", () => {
    const result = parseScenarioManifestJson(
      JSON.stringify({
        id: "scenario.scale.384",
        name: "Large 384",
        contentVersion: "base@0.0.0",
        seed: "384",
        width: SCENARIO_SUPPORTED_MAX_SIZE,
        height: SCENARIO_SUPPORTED_MAX_SIZE,
        citizens: 1500,
        startTick: 0,
        startingStock: {},
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.width).toBe(384);
      expect(result.manifest.citizens).toBe(1500);
    }
  });

  it("gates 512² scenario JSON behind the explicit experimental flag", () => {
    const base = {
      id: "scenario.scale.512",
      name: "Huge 512",
      contentVersion: "base@0.0.0",
      seed: "512",
      width: SCENARIO_EXPERIMENTAL_MAX_SIZE,
      height: SCENARIO_EXPERIMENTAL_MAX_SIZE,
      citizens: 2500,
      startTick: 0,
      startingStock: {},
      world: { maxSize: SCENARIO_EXPERIMENTAL_MAX_SIZE },
    };

    expect(parseScenarioManifestJson(JSON.stringify(base))).toMatchObject({ ok: false });
    expect(
      parseScenarioManifestJson(
        JSON.stringify({ ...base, world: { ...base.world, experimental512: true } }),
      ),
    ).toMatchObject({ ok: true });
  });
});
