import { describe, expect, it } from "vitest";

import coastlineJson from "../../content/scenarios/coastline.json";
import plainsJson from "../../content/scenarios/plains.json";
import tutorialJson from "../../content/scenarios/tutorial.json";
import valleyJson from "../../content/scenarios/valley.json";
import { readStoredPreset,SCENARIO_PRESETS } from "../../src/ui/NewGame";

describe("scenario presets — JSON fixtures", () => {
  it("valley has expected fields", () => {
    expect(valleyJson.id).toBe("scenario.valley");
    expect(valleyJson.name).toBe("Valley");
    expect(typeof valleyJson.seed).toBe("string");
    expect(valleyJson.citizens).toBeGreaterThan(0);
    expect(valleyJson.width).toBeGreaterThan(0);
    expect(valleyJson.height).toBeGreaterThan(0);
  });

  it("plains has expected fields", () => {
    expect(plainsJson.id).toBe("scenario.plains");
    expect(plainsJson.name).toBe("Plains");
    expect(typeof plainsJson.seed).toBe("string");
    expect(plainsJson.citizens).toBeGreaterThan(0);
  });

  it("coastline has expected fields", () => {
    expect(coastlineJson.id).toBe("scenario.coastline");
    expect(coastlineJson.name).toBe("Coastline");
    expect(typeof coastlineJson.seed).toBe("string");
    expect(coastlineJson.citizens).toBeGreaterThan(0);
  });

  it("tutorial has expected fields", () => {
    expect(tutorialJson.id).toBe("scenario.tutorial");
    expect((tutorialJson as { isTutorial?: boolean }).isTutorial).toBe(true);
  });

  it("all three map presets have distinct seeds", () => {
    const seeds = [valleyJson.seed, plainsJson.seed, coastlineJson.seed];
    const uniqueSeeds = new Set(seeds);
    expect(uniqueSeeds.size).toBe(3);
  });

  it("all three map presets have distinct IDs", () => {
    const ids = [valleyJson.id, plainsJson.id, coastlineJson.id];
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(3);
  });

  it("tutorial has 3 chapters", () => {
    const chapters = (tutorialJson as { tutorial?: { chapters?: unknown[] } }).tutorial?.chapters;
    expect(chapters).toBeDefined();
    expect(chapters!.length).toBe(3);
  });
});

describe("scenario presets — NewGame UI list", () => {
  it("includes tutorial, valley, plains, coastline", () => {
    const ids = SCENARIO_PRESETS.map((p) => p.id);
    expect(ids).toContain("scenario.tutorial");
    expect(ids).toContain("scenario.valley");
    expect(ids).toContain("scenario.plains");
    expect(ids).toContain("scenario.coastline");
  });

  it("tutorial preset has isTutorial flag", () => {
    const tutorial = SCENARIO_PRESETS.find((p) => p.id === "scenario.tutorial");
    expect(tutorial?.isTutorial).toBe(true);
  });

  it("non-tutorial presets don't have isTutorial flag", () => {
    for (const preset of SCENARIO_PRESETS.filter((p) => p.id !== "scenario.tutorial")) {
      expect(preset.isTutorial).toBeFalsy();
    }
  });

  it("each preset has a description", () => {
    for (const preset of SCENARIO_PRESETS) {
      expect(preset.description.length, `empty description for ${preset.id}`).toBeGreaterThan(0);
    }
  });

  it("readStoredPreset returns a valid preset id", () => {
    const stored = readStoredPreset();
    const ids = SCENARIO_PRESETS.map((p) => p.id);
    expect(ids).toContain(stored);
  });
});
