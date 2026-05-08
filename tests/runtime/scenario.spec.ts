import { describe, expect, it } from "vitest";

import buildingsJson from "../../content/base/buildings.json";
import manifestJson from "../../content/base/manifest.json";
import resourcesJson from "../../content/base/resources.json";
import type { BuildingDef, ContentBundle, ResourceDef } from "../../src/engine/content/schema";
import { createSim } from "../../src/engine/ecs";
import {
  buildScenarioManifest,
  buildScenarioShareFragment,
  buildScenarioShareUrl,
  decodeScenarioSharePayload,
  DEFAULT_SCENARIO_EDITOR_SETTINGS,
  encodeScenarioSharePayload,
  exportScenarioManifestJson,
  generateScenarioPreview,
  importScenarioManifestJson,
  loadScenarioSnapshot,
  parseScenarioManifestJson,
  parseScenarioShareFragment,
  SCENARIO_SHARE_URL_LENGTH_LIMIT,
  type ScenarioEditorSettings,
  type ScenarioManifest,
  scenarioSettingsFromManifest,
  serializeScenarioManifest,
} from "../../src/runtime/scenario";
import { temperatureAtTick } from "../../src/runtime/world";

const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: [],
  traders: [],
};

describe("scenario editor data", () => {
  it("serializes editable settings to stable scenario JSON and parses them back", () => {
    const settings: ScenarioEditorSettings = {
      ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
      seed: "2468",
      climate: "continental",
      startingResources: { logs: 12, food: 34, herbs: 5 },
      citizenCount: 3,
      citizenAges: [1, 2, 12],
    };

    const manifest = buildScenarioManifest(settings, "base@test");
    const json = serializeScenarioManifest(manifest);
    const parsed = parseScenarioManifestJson(json);

    expect(json).toContain('"climate": "continental"');
    expect(json).toContain('"resource.log": 12');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(scenarioSettingsFromManifest(parsed.manifest)).toMatchObject({
      seed: "2468",
      climate: "continental",
      citizenCount: 3,
      citizenAges: [1, 2, 12],
      startingResources: { logs: 12, food: 34, herbs: 5 },
    });
  });

  it("round-trips exported scenario JSON back to identical serialized bytes", () => {
    const manifest = buildScenarioManifest(
      {
        ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
        seed: "8080",
        climate: "maritime",
        startingResources: { logs: 44, food: 55, herbs: 6 },
        citizenCount: 4,
        citizenAges: [1, 2, 5, 12],
      },
      "base@test",
    );

    const exported = exportScenarioManifestJson(manifest);
    const imported = importScenarioManifestJson(exported);

    expect(imported.ok).toBe(true);
    if (!imported.ok) throw new Error(imported.error);
    expect(exportScenarioManifestJson(imported.manifest)).toBe(exported);
  });

  it("encodes and decodes share URLs through deflate plus URL-safe base64", () => {
    const manifest = buildScenarioManifest(
      {
        ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
        seed: "424242",
        climate: "alpine",
        citizenCount: 2,
        citizenAges: [3, 9],
      },
      "base@test",
    );

    const payload = encodeScenarioSharePayload(manifest);
    const decodedPayload = decodeScenarioSharePayload(payload);
    const fragment = buildScenarioShareFragment(manifest);
    const decodedFragment = parseScenarioShareFragment(fragment);
    const share = buildScenarioShareUrl(manifest, "https://example.test/play?mode=editor#old");

    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(fragment.startsWith("#scenario=")).toBe(true);
    expect(share.url).toContain("#scenario=");
    expect(share.url).not.toContain("#old");
    expect(share.overLimit).toBe(false);
    expect(decodedPayload?.ok).toBe(true);
    expect(decodedFragment?.ok).toBe(true);
    if (!decodedPayload.ok || !decodedFragment?.ok) throw new Error("share decode failed");
    expect(serializeScenarioManifest(decodedPayload.manifest)).toBe(serializeScenarioManifest(manifest));
    expect(serializeScenarioManifest(decodedFragment.manifest)).toBe(serializeScenarioManifest(manifest));
  });

  it("flags share URLs above the configured length cap", () => {
    const manifest = buildScenarioManifest(DEFAULT_SCENARIO_EDITOR_SETTINGS, "base@test");
    const bloatedManifest: ScenarioManifest = {
      ...manifest,
      startingStock: Object.fromEntries(
        Array.from({ length: 220 }, (_, index) => [
          `resource.test_${String(index).padStart(3, "0")}_${String(index * 7919)}`,
          index + 1,
        ]),
      ),
    };

    const share = buildScenarioShareUrl(bloatedManifest, "https://example.test/editor", 200);

    expect(SCENARIO_SHARE_URL_LENGTH_LIMIT).toBe(4096);
    expect(share.length).toBeGreaterThan(200);
    expect(share.overLimit).toBe(true);
  });

  it("materializes resources, citizen ages, and climate into a playable snapshot", () => {
    const manifest = buildScenarioManifest(
      {
        ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
        seed: "13579",
        climate: "continental",
        startingResources: { logs: 20, food: 25, herbs: 7 },
        citizenCount: 3,
        citizenAges: [1, 4, 12],
      },
      `base@${BASE_CONTENT.contentVersion}`,
    );
    const loaded = loadScenarioSnapshot(manifest, BASE_CONTENT);

    expect(loaded.snapshot.runtime.scenario).toMatchObject({
      id: "scenario.editor.custom",
      seed: "13579",
      climate: "continental",
    });
    expect(stockpileCount(loaded.snapshot, "resource.log")).toBe(20);
    expect(stockpileCount(loaded.snapshot, "resource.berry")).toBe(25);
    expect(stockpileCount(loaded.snapshot, "resource.herbs")).toBe(7);
    expect(loaded.snapshot.runtime.citizenIdentities.map((identity) => identity.ageYears)).toEqual([
      1,
      4,
      12,
    ]);

    const sim = createSim({
      contentBundle: BASE_CONTENT,
      snapshot: loaded.snapshot,
      autonomousJobs: false,
      defaultStockpile: false,
    });
    try {
      expect(sim.getEnvironment().temperatureC).toBe(temperatureAtTick(0, "continental"));
      expect(sim.getCitizens().map((citizen) => citizen.ageYears)).toEqual([1, 4, 12]);
    } finally {
      sim.dispose();
    }
  });

  it("generates deterministic mini-map previews from the seed", () => {
    const first = generateScenarioPreview({ ...DEFAULT_SCENARIO_EDITOR_SETTINGS, seed: "99" });
    const second = generateScenarioPreview({ ...DEFAULT_SCENARIO_EDITOR_SETTINGS, seed: "99" });
    const changed = generateScenarioPreview({ ...DEFAULT_SCENARIO_EDITOR_SETTINGS, seed: "100" });

    expect(first.seedValid).toBe(true);
    expect(first.walkablePercent).toBeGreaterThan(0);
    expect(Array.from(second.cells)).toEqual(Array.from(first.cells));
    expect(Array.from(changed.cells)).not.toEqual(Array.from(first.cells));
  });
});

function stockpileCount(snapshot: ReturnType<typeof loadScenarioSnapshot>["snapshot"], resourceId: string): number {
  return snapshot.runtime.stockpiles.reduce(
    (sum, stockpile) =>
      sum +
      stockpile.slots.reduce(
        (slotSum, slot) => slotSum + (slot.resourceId === resourceId ? slot.count : 0),
        0,
      ),
    0,
  );
}
