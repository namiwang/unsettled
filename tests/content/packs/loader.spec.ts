import "fake-indexeddb/auto";

import { zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";

import {
  installContentPackZip,
  loadContentPackZip,
} from "../../../src/content/packs/loader";
import {
  createContentRegistry,
  getRegistryEntry,
  registryToContentBundle,
} from "../../../src/content/registry";
import type { ContentBundle } from "../../../src/engine/content/schema";
import {
  type ContentPackRecord,
  createIndexedDbPersistenceAdapter,
} from "../../../src/engine/persistence";

const TEXT_ENCODER = new TextEncoder();

const BASE_BUNDLE: ContentBundle = {
  contentVersion: "0.24.3",
  resources: [],
  buildings: [],
  professions: [],
  traders: [],
};

const VALID_MANIFEST = {
  id: "pack.maritime",
  version: "1.0.0",
  name: "Maritime Pack",
  content: {
    resources: ["resources/fish.json"],
    buildings: ["buildings/fishing_pier.json"],
    professions: ["professions/fisher.json"],
    scenarios: ["scenarios/coast.json"],
  },
  atlases: ["atlases/maritime.json", "atlases/maritime.png"],
};

let dbCounter = 0;
const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];

afterEach(async () => {
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("content pack ZIP loader", () => {
  it("loads a valid ZIP pack and validates content plus atlas paths", () => {
    const result = loadContentPackZip(validPackZip());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.id).toBe("pack.maritime");
    expect(result.pack.content.resources.map((def) => def.id)).toEqual(["resource.fish"]);
    expect(result.pack.content.buildings.map((def) => def.id)).toEqual([
      "building.fishing_pier_v1",
    ]);
    expect(result.pack.content.professions.map((def) => def.id)).toEqual(["profession.fisher"]);
    expect(result.pack.content.scenarios.map((def) => def.id)).toEqual(["scenario.coast"]);
    expect(result.pack.atlases.map((asset) => [asset.path, asset.mediaType])).toEqual([
      ["atlases/maritime.json", "application/json"],
      ["atlases/maritime.png", "image/png"],
    ]);
  });

  it("supports ZIPs made from an enclosing pack directory", () => {
    const files = validPackFiles("sample-pack/");
    const result = loadContentPackZip(zipFiles(files));

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.pack.id).toBe("pack.maritime");
  });

  it("rejects corrupted ZIP bytes with a clear reason", () => {
    const result = loadContentPackZip(new Uint8Array([0x50, 0x4b, 0x00, 0x01]));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.path).toBe("zip");
      expect(result.errors[0]?.message).toMatch(/could not read pack ZIP/i);
    }
  });

  it("rejects unsafe paths, scripts, and undeclared binary assets", () => {
    const cases = [
      {
        name: "path traversal",
        zip: zipFiles({ "../pack.json": VALID_MANIFEST }),
        message: /path traversal/i,
      },
      {
        name: "script",
        zip: zipFiles({ ...validPackFiles(), "scripts/run.js": "alert(1)" }),
        message: /script files are not allowed/i,
      },
      {
        name: "binary",
        zip: zipFiles({ ...validPackFiles(), "payload.bin": new Uint8Array([1, 2, 3]) }),
        message: /only JSON data/i,
      },
      {
        name: "undeclared atlas image",
        zip: zipFiles({ ...validPackFiles(), "atlases/rogue.png": new Uint8Array([1, 2, 3]) }),
        message: /atlas image must be listed/i,
      },
    ];

    for (const testCase of cases) {
      const result = loadContentPackZip(testCase.zip);
      expect(result.ok, testCase.name).toBe(false);
      if (!result.ok) {
        expect(result.errors.map((error) => error.message).join("\n")).toMatch(testCase.message);
      }
    }
  });

  it("rejects manifest atlas paths that are missing from the ZIP", () => {
    const { "atlases/maritime.png": _missing, ...files } = validPackFiles();
    const result = loadContentPackZip(zipFiles(files));

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: "atlases/maritime.png",
            message: "referenced file is missing from pack ZIP",
          }),
        ]),
      );
    }
  });

  it("persists installed packs to IndexedDB and marks registry origin", async () => {
    const adapter = createAdapter();
    const registry = createContentRegistry(BASE_BUNDLE);

    const result = await installContentPackZip(validPackZip(), { adapter, registry });

    expect(result.ok).toBe(true);
    const persisted = await adapter.getPack("pack.maritime");
    expect(persisted).toMatchObject({
      id: "pack.maritime",
      version: "1.0.0",
      name: "Maritime Pack",
    } satisfies Partial<ContentPackRecord>);
    expect((await adapter.listPacks()).map((pack) => pack.id)).toEqual(["pack.maritime"]);

    const entry = getRegistryEntry(registry, "resources", "resource.fish");
    expect(entry?.origin).toEqual({
      kind: "pack",
      packId: "pack.maritime",
      version: "1.0.0",
      name: "Maritime Pack",
    });
    expect(registryToContentBundle(registry).buildings.map((def) => def.id)).toEqual([
      "building.fishing_pier_v1",
    ]);
  });
});

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-packs-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}

function validPackZip(): Uint8Array {
  return zipFiles(validPackFiles());
}

function validPackFiles(prefix = ""): Record<string, unknown> {
  return {
    [`${prefix}pack.json`]: VALID_MANIFEST,
    [`${prefix}resources/fish.json`]: {
      id: "resource.fish",
      schemaVersion: 1,
      contentVersion: "1.0.0",
      name: "Fish",
      flags: ["Edible", "Protein"],
      subFlags: ["Protein"],
      stackSize: 50,
      weight: 1,
    },
    [`${prefix}buildings/fishing_pier.json`]: {
      id: "building.fishing_pier_v1",
      schemaVersion: 1,
      contentVersion: "1.0.0",
      name: "Fishing Pier",
      footprint: {
        w: 2,
        h: 2,
        allowedTerrain: ["grass"],
      },
      build: {
        workRequired: 10,
        buildRequirement: [{ resource: "resource.log", count: 8 }],
      },
      work: {
        default: 1,
        min: 0,
        max: 2,
        allowCountChange: true,
      },
      produce: {
        recipe: "recipe.fish_from_pier",
        outputs: [{ resource: "resource.fish", count: 4 }],
        workTicks: 8,
        profession: "profession.fisher",
      },
      tags: ["food"],
    },
    [`${prefix}professions/fisher.json`]: {
      id: "profession.fisher",
      schemaVersion: 1,
      contentVersion: "1.0.0",
      name: "Fisher",
      jobs: ["workplaceWork"],
      yield: { base: 1 },
    },
    [`${prefix}scenarios/coast.json`]: {
      schemaVersion: 1,
      id: "scenario.coast",
      name: "Coast",
      contentVersion: "base@0.24.3",
      seed: "7",
      width: 64,
      height: 64,
      citizens: 5,
      citizenAges: [2, 2, 3, 4, 6],
      climate: "maritime",
      startTick: 0,
      startingStock: {},
    },
    [`${prefix}atlases/maritime.json`]: {
      image: "maritime.png",
      frames: {},
    },
    [`${prefix}atlases/maritime.png`]: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  };
}

function zipFiles(files: Record<string, unknown>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [path, value] of Object.entries(files)) {
    entries[path] =
      value instanceof Uint8Array
        ? value
        : TEXT_ENCODER.encode(typeof value === "string" ? value : JSON.stringify(value));
  }
  return zipSync(entries, { level: 6 });
}
