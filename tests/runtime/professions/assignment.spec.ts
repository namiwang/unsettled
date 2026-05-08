import { Scene } from "@esengine/ecs-framework";
import { describe, expect, it } from "vitest";

import type { ContentBundle } from "../../../src/engine/content/schema";
import { Identity } from "../../../src/runtime/citizens";
import { ProfessionAssignment } from "../../../src/runtime/professions/assignment";

describe("ProfessionAssignment", () => {
  const mockBundle: ContentBundle = {
    contentVersion: "0.12.0",
    resources: [],
    buildings: [],
    professions: [
      {
        id: "profession.laborer",
        schemaVersion: 1,
        contentVersion: "0.12.0",
        name: "Laborer",
        jobs: ["haul", "labor"],
        yield: { base: 1.0 },
        requiredAge: "adult",
        fallbackToLaborer: true,
      },
      {
        id: "profession.builder",
        schemaVersion: 1,
        contentVersion: "0.12.0",
        name: "Builder",
        jobs: ["labor", "buildHaul"],
        tool: "tool",
        yield: { base: 1.2, withTool: 1.5 },
        requiredAge: "adult",
        fallbackToLaborer: true,
      },
      {
        id: "profession.woodcutter",
        schemaVersion: 1,
        contentVersion: "0.12.0",
        name: "Woodcutter",
        jobs: ["chop", "workplaceWork"],
        tool: "tool",
        yield: { base: 1.0, withTool: 1.3 },
        requiredAge: "adult",
        fallbackToLaborer: true,
      },
    ],
  };

  it("should initialize with zero quotas", () => {
    const professions = new ProfessionAssignment(mockBundle);
    const quotas = professions.getAllQuotas();
    expect(quotas).toHaveLength(3);
    for (const quota of quotas) {
      expect(quota.target).toBe(0);
      expect(quota.current).toBe(0);
    }
  });

  it("should set quota", () => {
    const professions = new ProfessionAssignment(mockBundle);
    professions.setQuota("profession.builder", 3);
    const quota = professions.getQuota("profession.builder");
    expect(quota?.target).toBe(3);
  });

  it("should assign professions deterministically by stable id", () => {
    const scene = new Scene();
    const professions = new ProfessionAssignment(mockBundle);

    // Create 5 adults with stable ids
    const citizens = [];
    for (let i = 0; i < 5; i++) {
      const entity = scene.createEntity(`citizen-${i}`);
      const identity = entity.addComponent(new Identity(i, `Citizen ${i}`, 3, "adult"));
      citizens.push({ entity, identity });
    }

    // Set quota: 2 builders, 1 woodcutter
    professions.setQuota("profession.builder", 2);
    professions.setQuota("profession.woodcutter", 1);
    const adults = citizens.map((c) => c.entity);
    professions.assignProfessions(adults);

    // Citizens 0 and 1 should be builders (lowest ids)
    expect(citizens[0]!.identity.professionId).toBe("profession.builder");
    expect(citizens[1]!.identity.professionId).toBe("profession.builder");
    // Citizen 2 should be woodcutter (next in quota list)
    expect(citizens[2]!.identity.professionId).toBe("profession.woodcutter");
    // Citizens 3 and 4 should be laborers (fallback)
    expect(citizens[3]!.identity.professionId).toBe("profession.laborer");
    expect(citizens[4]!.identity.professionId).toBe("profession.laborer");
  });

  it("should demote when quota is lowered", () => {
    const scene = new Scene();
    const professions = new ProfessionAssignment(mockBundle);

    // Create 3 adults
    const citizens = [];
    for (let i = 0; i < 3; i++) {
      const entity = scene.createEntity(`citizen-${i}`);
      const identity = entity.addComponent(new Identity(i, `Citizen ${i}`, 3, "adult"));
      citizens.push({ entity, identity });
    }

    // Assign 3 builders
    professions.setQuota("profession.builder", 3);
    const adults = citizens.map((c) => c.entity);
    professions.assignProfessions(adults);
    expect(citizens[0]!.identity.professionId).toBe("profession.builder");
    expect(citizens[1]!.identity.professionId).toBe("profession.builder");
    expect(citizens[2]!.identity.professionId).toBe("profession.builder");

    // Lower quota to 1
    professions.setQuota("profession.builder", 1);
    professions.assignProfessions(adults);
    // Citizen 0 should remain builder (lowest id)
    expect(citizens[0]!.identity.professionId).toBe("profession.builder");
    // Citizens 1 and 2 should be demoted to laborer
    expect(citizens[1]!.identity.professionId).toBe("profession.laborer");
    expect(citizens[2]!.identity.professionId).toBe("profession.laborer");
  });

  it("should not assign children to adult professions", () => {
    const scene = new Scene();
    const professions = new ProfessionAssignment(mockBundle);

    const childEntity = scene.createEntity("child");
    const childIdentity = childEntity.addComponent(new Identity(0, "Child", 0.5, "child"));

    professions.setQuota("profession.builder", 1);
    // Pass empty array since child should be filtered out
    professions.assignProfessions([]);

    // Child should not be assigned
    expect(childIdentity.professionId).toBeNull();
  });

  it("should handle snapshot and restore", () => {
    const professions = new ProfessionAssignment(mockBundle);
    professions.setQuota("profession.builder", 2);
    professions.setQuota("profession.woodcutter", 1);

    const snapshot = professions.snapshot();
    expect(snapshot.quotas).toHaveLength(3);

    const newProfessions = new ProfessionAssignment(mockBundle);
    newProfessions.restore(snapshot);

    expect(newProfessions.getQuota("profession.builder")?.target).toBe(2);
    expect(newProfessions.getQuota("profession.woodcutter")?.target).toBe(1);
  });
});
