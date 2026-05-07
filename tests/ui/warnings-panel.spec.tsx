// @vitest-environment happy-dom

import { Window } from "happy-dom";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CitizenNotification } from "../../src/runtime/citizens";
import type { SimRuntime } from "../../src/runtime/sim";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
ensureDom();

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

describe("WarningsPanel", () => {
  it("centers and opens building warning sources", async () => {
    const warning = warningNotification({
      id: 1,
      buildingId: 42,
      tileX: 10,
      tileY: 11,
      message: "fuel stores are low",
    });
    const callbacks = await mountWarningsPanel([warning]);

    await clickWarning("fuel stores are low");

    expect(callbacks.onCenterTile).toHaveBeenCalledWith({ x: 10, y: 11 });
    expect(callbacks.onSelectBuilding).toHaveBeenCalledWith(42);
    expect(callbacks.onSelectCitizen).not.toHaveBeenCalled();
    expect(callbacks.onSelectTile).not.toHaveBeenCalled();
  });

  it("centers and opens citizen warning sources", async () => {
    const warning = warningNotification({
      id: 2,
      citizenId: 7,
      tileX: 4,
      tileY: 5,
      warningKind: "homeless",
      kind: "homeless",
      message: "housing is short",
    });
    const callbacks = await mountWarningsPanel([warning]);

    await clickWarning("housing is short");

    expect(callbacks.onCenterTile).toHaveBeenCalledWith({ x: 4, y: 5 });
    expect(callbacks.onSelectCitizen).toHaveBeenCalledWith(7);
    expect(callbacks.onSelectBuilding).not.toHaveBeenCalled();
    expect(callbacks.onSelectTile).not.toHaveBeenCalled();
  });

  it("centers and opens tile warning sources", async () => {
    const warning = warningNotification({
      id: 3,
      tileX: 15,
      tileY: 16,
      warningKind: "blocked-storage",
      kind: "blocked-storage",
      message: "storage is blocked",
    });
    const callbacks = await mountWarningsPanel([warning]);

    await clickWarning("storage is blocked");

    expect(callbacks.onCenterTile).toHaveBeenCalledWith({ x: 15, y: 16 });
    expect(callbacks.onSelectTile).toHaveBeenCalledWith({ x: 15, y: 16 });
    expect(callbacks.onSelectBuilding).not.toHaveBeenCalled();
    expect(callbacks.onSelectCitizen).not.toHaveBeenCalled();
  });
});

describe("EventLog", () => {
  it("includes warning events in the event stream", async () => {
    await mountEventLog([
      eventNotification({ id: 10, kind: "season-change", eventKind: "season-change", message: "Winter begins" }),
      warningNotification({ id: 11, message: "food stores are low" }),
    ]);

    expect(document.body.textContent).toContain("Winter begins");
    expect(document.body.textContent).toContain("food stores are low");
  });
});

async function mountWarningsPanel(warnings: readonly CitizenNotification[]) {
  const { createRoot } = await import("react-dom/client");
  const { WarningsPanel } = await import("../../src/ui/WarningsPanel");
  const React = await import("react");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const callbacks = {
    onSelectBuilding: vi.fn(),
    onSelectCitizen: vi.fn(),
    onSelectTile: vi.fn(),
    onCenterTile: vi.fn(),
  };

  await act(async () => {
    root.render(
      React.createElement(WarningsPanel, {
        runtime: fakeRuntime({ warnings }),
        ...callbacks,
      }),
    );
    await settle();
  });
  return callbacks;
}

async function mountEventLog(notifications: readonly CitizenNotification[]): Promise<void> {
  const { createRoot } = await import("react-dom/client");
  const { EventLog } = await import("../../src/ui/EventLog");
  const React = await import("react");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(EventLog, { runtime: fakeRuntime({ notifications }) }));
    await settle();
  });
}

async function clickWarning(message: string): Promise<void> {
  const button = Array.from(document.querySelectorAll(".warnings-panel__message")).find(
    (candidate) => candidate.textContent === message,
  ) as HTMLButtonElement | undefined;
  expect(button).toBeDefined();
  await act(async () => {
    button!.click();
    await settle();
  });
}

function fakeRuntime(input: {
  readonly warnings?: readonly CitizenNotification[];
  readonly notifications?: readonly CitizenNotification[];
}): SimRuntime {
  const warnings = input.warnings ?? [];
  const notifications = input.notifications ?? warnings;
  return {
    sim: {
      getWarnings: vi.fn(() => warnings),
      getNotifications: vi.fn(() => notifications),
      commandSnoozeWarning: vi.fn(() => true),
    },
  } as unknown as SimRuntime;
}

function warningNotification(overrides: Partial<CitizenNotification>): CitizenNotification {
  return eventNotification({
    id: 1,
    kind: "low-food",
    eventKind: "warning",
    warningKind: "low-food",
    severity: "red",
    message: "food stores are low",
    ...overrides,
  });
}

function eventNotification(overrides: Partial<CitizenNotification>): CitizenNotification {
  return {
    id: 1,
    kind: "season-change",
    eventKind: "season-change",
    warningKind: null,
    severity: "info",
    citizenId: null,
    buildingId: null,
    tileX: null,
    tileY: null,
    tick: 60,
    message: "event",
    ...overrides,
  };
}

function settle(): Promise<void> {
  return Promise.resolve();
}

function ensureDom(): void {
  if (typeof document !== "undefined") return;
  const happyWindow = new Window();
  const global = globalThis as unknown as Record<string, unknown>;
  global.window = happyWindow;
  global.document = happyWindow.document;
  global.navigator = happyWindow.navigator;
  global.HTMLElement = happyWindow.HTMLElement;
  global.HTMLButtonElement = happyWindow.HTMLButtonElement;
  global.Event = happyWindow.Event;
  global.MouseEvent = happyWindow.MouseEvent;
}