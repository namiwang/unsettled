import { describe, expect, it } from "vitest";

import { ProfessionDefSchema } from "../../../src/engine/content/schema/profession";
import { decodeContent } from "../../../src/engine/content/validate";

describe("ProfessionDefSchema", () => {
  it("should parse a minimal laborer profession", () => {
    const input = {
      id: "profession.laborer",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Laborer",
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Right");
    if (result._tag === "Right") {
      expect(result.right.id).toBe("profession.laborer");
      expect(result.right.jobs).toEqual([]);
      expect(result.right.yield.base).toBe(1.0);
      expect(result.right.requiredAge).toBe("adult");
      expect(result.right.fallbackToLaborer).toBe(true);
    }
  });

  it("should parse a profession with jobs and tool requirement", () => {
    const input = {
      id: "profession.builder",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Builder",
      jobs: ["labor", "buildHaul"],
      tool: "tool",
      yield: {
        base: 1.2,
        withTool: 1.5,
      },
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Right");
    if (result._tag === "Right") {
      expect(result.right.jobs).toEqual(["labor", "buildHaul"]);
      expect(result.right.tool).toBe("tool");
      expect(result.right.yield.base).toBe(1.2);
      expect(result.right.yield.withTool).toBe(1.5);
    }
  });

  it("should reject invalid job kinds", () => {
    const input = {
      id: "profession.invalid",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Invalid",
      jobs: ["invalidJobKind"],
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left.length).toBeGreaterThan(0);
      expect(result.left[0]?.path).toContain("jobs");
    }
  });

  it("should reject negative yield values", () => {
    const input = {
      id: "profession.negative",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Negative",
      yield: {
        base: -1.0,
      },
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left.length).toBeGreaterThan(0);
      expect(result.left[0]?.path).toContain("yield");
    }
  });

  it("should parse child profession (student)", () => {
    const input = {
      id: "profession.student",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Student",
      requiredAge: "child",
      fallbackToLaborer: false,
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Right");
    if (result._tag === "Right") {
      expect(result.right.requiredAge).toBe("child");
      expect(result.right.fallbackToLaborer).toBe(false);
    }
  });

  it("should accept all valid job kinds", () => {
    const validJobKinds = [
      "chop",
      "haul",
      "gather",
      "eat",
      "buildHaul",
      "labor",
      "buildingHaul",
      "workplaceWork",
      "buildingGather",
      "eatFromBuilding",
      "treat",
    ];
    const input = {
      id: "profession.test",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Test",
      jobs: validJobKinds,
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Right");
    if (result._tag === "Right") {
      expect(result.right.jobs).toEqual(validJobKinds);
    }
  });

  it("should reject invalid age requirements", () => {
    const input = {
      id: "profession.invalid",
      schemaVersion: 1,
      contentVersion: "0.12.0",
      name: "Invalid",
      requiredAge: "teenager",
    };
    const result = decodeContent(ProfessionDefSchema, input, "test.json");
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left.length).toBeGreaterThan(0);
      expect(result.left[0]?.path).toContain("requiredAge");
    }
  });
});
