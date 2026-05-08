import { resolve } from "node:path";

import { Either } from "effect";
import { describe, expect, it } from "vitest";

import {
  PackManifestSchema,
  parsePackManifest,
  parsePackManifestJson,
} from "../../../src/content/schema/pack";
import { decodeContent } from "../../../src/engine/content/validate";
import { runDevPackValidation } from "../../../vite/plugins/content-validate";

const VALID_SAMPLE_PACK = {
  id: "pack.maritime",
  version: "1.0.0",
  name: "Maritime Pack",
  dependsOn: {
    "pack.base": "0.24.0",
  },
  content: {
    resources: ["resources/fish.json"],
    buildings: ["buildings/fishing_pier.json"],
    professions: ["professions/fisher.json"],
    scenarios: ["scenarios/coast.json"],
  },
  atlases: ["atlases/maritime.png", "atlases/maritime.json"],
};

describe("PackManifestSchema", () => {
  it("parses the sample content pack manifest", () => {
    const result = parsePackManifest(VALID_SAMPLE_PACK, "pack.json");

    expect(Either.isRight(result)).toBe(true);
    if (Either.isRight(result)) {
      expect(result.right.id).toBe("pack.maritime");
      expect(result.right.dependsOn?.["pack.base"]).toBe("0.24.0");
      expect(result.right.content.buildings).toEqual(["buildings/fishing_pier.json"]);
      expect(result.right.atlases).toEqual(["atlases/maritime.png", "atlases/maritime.json"]);
    }
  });

  it("reports a missing required field with a field path", () => {
    const { version: _version, ...badPack } = VALID_SAMPLE_PACK;
    const result = parsePackManifest(badPack, "pack.json");

    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.some((issue) => issue.path === "pack.json:version")).toBe(true);
    }
  });

  it("reports invalid dependency versions with a dependency field path", () => {
    const result = parsePackManifest(
      {
        ...VALID_SAMPLE_PACK,
        dependsOn: {
          "pack.base": "v0.24",
        },
      },
      "pack.json",
    );

    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.some((issue) => issue.path.includes("dependsOn"))).toBe(true);
    }
  });

  it("rejects unsafe or executable content paths", () => {
    const result = parsePackManifest(
      {
        ...VALID_SAMPLE_PACK,
        content: {
          resources: ["scripts/run.js", "../outside.json"],
        },
      },
      "pack.json",
    );

    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) {
      expect(result.left.some((issue) => issue.path.includes("content.resources"))).toBe(true);
    }
  });

  it("uses strict object validation for unknown fields", () => {
    const result = decodeContent(
      PackManifestSchema,
      {
        ...VALID_SAMPLE_PACK,
        executable: "nope",
      },
      "pack.json",
    );

    expect(Either.isLeft(result)).toBe(true);
  });

  it("parses JSON text through the same manifest validator", () => {
    const result = parsePackManifestJson(JSON.stringify(VALID_SAMPLE_PACK), "pack.json");

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.name).toBe("Maritime Pack");
  });
});

describe("dev pack build-time linter", () => {
  it("accepts valid dev pack fixtures", async () => {
    const errors = await runDevPackValidation(fixtureDir("valid"));

    expect(errors).toEqual([]);
  });

  it("reports invalid dev pack fixtures with field paths", async () => {
    const errors = await runDevPackValidation(fixtureDir("invalid"));

    expect(errors.map((issue) => issue.path)).toEqual(
      expect.arrayContaining([expect.stringMatching(/pack\.json.*version/)]),
    );
  });
});

function fixtureDir(name: "valid" | "invalid"): string {
  return resolve("tests/fixtures/content-packs", name);
}
