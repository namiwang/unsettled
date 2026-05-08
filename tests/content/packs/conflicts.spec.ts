import { describe, expect, it } from "vitest";

import {
  analyzeContentPackConflicts,
  type ContentOrigin,
  createContentRegistry,
  createContentRegistryWithPacks,
  getRegistryEntry,
  type LoadedContentPack,
  mergeContentPackIntoRegistry,
  type PackConflictResolution,
  validateContentPackMerge,
} from "../../../src/content";
import type { PackManifest } from "../../../src/content/schema/pack";
import type { ContentBundle, ResourceDef } from "../../../src/engine/content/schema";

const BASE_BUNDLE: ContentBundle = {
  contentVersion: "0.24.4",
  resources: [resourceDef({ id: "resource.log", name: "Log", weight: 5 })],
  buildings: [],
  professions: [],
  traders: [],
};

describe("content pack conflict analysis", () => {
  it("detects overlapping content ids before merge", () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const pack = packWith("pack.heavy_logs", {
      resources: [resourceDef({ id: "resource.log", name: "Heavy Log", weight: 8 })],
    });

    const analysis = analyzeContentPackConflicts(registry, pack);

    expect(analysis.errors).toEqual([]);
    expect(analysis.conflicts).toHaveLength(1);
    expect(analysis.conflicts[0]).toMatchObject({
      kind: "resources",
      id: "resource.log",
      existing: { originId: "base", originLabel: "base@0.24.4" },
      incoming: { originId: "pack.heavy_logs" },
    });
    expect(validateContentPackMerge(registry, pack)[0]?.message).toMatch(/choose which content wins/i);
  });

  it("allows an explicit extends override without an unresolved conflict", () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const pack = packWith("pack.better_logs", {
      resources: [
        resourceDef({
          id: "resource.log",
          extends: "base.resource.log",
          name: "Better Log",
          weight: 4,
        }),
      ],
    });

    const analysis = analyzeContentPackConflicts(registry, pack);
    expect(analysis).toEqual({ errors: [], conflicts: [] });

    expect(mergeContentPackIntoRegistry(registry, pack)).toEqual([]);
    const entry = getRegistryEntry(registry, "resources", "resource.log");
    expect(entry?.origin).toMatchObject({ kind: "pack", packId: "pack.better_logs" });
    expect(entry?.def.weight).toBe(4);
  });

  it("allows explicit extends overrides when parent pack ids contain content-kind tokens", () => {
    for (const token of ["resource", "building", "profession", "scenario"] as const) {
      const registry = createContentRegistry({ ...BASE_BUNDLE, resources: [] });
      const parentPackId = `pack.${token}.foo`;
      const childPackId = `pack.child_${token}`;
      const parent = packWith(parentPackId, {
        resources: [resourceDef({ id: "resource.log", name: "Parent Log", weight: 5 })],
      });
      const child = packWith(childPackId, {
        resources: [
          resourceDef({
            id: "resource.log",
            extends: `${parentPackId}.resource.log`,
            name: "Child Log",
            weight: 3,
          }),
        ],
      });

      expect(mergeContentPackIntoRegistry(registry, parent)).toEqual([]);
      expect(analyzeContentPackConflicts(registry, child)).toEqual({
        errors: [],
        conflicts: [],
      });
      expect(mergeContentPackIntoRegistry(registry, child)).toEqual([]);
      expect(getRegistryEntry(registry, "resources", "resource.log")).toMatchObject({
        origin: { kind: "pack", packId: childPackId },
        def: { weight: 3 },
      });
    }
  });

  it("rejects missing extends targets", () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const pack = packWith("pack.charcoal", {
      resources: [
        resourceDef({
          id: "resource.charcoal",
          extends: "pack.missing.resource.coal",
          name: "Charcoal",
        }),
      ],
    });

    const analysis = analyzeContentPackConflicts(registry, pack);

    expect(analysis.conflicts).toEqual([]);
    expect(analysis.errors.map((error) => error.message).join("\n")).toMatch(
      /extends target pack\.missing\.resource\.coal was not found/,
    );
  });

  it("detects extends cycles across an existing pack and an incoming pack", () => {
    const registry = createContentRegistry({
      ...BASE_BUNDLE,
      resources: [],
    });
    registry.resources.set("resource.a", {
      id: "resource.a",
      def: resourceDef({
        id: "resource.a",
        extends: "pack.cycle_b.resource.b",
        name: "Cycle A",
      }),
      origin: packOrigin("pack.cycle_a", "Cycle A"),
    });
    const pack = packWith("pack.cycle_b", {
      resources: [
        resourceDef({
          id: "resource.b",
          extends: "pack.cycle_a.resource.a",
          name: "Cycle B",
        }),
      ],
    });

    const analysis = analyzeContentPackConflicts(registry, pack);

    expect(analysis.conflicts).toEqual([]);
    expect(analysis.errors.map((error) => error.message).join("\n")).toMatch(/extends cycle detected/);
  });

  it("rejects duplicate ids within one pack", () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const pack = packWith("pack.duplicates", {
      resources: [
        resourceDef({ id: "resource.oak", name: "Oak" }),
        resourceDef({ id: "resource.oak", name: "Oak Again" }),
      ],
    });

    const analysis = analyzeContentPackConflicts(registry, pack);

    expect(analysis.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "pack.duplicates:resources.resource.oak",
          message: "duplicate resource id resource.oak within pack",
        }),
      ]),
    );
  });

  it("applies user resolutions to keep existing content or incoming content", () => {
    const keepExisting = createContentRegistry(BASE_BUNDLE);
    const keepIncoming = createContentRegistry(BASE_BUNDLE);
    const pack = packWith("pack.choice", {
      resources: [resourceDef({ id: "resource.log", name: "Choice Log", weight: 7 })],
    });

    expect(
      mergeContentPackIntoRegistry(keepExisting, pack, {
        conflictResolutions: [resolution("resources", "resource.log", "existing")],
      }),
    ).toEqual([]);
    expect(getRegistryEntry(keepExisting, "resources", "resource.log")?.origin).toMatchObject({
      kind: "base",
    });

    expect(
      mergeContentPackIntoRegistry(keepIncoming, pack, {
        conflictResolutions: [resolution("resources", "resource.log", "incoming")],
      }),
    ).toEqual([]);
    expect(getRegistryEntry(keepIncoming, "resources", "resource.log")?.origin).toMatchObject({
      kind: "pack",
      packId: "pack.choice",
    });
  });

  it("replays persisted conflict choices when rebuilding a registry with packs", () => {
    const pack = packWith(
      "pack.persisted_choice",
      {
        resources: [resourceDef({ id: "resource.log", name: "Persisted Choice Log", weight: 6 })],
      },
      [resolution("resources", "resource.log", "incoming")],
    );

    const result = createContentRegistryWithPacks(BASE_BUNDLE, [pack]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(getRegistryEntry(result.registry, "resources", "resource.log")?.origin).toMatchObject({
      kind: "pack",
      packId: "pack.persisted_choice",
    });
  });

  it("keeps an explicit same-id override parent resolvable while replaying a later existing choice", () => {
    const baseBundle = bundleWithFoo();
    const winner = packWith("pack.a_winner", {
      resources: [
        resourceDef({
          id: "resource.foo",
          extends: "base.resource.foo",
          name: "Winner Foo",
          weight: 9,
        }),
      ],
    });
    const loser = packWith(
      "pack.z_loser",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Loser Foo", weight: 2 })],
      },
      [
        resolution("resources", "resource.foo", "existing", {
          existingOriginId: "pack.a_winner",
          incomingOriginId: "pack.z_loser",
        }),
      ],
    );

    const rebuilt = createContentRegistryWithPacks(baseBundle, [winner, loser]);

    expect(rebuilt.ok, rebuilt.ok ? "" : rebuilt.errors.map((error) => error.message).join("\n")).toBe(
      true,
    );
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_winner" },
      def: { extends: "base.resource.foo", weight: 9 },
    });
  });

  it("installs and rebuilds an unrelated later pack after an explicit same-id override", () => {
    const baseBundle = bundleWithFoo();
    const winner = packWith("pack.a_winner", {
      resources: [
        resourceDef({
          id: "resource.foo",
          extends: "base.resource.foo",
          name: "Winner Foo",
          weight: 9,
        }),
      ],
    });
    const unrelated = packWith("pack.z_unrelated", {
      resources: [resourceDef({ id: "resource.bar", name: "Bar", weight: 4 })],
    });

    const liveRegistry = createContentRegistry(baseBundle);
    expect(mergeContentPackIntoRegistry(liveRegistry, winner)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, unrelated)).toEqual([]);
    expect(getRegistryEntry(liveRegistry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_winner" },
      def: { extends: "base.resource.foo", weight: 9 },
    });
    expect(getRegistryEntry(liveRegistry, "resources", "resource.bar")).toMatchObject({
      origin: { kind: "pack", packId: "pack.z_unrelated" },
      def: { weight: 4 },
    });

    const rebuilt = createContentRegistryWithPacks(baseBundle, [winner, unrelated]);

    expect(rebuilt.ok, rebuilt.ok ? "" : rebuilt.errors.map((error) => error.message).join("\n")).toBe(
      true,
    );
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_winner" },
      def: { extends: "base.resource.foo", weight: 9 },
    });
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.bar")).toMatchObject({
      origin: { kind: "pack", packId: "pack.z_unrelated" },
      def: { weight: 4 },
    });
  });

  it("replays persisted incoming pack-vs-pack choices when the winner sorts before the loser", () => {
    const liveRegistry = createContentRegistry(BASE_BUNDLE);
    const existing = packWith("pack.z_existing", {
      resources: [resourceDef({ id: "resource.foo", name: "Existing Foo", weight: 2 })],
    });
    const incoming = packWith(
      "pack.a_incoming",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Incoming Foo", weight: 9 })],
      },
      [resolution("resources", "resource.foo", "incoming")],
    );

    expect(mergeContentPackIntoRegistry(liveRegistry, existing)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, incoming)).toEqual([]);
    expect(getRegistryEntry(liveRegistry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_incoming" },
      def: { weight: 9 },
    });

    const rebuilt = createContentRegistryWithPacks(BASE_BUNDLE, [existing, incoming]);

    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_incoming" },
      def: { weight: 9 },
    });
  });

  it("replays persisted existing pack-vs-pack choices when the winner sorts after the loser", () => {
    const liveRegistry = createContentRegistry(BASE_BUNDLE);
    const existing = packWith("pack.z_existing", {
      resources: [resourceDef({ id: "resource.foo", name: "Existing Foo", weight: 2 })],
    });
    const incoming = packWith(
      "pack.a_incoming",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Incoming Foo", weight: 9 })],
      },
      [resolution("resources", "resource.foo", "existing")],
    );

    expect(mergeContentPackIntoRegistry(liveRegistry, existing)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, incoming)).toEqual([]);
    expect(getRegistryEntry(liveRegistry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.z_existing" },
      def: { weight: 2 },
    });

    const rebuilt = createContentRegistryWithPacks(BASE_BUNDLE, [existing, incoming]);

    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.z_existing" },
      def: { weight: 2 },
    });
  });

  it("replays persisted base-plus-two-pack choices as one collision group", () => {
    const baseBundle: ContentBundle = {
      ...BASE_BUNDLE,
      resources: [
        ...BASE_BUNDLE.resources,
        resourceDef({ id: "resource.foo", name: "Base Foo", weight: 1 }),
      ],
    };
    const liveRegistry = createContentRegistry(baseBundle);
    const existing = packWith(
      "pack.z_existing",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Existing Foo", weight: 2 })],
      },
      [
        resolution("resources", "resource.foo", "incoming", {
          existingOriginId: "base",
          incomingOriginId: "pack.z_existing",
        }),
      ],
    );
    const incoming = packWith(
      "pack.a_incoming",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Incoming Foo", weight: 9 })],
      },
      [
        resolution("resources", "resource.foo", "incoming", {
          existingOriginId: "pack.z_existing",
          incomingOriginId: "pack.a_incoming",
        }),
      ],
    );

    expect(mergeContentPackIntoRegistry(liveRegistry, existing)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, incoming)).toEqual([]);
    expect(getRegistryEntry(liveRegistry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_incoming" },
      def: { weight: 9 },
    });

    const rebuilt = createContentRegistryWithPacks(baseBundle, [existing, incoming]);

    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_incoming" },
      def: { weight: 9 },
    });
  });

  it("replays persisted three-pack choices as one collision group", () => {
    const liveRegistry = createContentRegistry(BASE_BUNDLE);
    const first = packWith("pack.z_first", {
      resources: [resourceDef({ id: "resource.foo", name: "First Foo", weight: 2 })],
    });
    const second = packWith(
      "pack.m_second",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Second Foo", weight: 5 })],
      },
      [
        resolution("resources", "resource.foo", "incoming", {
          existingOriginId: "pack.z_first",
          incomingOriginId: "pack.m_second",
        }),
      ],
    );
    const winner = packWith(
      "pack.a_winner",
      {
        resources: [resourceDef({ id: "resource.foo", name: "Winner Foo", weight: 9 })],
      },
      [
        resolution("resources", "resource.foo", "incoming", {
          existingOriginId: "pack.m_second",
          incomingOriginId: "pack.a_winner",
        }),
      ],
    );

    expect(mergeContentPackIntoRegistry(liveRegistry, first)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, second)).toEqual([]);
    expect(mergeContentPackIntoRegistry(liveRegistry, winner)).toEqual([]);
    expect(getRegistryEntry(liveRegistry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_winner" },
      def: { weight: 9 },
    });

    const rebuilt = createContentRegistryWithPacks(BASE_BUNDLE, [first, second, winner]);

    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(getRegistryEntry(rebuilt.registry, "resources", "resource.foo")).toMatchObject({
      origin: { kind: "pack", packId: "pack.a_winner" },
      def: { weight: 9 },
    });
  });

  it("flags duplicate installed pack ids", () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const existing = packWith("pack.same_id", {
      resources: [resourceDef({ id: "resource.oak", name: "Oak" })],
    });
    const incoming = packWith("pack.same_id", {
      resources: [resourceDef({ id: "resource.pine", name: "Pine" })],
    });

    const analysis = analyzeContentPackConflicts(registry, incoming, { existingPacks: [existing] });

    expect(analysis.errors[0]?.message).toMatch(/pack id pack\.same_id is already installed/);
  });
});

