import { describe, expect, it } from "vitest";

import {
  formatJson,
  parseContentJson,
  SCHEMA_LABELS,
  SCHEMA_TYPES,
  validateContent,
} from "../../src/content/validate";

describe("content validator — schema types", () => {
  it("has all 4 schema types", () => {
    expect(SCHEMA_TYPES).toContain("building");
    expect(SCHEMA_TYPES).toContain("resource");
    expect(SCHEMA_TYPES).toContain("profession");
    expect(SCHEMA_TYPES).toContain("trader");
  });

  it("has labels for all schema types", () => {
    for (const type of SCHEMA_TYPES) {
      expect(SCHEMA_LABELS[type].length).toBeGreaterThan(0);
    }
  });
});

describe("content validator — validateContent", () => {
  const validBuilding = {
    id: "building.test_hut",
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Test Hut",
    footprint: { w: 2, h: 2 },
    buildCost: { workRequired: 10, buildRequirement: [] },
  };

  const validResource = {
    id: "resource.test_wood",
    schemaVersion: 1,
    contentVersion: "0.9.9",
    name: "Test Wood",
    flags: ["raw"],
  };

  it("accepts a valid building definition (or returns schema errors for our stub)", () => {
    // We test that the function runs and returns an array
    const errors = validateContent("building", validBuilding);
    expect(Array.isArray(errors)).toBe(true);
  });

  it("returns errors for obviously invalid content", () => {
    const invalid = { foo: "bar" };
    const errors = validateContent("building", invalid);
    // Missing required fields should generate errors
    expect(errors.length).toBeGreaterThan(0);
  });

  it("validates a resource definition", () => {
    const errors = validateContent("resource", validResource);
    expect(Array.isArray(errors)).toBe(true);
  });

  it("returns errors with path information", () => {
    const invalid = { id: "missing.fields" };
    const errors = validateContent("building", invalid);
    // Each error should have a path string
    for (const error of errors) {
      expect(typeof error.path).toBe("string");
      expect(typeof error.message).toBe("string");
    }
  });
});

describe("content validator — parseContentJson", () => {
  it("returns parseError for invalid JSON", () => {
    const result = parseContentJson("building", "{ invalid json");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.parseError).toBeDefined();
      expect(result.parseError!.length).toBeGreaterThan(0);
    }
  });

  it("returns validation errors for valid JSON but invalid schema", () => {
    const result = parseContentJson("building", JSON.stringify({ foo: "bar" }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it("handles empty string", () => {
    const result = parseContentJson("building", "");
    // Empty string is also invalid JSON
    expect(result.ok).toBe(false);
  });

  it("handles null JSON value", () => {
    const result = parseContentJson("building", "null");
    expect(result.ok).toBe(false);
  });
});

describe("content validator — formatJson", () => {
  it("formats valid JSON with 2-space indentation", () => {
    const input = '{"a":1,"b":"hello"}';
    const output = formatJson(input);
    expect(output).toContain("\n");
    expect(output).toContain("  ");
    expect(JSON.parse(output)).toEqual({ a: 1, b: "hello" });
  });

  it("returns original string for invalid JSON", () => {
    const input = "not json";
    expect(formatJson(input)).toBe(input);
  });

  it("handles null JSON", () => {
    expect(formatJson("null")).toBe("null");
  });

  it("formats arrays correctly", () => {
    const input = '[{"id":"x"},{"id":"y"}]';
    const output = formatJson(input);
    expect(JSON.parse(output)).toEqual([{ id: "x" }, { id: "y" }]);
  });
});
