import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSim } from "../../src/engine/ecs";
import {
  CURRENT_CODEC_VERSION,
  CURRENT_SAVE_SCHEMA_VERSION,
  type PersistenceAdapter,
  serializeSnapshot,
} from "../../src/engine/persistence";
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

function fakeAdapter(snapshot: SnapshotState): PersistenceAdapter {
  const payload = serializeSnapshot(snapshot);
  return {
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