function resourceDef(overrides: Partial<ResourceDef> & { readonly id: string }): ResourceDef {
  const { id, ...rest } = overrides;
  return {
    id,
    schemaVersion: 1,
    contentVersion: "1.0.0",
    name: overrides.name ?? id,
    flags: ["Wood"],
    subFlags: [],
    stackSize: 50,
    weight: 1,
    ...rest,
  };
}

function bundleWithFoo(): ContentBundle {
  return {
    ...BASE_BUNDLE,
    resources: [
      ...BASE_BUNDLE.resources,
      resourceDef({ id: "resource.foo", name: "Base Foo", weight: 1 }),
    ],
  };
}

function packWith(
  id: string,
  content: Partial<LoadedContentPack["content"]>,
  conflictResolutions: readonly PackConflictResolution[] = [],
): LoadedContentPack {
  const manifest: PackManifest = {
    id,
    version: "1.0.0",
    name: packName(id),
    content: {},
  };
  const pack: LoadedContentPack = {
    id,
    version: "1.0.0",
    name: packName(id),
    manifest,
    content: {
      resources: content.resources ?? [],
      buildings: content.buildings ?? [],
      professions: content.professions ?? [],
      scenarios: content.scenarios ?? [],
    },
    atlases: [],
    byteLength: 1,
    unpackedByteLength: 1,
    fileCount: 1,
  };
  return conflictResolutions.length > 0 ? { ...pack, conflictResolutions } : pack;
}

function resolution(
  kind: PackConflictResolution["kind"],
  id: string,
  winner: PackConflictResolution["winner"],
  origins: Pick<PackConflictResolution, "existingOriginId" | "incomingOriginId"> = {},
): PackConflictResolution {
  return { kind, id, winner, ...origins };
}

function packOrigin(packId: string, name: string): ContentOrigin {
  return {
    kind: "pack",
    packId,
    version: "1.0.0",
    name,
  };
}

function packName(id: string): string {
  return id
    .replace(/^pack\./, "")
    .split(".")
    .map((part) => part.replace(/_/g, " "))
    .join(" ");
}
