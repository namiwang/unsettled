// @vitest-environment happy-dom

import { zipSync } from "fflate";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createContentRegistry,
  getRegistryEntry,
  type LoadedContentPack,
} from "../../src/content";
import type { ContentBundle } from "../../src/engine/content/schema";
import type { PersistenceAdapter } from "../../src/engine/persistence";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEXT_ENCODER = new TextEncoder();
const mountedRoots: Array<{ unmount(): void }> = [];

const BASE_BUNDLE: ContentBundle = {
  contentVersion: "0.24.4",
  resources: [
    {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "0.24.4",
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

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("ModManager conflict resolution", () => {
  it("lists colliding ids and applies the user's incoming-pack choice", async () => {
    const registry = createContentRegistry(BASE_BUNDLE);
    const packStore = new Map<string, LoadedContentPack>();
    const adapter = createPackAdapter(packStore);
    const onPacksChange = vi.fn();
    const container = await mountModManager({
      adapter,
      registry,
      packs: [],
      onPacksChange,
    });

    await importZip(container, conflictingPackZip());
    await waitFor(() => container.textContent?.includes("Conflicts before applying") ?? false);

    expect(container.textContent).toContain("Which one wins?");
    expect(container.textContent).toContain("resources: resource.log");
    expect(container.textContent).toContain("Existing: base@0.24.4");
    expect(container.textContent).toContain("Incoming: pack.choice@1.0.0");

    const incoming = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="radio"]')).find(
      (input) => input.parentElement?.textContent?.includes("Use incoming pack"),
    );
    expect(incoming).toBeDefined();
    await act(async () => {
      incoming?.click();
      await settle();
    });
    await clickButton(container, "Apply choices");

    await waitFor(() => onPacksChange.mock.calls.length === 1);
    expect(getRegistryEntry(registry, "resources", "resource.log")?.origin).toMatchObject({
      kind: "pack",
      packId: "pack.choice",
    });
    expect(packStore.get("pack.choice")?.conflictResolutions).toEqual([
      {
        kind: "resources",
        id: "resource.log",
        winner: "incoming",
        existingOriginId: "base",
        incomingOriginId: "pack.choice",
      },
    ]);
  });
});

async function mountModManager(props: {
  readonly adapter: PersistenceAdapter;
  readonly registry: ReturnType<typeof createContentRegistry>;
  readonly packs: readonly LoadedContentPack[];
  readonly onPacksChange: (packs: readonly LoadedContentPack[]) => void;
}) {
  const { createRoot } = await import("react-dom/client");
  const { ModManager } = await import("../../src/ui/ModManager");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(ModManager, props));
    await settle();
  });
  return container;
}

function createPackAdapter(packStore: Map<string, LoadedContentPack>): PersistenceAdapter {
  return {
    putPack: vi.fn(async (pack: LoadedContentPack) => {
      packStore.set(pack.id, pack);
    }),
    getPack: vi.fn(async (packId: string) => packStore.get(packId) ?? null),
    listPacks: vi.fn(async () => [...packStore.values()].sort((left, right) => left.id.localeCompare(right.id))),
  } as unknown as PersistenceAdapter;
}

async function importZip(container: HTMLElement, bytes: Uint8Array): Promise<void> {
  const input = container.querySelector<HTMLInputElement>(".mod-manager__file-input")!;
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([buffer], "choice.zip", { type: "application/zip" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
}

async function clickButton(container: HTMLElement, text: string): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
  expect(button).toBeDefined();
  await act(async () => {
    button?.click();
    await settle();
  });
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

function conflictingPackZip(): Uint8Array {
  return zipFiles({
    "pack.json": {
      id: "pack.choice",
      version: "1.0.0",
      name: "Choice Pack",
      content: {
        resources: ["resources/log.json"],
      },
    },
    "resources/log.json": {
      id: "resource.log",
      schemaVersion: 1,
      contentVersion: "1.0.0",
      name: "Choice Log",
      flags: ["Wood"],
      subFlags: [],
      stackSize: 50,
      weight: 7,
    },
  });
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
