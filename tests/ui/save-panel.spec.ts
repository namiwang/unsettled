import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSim } from "../../src/engine/ecs";
import {
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  type PersistenceAdapter,
  type SavePackReference,
  serializeSnapshot,
  unframeSave,
} from "../../src/engine/persistence";
import type { SessionRecorder } from "../../src/engine/session/recorder";
import type { SnapshotState } from "../../src/engine/snapshot";
import type { SimRuntime } from "../../src/runtime/sim";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.resetModules();
});

describe("SavePanel", () => {
  it("opens, lists saves, and writes a manual save", async () => {
    const sim = createSim({ seed: 3n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const adapter = fakeAdapter(snapshot.state);
    const runtime = fakeRuntime(snapshot);
    const container = await mountSavePanel({ runtime, adapter });

    const trigger = container.querySelector(".save-panel__trigger") as HTMLButtonElement;
    await act(async () => {
      trigger.click();
      await settle();
    });
    await waitFor(() => container.textContent?.includes("Existing Save") ?? false);
    expect(container.textContent).toContain("Existing Save");

    const renameButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Rename",
    ) as HTMLButtonElement;
    await act(async () => {
      renameButton.click();
      await settle();
    });
    const renameInput = container.querySelector(".modal__field input") as HTMLInputElement;
    await act(async () => {
      setInputValue(renameInput, "Renamed Save");
      renameInput.dispatchEvent(new Event("input", { bubbles: true }));
      await settle();
    });
    const confirmRenameButton = Array.from(container.querySelectorAll(".modal button")).find(
      (button) => button.textContent === "Rename",
    ) as HTMLButtonElement;
    await act(async () => {
      confirmRenameButton.click();
      await settle();
    });
    await waitFor(() => vi.mocked(adapter.putSaveMeta).mock.calls.length === 1);
    expect(adapter.putSaveMeta).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Renamed Save" }),
    );

    const saveButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Save",
    ) as HTMLButtonElement;
    await act(async () => {
      saveButton.click();
      await settle();
    });
    await waitFor(() => vi.mocked(adapter.saveSnapshot).mock.calls.length === 1);

    expect(runtime.requestSnapshot).toHaveBeenCalledTimes(1);
    expect(adapter.saveSnapshot).toHaveBeenCalledTimes(1);
    sim.dispose();
  });

  it("shows save pack lists and writes active packs into new saves", async () => {
    const sim = createSim({ seed: 13n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const packs = [{ id: "pack.maritime", version: "1.0.0" }] satisfies SavePackReference[];
    const adapter = fakeAdapter(snapshot.state, { savePacks: packs });
    const runtime = fakeRuntime(snapshot);
    const container = await mountSavePanel({
      runtime,
      adapter,
      activePacks: packs,
      installedPacks: packs,
    });

    await openPanel(container);
    expect(container.textContent).toContain("Packs: pack.maritime v1.0.0");

    const saveButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Save",
    ) as HTMLButtonElement;
    await act(async () => {
      saveButton.click();
      await settle();
    });
    await waitFor(() => vi.mocked(adapter.saveSnapshot).mock.calls.length === 1);
    const [meta, savedSnapshot] = vi.mocked(adapter.saveSnapshot).mock.calls[0]!;
    expect(meta.packs).toEqual(packs);
    expect(unframeSave(savedSnapshot.payload).header.packs).toEqual(packs);
    sim.dispose();
  });

  it("exports the active session from the save panel", async () => {
    const sim = createSim({ seed: 16n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const adapter = fakeAdapter(snapshot.state);
    const runtime = fakeRuntime(snapshot);
    const sessionRecorder = {
      snapshot: vi.fn(() => ({
        version: 1,
        seed: "16",
        contentVersion: snapshot.state.contentVersion,
        startedTick: 0,
        finalTick: snapshot.state.tick,
        inputs: [],
      })),
    } as unknown as SessionRecorder;
    const container = await mountSavePanel({ runtime, adapter, sessionRecorder });

    await openPanel(container);
    const exportButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Export session"),
    ) as HTMLButtonElement;
    await act(async () => {
      exportButton.click();
      await settle();
    });
    await waitFor(() => container.textContent?.includes("Session URL") ?? false);
    expect(sessionRecorder.snapshot).toHaveBeenCalledWith(snapshot.state.tick);
    await waitFor(() => container.querySelector(".save-panel__session-download") !== null);
    const download = container.querySelector<HTMLAnchorElement>(".save-panel__session-download");
    expect(download).not.toBeNull();
    expect(download?.getAttribute("download")).toMatch(/\.session$/u);
    expect(download?.getAttribute("href")).toMatch(/^(blob:|data:)/u);
    sim.dispose();
  });

  it("confirms manual load and delete actions", async () => {
    const sim = createSim({ seed: 4n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const adapter = fakeAdapter(snapshot.state);
    const runtime = fakeRuntime(snapshot);
    const onLoadSnapshot = vi.fn();
    const container = await mountSavePanel({ runtime, adapter, onLoadSnapshot });

    await openPanel(container);
    await clickItemButton(container, "Existing Save", "Load");
    expect(container.textContent).toContain("Current progress will be replaced");
    await clickModalButton(container, "Load");
    await waitFor(() => onLoadSnapshot.mock.calls.length === 1);
    expect(adapter.loadSnapshot).toHaveBeenCalledWith("existing", undefined);
    expect(onLoadSnapshot.mock.calls[0]?.[0]).toMatchObject({ tick: snapshot.state.tick });

    await openPanel(container);
    await clickItemButton(container, "Existing Save", "Delete");
    expect(container.textContent).toContain("Delete Existing Save?");
    await clickModalButton(container, "Delete");
    await waitFor(() => vi.mocked(adapter.deleteSave).mock.calls.length === 1);
    expect(adapter.deleteSave).toHaveBeenCalledWith("existing");
    sim.dispose();
  });

  it("blocks loading when a required pack is missing", async () => {
    const sim = createSim({ seed: 14n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const savePacks = [{ id: "pack.maritime", version: "1.0.0" }] satisfies SavePackReference[];
    const adapter = fakeAdapter(snapshot.state, { savePacks });
    const runtime = fakeRuntime(snapshot);
    const onLoadSnapshot = vi.fn();
    const container = await mountSavePanel({
      runtime,
      adapter,
      installedPacks: [],
      onLoadSnapshot,
    });

    await openPanel(container);
    await clickItemButton(container, "Existing Save", "Load");
    await clickModalButton(container, "Load");
    await waitFor(
      () => container.textContent?.includes("this save needs pack pack.maritime v1.0.0; install?") ?? false,
    );

    expect(onLoadSnapshot).not.toHaveBeenCalled();
    sim.dispose();
  });

  it("requires confirmation before loading with a major pack version mismatch", async () => {
    const sim = createSim({ seed: 15n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const savePacks = [{ id: "pack.maritime", version: "1.0.0" }] satisfies SavePackReference[];
    const installedPacks = [
      { id: "pack.maritime", version: "2.0.0" },
    ] satisfies SavePackReference[];
    const adapter = fakeAdapter(snapshot.state, { savePacks });
    const runtime = fakeRuntime(snapshot);
    const onLoadSnapshot = vi.fn();
    const container = await mountSavePanel({
      runtime,
      adapter,
      installedPacks,
      onLoadSnapshot,
    });

    await openPanel(container);
    await clickItemButton(container, "Existing Save", "Load");
    await clickModalButton(container, "Load");
    await waitFor(
      () =>
        container.textContent?.includes(
          "installed v2.0.0 has a different major version. Continue?",
        ) ?? false,
    );
    expect(onLoadSnapshot).not.toHaveBeenCalled();

    await clickModalButton(container, "Continue");
    await waitFor(() => onLoadSnapshot.mock.calls.length === 1);
    expect(onLoadSnapshot.mock.calls[0]?.[0]).toMatchObject({ tick: snapshot.state.tick });
    sim.dispose();
  });

  it("loads autosaves from the panel", async () => {
    const sim = createSim({ seed: 5n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const adapter = fakeAdapter(snapshot.state);
    const runtime = fakeRuntime(snapshot);
    const onLoadSnapshot = vi.fn();
    const container = await mountSavePanel({ runtime, adapter, onLoadSnapshot });

    await openPanel(container);
    await waitFor(() => container.textContent?.includes("Autosave 3") ?? false);
    await clickItemButton(container, "Autosave 3", "Load");
    await clickModalButton(container, "Load");
    await waitFor(() => onLoadSnapshot.mock.calls.length === 1);

    expect(adapter.loadSnapshot).not.toHaveBeenCalled();
    expect(adapter.listAutosaves).toHaveBeenCalledWith("autosave");
    expect(onLoadSnapshot.mock.calls[0]?.[0]).toMatchObject({ tick: snapshot.state.tick });
    sim.dispose();
  });

  it("shows a corrupted-save recovery modal and can load the latest autosave", async () => {
    const sim = createSim({ seed: 6n, autonomousJobs: false });
    const snapshot = sim.takeSnapshot();
    const adapter = fakeAdapter(snapshot.state);
    const payload = serializeSnapshot(snapshot.state);
    const corrupted = new Uint8Array(payload);
    corrupted[0] = (corrupted[0] ?? 0) ^ 0xff;
    vi.mocked(adapter.loadSnapshot).mockResolvedValueOnce({
      saveId: "existing",
      snapshotId: "snap",
      createdAt: 1,
      codecVersion: CURRENT_CODEC_VERSION,
      checksum: "unused",
      byteLength: corrupted.byteLength,
      payload: corrupted,
    });
    vi.mocked(adapter.listAutosaves).mockImplementation((saveId?: string) =>
      Promise.resolve(
        !saveId || saveId === "existing"
          ? [
              {
                saveId: "existing",
                sequence: 0,
                snapshotId: "auto-0",
                title: "Autosave 1",
                createdAt: 6,
                saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
                contentVersion: snapshot.state.contentVersion,
                engineVersion: "test",
                codecVersion: CURRENT_CODEC_VERSION,
                checksum: "unused",
                byteLength: payload.byteLength,
                payload,
              },
            ]
          : [],
      ),
    );
    const onLoadSnapshot = vi.fn();
    const runtime = fakeRuntime(snapshot);
    const container = await mountSavePanel({ runtime, adapter, onLoadSnapshot });

    await openPanel(container);
    await clickItemButton(container, "Existing Save", "Load");
    await clickModalButton(container, "Load");
    await waitFor(() => container.textContent?.includes("Save data is corrupted") ?? false);
    expect(container.textContent).toContain("Try autosave");

    await clickModalButton(container, "Try autosave");
    await waitFor(() => onLoadSnapshot.mock.calls.length === 1);
    expect(adapter.listAutosaves).toHaveBeenCalledWith("existing");
    expect(onLoadSnapshot.mock.calls[0]?.[0]).toMatchObject({ tick: snapshot.state.tick });
    sim.dispose();
  });
});

async function mountSavePanel(props: {
  runtime: SimRuntime;
  adapter: PersistenceAdapter;
  onLoadSnapshot?: (snapshot: SnapshotState) => void;
  activePacks?: readonly SavePackReference[];
  installedPacks?: readonly SavePackReference[];
  sessionRecorder?: SessionRecorder;
}) {
  const { createRoot } = await import("react-dom/client");
  const { SavePanel } = await import("../../src/ui/SavePanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(SavePanel, {
        runtime: props.runtime,
        adapter: props.adapter,
        ...(props.activePacks !== undefined ? { activePacks: props.activePacks } : {}),
        ...(props.installedPacks !== undefined ? { installedPacks: props.installedPacks } : {}),
        ...(props.sessionRecorder !== undefined ? { sessionRecorder: props.sessionRecorder } : {}),
        onLoadSnapshot: props.onLoadSnapshot ?? vi.fn(),
        now: () => 1_000,
      }),
    );
    await settle();
  });
  return container;
}

function fakeRuntime(
  snapshot: ReturnType<ReturnType<typeof createSim>["takeSnapshot"]>,
): SimRuntime {
  return {
    start: vi.fn(),
    stop: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    paused: () => true,
    stepOne: vi.fn(),
    setSpeed: vi.fn(),
    speed: () => 1,
    getTick: () => snapshot.state.tick,
    getStats: () => ({ tick: snapshot.state.tick, tps: 0, speed: 1, paused: true, simMs: 0 }),
    takeSnapshot: () => snapshot,
    requestSnapshot: vi.fn(() => Promise.resolve(snapshot)),
    applyInput: vi.fn(),
    getTickAlpha: () => 1,
    onStats: vi.fn(() => () => undefined),
    sim: {} as never,
    getWorkerTelemetry: vi.fn(),
    dispose: vi.fn(),
  } as unknown as SimRuntime;
}

function fakeAdapter(
  snapshot: SnapshotState,
  options: { readonly savePacks?: readonly SavePackReference[] } = {},
): PersistenceAdapter {
  const payload = serializeSnapshot(snapshot, { packs: options.savePacks ?? [] });
  return {
    putPack: vi.fn(),
    getPack: vi.fn(() => Promise.resolve(null)),
    listPacks: vi.fn(() => Promise.resolve([])),
    deletePack: vi.fn(),
    putSaveMeta: vi.fn(),
    getSaveMeta: vi.fn(),
    listSaves: vi.fn(() =>
      Promise.resolve([
        {
          saveId: "existing",
          title: "Existing Save",
          createdAt: 1,
          updatedAt: 1,
          saveSchemaVersion: 3,
          contentVersion: "base@0.0.0",
          engineVersion: "test",
          activeSnapshotId: "snap",
          byteLength: 10,
          packs: options.savePacks ?? [],
        },
        ]),
    ),
    deleteSave: vi.fn(),
    putSnapshot: vi.fn(),
    getSnapshot: vi.fn(),
    listSnapshots: vi.fn(),
    deleteSnapshot: vi.fn(),
    saveSnapshot: vi.fn(() => Promise.resolve()),
    loadSnapshot: vi.fn(() =>
      Promise.resolve({
        saveId: "existing",
        snapshotId: "snap",
        createdAt: 1,
        codecVersion: CURRENT_CODEC_VERSION,
        checksum: "unused",
        byteLength: payload.byteLength,
        payload,
      }),
    ),
    putAutosave: vi.fn(),
    listAutosaves: vi.fn((saveId?: string) =>
      Promise.resolve(
        !saveId || saveId === "autosave"
          ? [
              {
                saveId: "autosave",
                sequence: 2,
                snapshotId: "auto-2",
                title: "Autosave 3",
                createdAt: 5,
                saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
                contentVersion: snapshot.contentVersion,
                engineVersion: "test",
                codecVersion: CURRENT_CODEC_VERSION,
                checksum: "unused",
                byteLength: payload.byteLength,
                payload,
              },
            ]
          : [],
      ),
    ),
    deleteAutosave: vi.fn(),
    putSetting: vi.fn(),
    getSetting: vi.fn(),
    putThumbnail: vi.fn(),
    getThumbnail: vi.fn(() => Promise.resolve(null)),
    putMigrationLog: vi.fn(),
    listMigrationLogs: vi.fn(() => Promise.resolve([])),
    estimateUsage: vi.fn(() => Promise.resolve({})),
    requestPersistence: vi.fn(() => Promise.resolve(false)),
  };
}

async function openPanel(container: HTMLElement): Promise<void> {
  const trigger = container.querySelector(".save-panel__trigger") as HTMLButtonElement;
  await act(async () => {
    trigger.click();
    await settle();
  });
  await waitFor(() => container.textContent?.includes("Existing Save") ?? false);
}

async function clickItemButton(
  container: HTMLElement,
  itemText: string,
  buttonText: string,
): Promise<void> {
  const item = Array.from(container.querySelectorAll(".save-panel__item")).find((candidate) =>
    candidate.textContent?.includes(itemText),
  );
  expect(item).toBeDefined();
  const button = Array.from(item!.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === buttonText,
  ) as HTMLButtonElement;
  expect(button).toBeDefined();
  await act(async () => {
    button.click();
    await settle();
  });
}

async function clickModalButton(container: HTMLElement, buttonText: string): Promise<void> {
  const button = Array.from(container.querySelectorAll(".modal button")).find(
    (candidate) => candidate.textContent === buttonText,
  ) as HTMLButtonElement;
  expect(button).toBeDefined();
  await act(async () => {
    button.click();
    await settle();
  });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await settle();
    if (predicate()) return;
  }
  expect(predicate()).toBe(true);
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
}
