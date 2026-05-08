// @vitest-environment happy-dom

import "fake-indexeddb/auto";

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installContentPackZip, loadContentPackZip } from "../../src/content/packs/loader";
import { createContentRegistry, getRegistryEntry } from "../../src/content/registry";
import {
  createDefaultPackEditorDraft,
  createMaritimeSampleDraft,
  packagePackDraftZip,
  type PackEditorAtlasDraft,
  validatePackDraft,
} from "../../src/devtools/PackEditor";
import type { ContentBundle } from "../../src/engine/content/schema";
import { createIndexedDbPersistenceAdapter } from "../../src/engine/persistence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE_BUNDLE: ContentBundle = {
  contentVersion: "0.24.6",
  resources: [
    {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "0.24.6",
      name: "Log",
      flags: ["Wood"],
      subFlags: [],
      stackSize: 50,
      weight: 5,
    },
  ],
  buildings: [],
  professions: [],
  traders: [],
};

const mountedRoots: Array<{ unmount(): void }> = [];
const adapters: ReturnType<typeof createIndexedDbPersistenceAdapter>[] = [];
let dbCounter = 0;

afterEach(async () => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  await Promise.all(adapters.splice(0).map((adapter) => adapter.destroyForTest()));
});

describe("PackEditor packaging", () => {
  it("authors a Maritime pack ZIP that the existing loader reimports and installs", async () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const adapter = createAdapter();
    const draft = {
      ...createMaritimeSampleDraft(),
      atlases: [atlasDraft("atlases/maritime.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]))],
    };

    const packaged = packagePackDraftZip(draft);

    expect(
      packaged.ok,
      packaged.ok ? "" : packaged.issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
    ).toBe(true);
    if (!packaged.ok) return;
    expect(packaged.fileName).toBe("pack.maritime.zip");

    const reimported = loadContentPackZip(packaged.zipBytes);
    expect(reimported.ok).toBe(true);
    if (!reimported.ok) return;
    expect(reimported.pack.content.resources.map((def) => def.id)).toEqual(["resource.fish"]);
    expect(reimported.pack.content.buildings.map((def) => def.id)).toEqual([
      "building.fishing_pier_v1",
    ]);
    expect(reimported.pack.content.professions.map((def) => def.id)).toEqual([
      "profession.fisher",
    ]);
    expect(reimported.pack.atlases.map((atlas) => atlas.path)).toEqual(["atlases/maritime.png"]);

    await adapter.putPack(reimported.pack);
    expect((await adapter.listPacks()).map((pack) => pack.id)).toEqual(["pack.maritime"]);
    expect(getRegistryEntry(registry, "buildings", "building.fishing_pier_v1")).toBeUndefined();

    const installRegistry = createContentRegistry(BASE_BUNDLE);
    const installed = await installContentPackZip(packaged.zipBytes, {
      adapter: createAdapter(),
      registry: installRegistry,
    });
    expect(installed.ok).toBe(true);
    expect(getRegistryEntry(installRegistry, "buildings", "building.fishing_pier_v1")?.origin).toMatchObject({
      kind: "pack",
      packId: "pack.maritime",
    });
  });

  it("reports pack schema errors and duplicate ids across content tabs", () => {
    const duplicateDraft = {
      ...createDefaultPackEditorDraft(),
      packId: "maritime",
      resourcesJson: JSON.stringify({
        id: "resource.fish",
        schemaVersion: 1,
        contentVersion: "1.0.0",
        name: "Fish",
        flags: ["Edible", "Protein"],
        subFlags: ["Protein"],
      }),
      buildingsJson: JSON.stringify({
        id: "resource.fish",
        schemaVersion: 1,
        contentVersion: "1.0.0",
        name: "Bad Fishing Pier",
      }),
    };

    const validation = validatePackDraft(duplicateDraft);

    expect(validation.ok).toBe(false);
    expect(validation.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(["pack.json:id", "pack:ids.resource.fish"]),
    );
    expect(validation.issues.map((issue) => issue.message).join("\n")).toMatch(
      /duplicate content id resource\.fish across tabs/,
    );
  });
});

describe("PackEditor component", () => {
  it("renders multi-tab paste-JSON forms and an uploaded atlas preview", async () => {
    const container = await mountPackEditor();

    const tabs = Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]')).map((tab) =>
      tab.textContent?.trim(),
    );
    expect(tabs.join(" ")).toContain("Resources");
    expect(tabs.join(" ")).toContain("Buildings");
    expect(tabs.join(" ")).toContain("Professions");
    expect(tabs.join(" ")).toContain("Scenarios");

    const input = container.querySelector<HTMLInputElement>(".pack-editor__atlas-input");
    expect(input).not.toBeNull();
    Object.defineProperty(input!, "files", {
      configurable: true,
      value: [new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "Pier Icon.PNG", { type: "image/png" })],
    });

    await act(async () => {
      input!.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
    });
    await waitFor(() => container.querySelector('img[alt="atlases/pier_icon.png preview"]') !== null);
  });
});

async function mountPackEditor(): Promise<HTMLElement> {
  const { createRoot } = await import("react-dom/client");
  const { PackEditor } = await import("../../src/devtools/PackEditor");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(PackEditor));
    await settle();
  });
  return container;
}

function createAdapter(): ReturnType<typeof createIndexedDbPersistenceAdapter> {
  const adapter = createIndexedDbPersistenceAdapter({ name: `unsettled-pack-editor-${dbCounter++}` });
  adapters.push(adapter);
  return adapter;
}

function atlasDraft(path: string, bytes: Uint8Array): PackEditorAtlasDraft {
  return {
    path,
    mediaType: "image/png",
    byteLength: bytes.byteLength,
    bytes,
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (predicate()) return;
    await act(async () => {
      await settle();
    });
  }
  throw new Error("condition was not met");
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
