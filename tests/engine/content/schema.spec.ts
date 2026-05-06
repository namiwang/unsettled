import { describe, expect, it } from "vitest";

import {
  BuildingDefSchema,
  ManifestSchema,
  ProfessionDefSchema,
  ResourceDefSchema,
} from "../../../src/engine/content/schema";
import { parseBundle } from "../../../src/engine/content/validate";

describe("content schemas", () => {
  it("accepts the empty base manifest", () => {
    const result = ManifestSchema.safeParse({
      contentVersion: "0.0.0",
      schemaVersions: { resource: 1, building: 1, profession: 1 },
      files: { resources: [], buildings: [], professions: [] },
    });
    expect(result.success).toBe(true);
  });

  it("rejects malformed ids", () => {
    const result = ResourceDefSchema.safeParse({
      id: "BadID",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Bad",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty id with a helpful path", () => {
    const result = ResourceDefSchema.safeParse({
      id: "",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "x",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const idIssue = result.error.issues.find((i) => i.path.join(".") === "id");
      expect(idIssue).toBeDefined();
    }
  });

  it("accepts a minimal building", () => {
    const result = BuildingDefSchema.safeParse({
      id: "building.cottage_v1",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Cottage",
      footprint: { w: 3, h: 3 },
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown top-level fields (strict)", () => {
    const result = ProfessionDefSchema.safeParse({
      id: "profession.laborer",
      schemaVersion: 1,
      contentVersion: "0.0.0",
      name: "Laborer",
      mystery: true,
    });
    expect(result.success).toBe(false);
  });
});

describe("parseBundle", () => {
  it("merges manifest + per-type files into a content bundle", () => {
    const result = parseBundle({
      manifest: {
        contentVersion: "0.0.0",
        schemaVersions: { resource: 1, building: 1, profession: 1 },
        files: { resources: [], buildings: [], professions: [] },
      },
      resources: [],
      buildings: [],
      professions: [],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.result.bundle.contentVersion).toBe("0.0.0");
      expect(result.result.bundle.resources).toEqual([]);
      expect(result.result.bundle.buildings).toEqual([]);
      expect(result.result.bundle.professions).toEqual([]);
    }
  });

  it("collects errors with file paths instead of throwing", () => {
    const result = parseBundle({
      manifest: { contentVersion: "0.0.0" },
      resources: [{ id: "" }],
      buildings: [],
      professions: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors.some((e) => e.path.startsWith("manifest.json"))).toBe(true);
      expect(result.errors.some((e) => e.path.startsWith("resources.json[0]"))).toBe(true);
    }
  });

  it("flags non-array per-type input", () => {
    const result = parseBundle({
      manifest: {
        contentVersion: "0.0.0",
        schemaVersions: { resource: 1, building: 1, profession: 1 },
        files: { resources: [], buildings: [], professions: [] },
      },
      resources: { not: "array" },
      buildings: [],
      professions: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.path === "resources.json")).toBe(true);
    }
  });
});
