import type { Schema } from "effect";
import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import {
  BuildingDefSchema,
  ManifestSchema,
  ProfessionDefSchema,
  ResourceDefSchema,
} from "../../../src/engine/content/schema";
import {
  decodeContent,
  parseBundleEffect,
  type ParseBundleInput,
} from "../../../src/engine/content/validate";

function decodeForTest<A, I>(schema: Schema.Schema<A, I, never>, value: unknown) {
  const result = decodeContent(schema, value, "test.json");
  if (Either.isRight(result)) return { success: true as const, data: result.right };
  return {
    success: false as const,
    issues: result.left,
  };
}

function parseBundleForTest(input: ParseBundleInput) {
  return Effect.runSync(Effect.either(parseBundleEffect(input)));
}

describe("content schemas", () => {
  it("accepts the empty base manifest", () => {
    const result = decodeForTest(ManifestSchema, {
      contentVersion: "0.0.0",
      schemaVersions: { resource: 1, building: 1, profession: 1 },
      files: { resources: [], buildings: [], professions: [] },
    });
    expect(result.success).toBe(true);
  });

  it("rejects malformed ids", () => {
    const result = decodeForTest(ResourceDefSchema, {
      id: "BadID",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Bad",
      flags: ["Wood"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty id with a helpful path", () => {
    const result = decodeForTest(ResourceDefSchema, {
      id: "",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "x",
      flags: ["Wood"],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const idIssue = result.issues.find((issue) => issue.path === "test.json:id");
      expect(idIssue).toBeDefined();
    }
  });

  it("rejects missing or invalid resource flags with helpful paths", () => {
    const missing = decodeForTest(ResourceDefSchema, {
      id: "resource.logs",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Logs",
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.issues.some((issue) => issue.path === "test.json:flags")).toBe(true);
    }

    const invalid = decodeForTest(ResourceDefSchema, {
      id: "resource.logs",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Logs",
      flags: ["Bogus"],
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.issues.some((issue) => issue.path.includes("flags"))).toBe(true);
    }
  });

  it("accepts a minimal building", () => {
    const result = decodeForTest(BuildingDefSchema, {
      id: "building.cottage_v1",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Cottage",
      footprint: { w: 3, h: 3 },
    });
    expect(result.success).toBe(true);
  });

  it("accepts a construction-ready timber cottage", () => {
    const result = decodeForTest(BuildingDefSchema, {
      id: "building.timber_cottage",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Timber Cottage",
      footprint: {
        w: 2,
        h: 2,
        tiles: [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ],
        allowedTerrain: ["grass", "forest"],
      },
      build: { workRequired: 200, buildRequirement: [{ resource: "resource.log", count: 8 }] },
      capacity: 4,
      depth: 2,
      decorationOffsets: [],
      tags: ["housing"],
    });
    expect(result.success).toBe(true);
  });

  it("accepts production recipes and market service radius", () => {
    const recipeResult = decodeForTest(BuildingDefSchema, {
      id: "building.sawmill",
      schemaVersion: 1,
      contentVersion: "0.13.3",
      name: "Sawmill",
      footprint: { w: 3, h: 3, allowedTerrain: ["grass", "forest"] },
      build: { workRequired: 0, buildRequirement: [] },
      storage: { flags: ["Wood", "Construction"], volumeLimit: 20 },
      produce: {
        recipe: "recipe.planks_from_logs",
        inputs: [{ resource: "resource.log", count: 2 }],
        outputs: [{ resource: "resource.plank", count: 4 }],
        workTicks: 60,
        profession: "profession.woodcutter",
      },
    });
    const marketResult = decodeForTest(BuildingDefSchema, {
      id: "building.market",
      schemaVersion: 1,
      contentVersion: "0.13.3",
      name: "Market",
      footprint: { w: 4, h: 4, allowedTerrain: ["grass", "forest"] },
      storage: { flags: ["Edible", "Fuel", "Tool"], volumeLimit: 16 },
      serviceRadius: 16,
    });

    expect(recipeResult.success).toBe(true);
    expect(marketResult.success).toBe(true);
  });

  it("rejects invalid construction material counts", () => {
    const result = decodeForTest(BuildingDefSchema, {
      id: "building.bad_cottage",
      schemaVersion: 1,
      contentVersion: "0.6.8",
      name: "Bad Cottage",
      footprint: { w: 2, h: 2 },
      build: { workRequired: 10, buildRequirement: [{ resource: "resource.log", count: 0 }] },
    });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.issues.some((issue) => issue.path.includes("count"))).toBe(true);
  });

  it("rejects unknown top-level fields (strict)", () => {
    const result = decodeForTest(ProfessionDefSchema, {
      id: "profession.laborer",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Laborer",
      mystery: true,
    });
    expect(result.success).toBe(false);
  });

  it("applies content defaults during decoding", () => {
    const resource = decodeForTest(ResourceDefSchema, {
      id: "resource.logs",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Logs",
      flags: ["Wood"],
    });
    expect(resource.success).toBe(true);
    if (resource.success) {
      expect(resource.data.flags).toEqual(["Wood"]);
      expect(resource.data.subFlags).toEqual([]);
      expect(resource.data.stackSize).toBe(50);
      expect(resource.data.weight).toBe(1);
    }

    const profession = decodeForTest(ProfessionDefSchema, {
      id: "profession.laborer",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Laborer",
    });
    expect(profession.success).toBe(true);
    if (profession.success) expect(profession.data.fallbackToLaborer).toBe(true);
  });

  it("accepts healer treatment as a closed profession job kind", () => {
    const result = decodeForTest(ProfessionDefSchema, {
      id: "profession.healer",
      schemaVersion: 1,
      contentVersion: "0.15.3",
      name: "Healer",
      jobs: ["treat"],
      requiredAge: "adult",
    });

    expect(result.success).toBe(true);
  });
});

describe("parseBundleEffect", () => {
  it("merges manifest + per-type files into a content bundle", () => {
    const result = parseBundleForTest({
      manifest: {
        contentVersion: "0.0.0",
        schemaVersions: { resource: 1, building: 1, profession: 1 },
        files: { resources: [], buildings: [], professions: [] },
      },
      resources: [],
      buildings: [],
      professions: [],
    });
    expect(Either.isRight(result)).toBe(true);
    if (Either.isRight(result)) {
      expect(result.right.bundle.contentVersion).toBe("0.0.0");
      expect(result.right.bundle.resources).toEqual([]);
      expect(result.right.bundle.buildings).toEqual([]);
      expect(result.right.bundle.professions).toEqual([]);
    }
  });

  it("collects errors with file paths instead of throwing", () => {
    const result = parseBundleForTest({
      manifest: { contentVersion: "0.0.0" },
      resources: [{ id: "" }],
      buildings: [],
      professions: [],
    });
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.length).toBeGreaterThan(0);
      expect(result.left.some((e) => e.path.startsWith("manifest.json"))).toBe(true);
      expect(result.left.some((e) => e.path.startsWith("resources.json[0]"))).toBe(true);
    }
  });

  it("flags non-array per-type input", () => {
    const result = parseBundleForTest({
      manifest: {
        contentVersion: "0.0.0",
        schemaVersions: { resource: 1, building: 1, profession: 1 },
        files: { resources: [], buildings: [], professions: [] },
      },
      resources: { not: "array" },
      buildings: [],
      professions: [],
    });
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.some((e) => e.path === "resources.json")).toBe(true);
    }
  });
});
