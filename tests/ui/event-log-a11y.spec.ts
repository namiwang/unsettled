// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("EventLog — aria-live accessibility", () => {
  it("renders with aria-live='polite' on the list", async () => {
    const container = await mountEventLog(fakeRuntime([notification("Low food")]));

    const list = container.querySelector(".event-log__list");
    expect(list).not.toBeNull();
    expect(list?.getAttribute("aria-live")).toBe("polite");
  });

  it("has aria-label on the aside", async () => {
    // When empty, EventLog returns null — so we test with events present
    const container2 = await mountEventLog(fakeRuntime([notification("Test event")]));
    const aside = container2.querySelector(".event-log");
    expect(aside?.getAttribute("aria-label")).toBeTruthy();
  });

  it("renders event text in the list", async () => {
    const container = await mountEventLog(fakeRuntime([
      notification("Fuel is low"),
      notification("Citizen died"),
    ]));
    expect(container.textContent).toContain("Fuel is low");
    expect(container.textContent).toContain("Citizen died");
  });

  it("renders null when no events", async () => {
    const container = await mountEventLog(fakeRuntime([]));
    expect(container.querySelector(".event-log")).toBeNull();
  });
});

describe("WarningsPanel — no hue-only warnings", () => {
  it("renders warning with severity class and text", async () => {
    const container = await mountWarningsPanel([
      warningNotification({ message: "Low food warning" }),
    ]);
    const item = container.querySelector(".warnings-panel__item");
    expect(item).not.toBeNull();
    // Should have a severity class for styling context
    expect(item?.className).toContain("warnings-panel__item--");
    // Should have text content (not just color)
    expect(item?.textContent).toContain("Low food warning");
  });

  it("renders the warning icon alongside text", async () => {
    const container = await mountWarningsPanel([
      warningNotification({ message: "Cold warning" }),
    ]);
    // The WarningsPanel header has an icon
    expect(container.querySelector(".ui-icon")).not.toBeNull();
    // The header text "Warnings" is also present as text
    expect(container.textContent).toContain("Warnings");
  });
});

// ---- Helpers ----

async function mountEventLog(runtime: ReturnType<typeof fakeRuntime>) {
  const { createRoot } = await import("react-dom/client");
  const { EventLog } = await import("../../src/ui/EventLog");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(EventLog, { runtime }));
    await settle();
  });
  return container;
}

async function mountWarningsPanel(warnings: ReturnType<typeof warningNotification>[]) {
  const { createRoot } = await import("react-dom/client");
  const { WarningsPanel } = await import("../../src/ui/WarningsPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  const runtime = {
    sim: {
      getWarnings: () => warnings,
    },
  };

  await act(async () => {
    root.render(
      React.createElement(WarningsPanel, {
        runtime: runtime as never,
        onSelectBuilding: () => undefined,
        onSelectCitizen: () => undefined,
        onSelectTile: () => undefined,
        onCenterTile: () => undefined,
      }),
    );
    await settle();
  });
  return container;
}

import type { CitizenNotification } from "../../src/runtime/citizens";

function fakeRuntime(events: CitizenNotification[]) {
  return {
    sim: {
      getNotifications: () => events,
    },
  } as never;
}

let _notifId = 0;
function notification(message: string): CitizenNotification {
  return {
    id: ++_notifId,
    tick: 100,
    message,
    severity: "info",
    kind: "season-change",
    eventKind: "system",
    warningKind: null,
    citizenId: null,
    buildingId: null,
    tileX: null,
    tileY: null,
  } as unknown as CitizenNotification;
}

function warningNotification(overrides: { message?: string; severity?: string }) {
  return {
    id: ++_notifId,
    tick: 100,
    message: overrides.message ?? "warning",
    severity: (overrides.severity ?? "yellow") as "info" | "yellow" | "orange" | "red",
    kind: "low-food" as const,
    eventKind: "food" as const,
    warningKind: "low-food" as const,
    citizenId: null,
    buildingId: null,
    tileX: 0,
    tileY: 0,
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}
