// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { SimRuntime } from "../../src/runtime/sim";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

describe("CalendarReadout weather banner", () => {
  it("shows the active deterministic weather event", async () => {
    const { createRoot } = await import("react-dom/client");
    const { CalendarReadout } = await import("../../src/ui/CalendarReadout");
    const React = await import("react");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    act(() => {
      root.render(React.createElement(CalendarReadout, { runtime: fakeRuntimeWithDrought() }));
    });

    expect(container.querySelector('[data-testid="calendar-readout-weather"]')?.textContent)
      .toContain("Drought");
  });
});

function fakeRuntimeWithDrought(): SimRuntime {
  return {
    getTick: () => 0,
    sim: {
      getCalendar: () => ({
        year: 2,
        month: 1,
        week: 1,
        day: 1,
        dayOfMonth: 1,
        dayOfYear: 1,
        hour: 0,
        season: "Spring",
      }),
      getEnvironment: () => ({
        temperatureC: 18,
        tileHeatC: 18,
        coldWarningEmitted: false,
      }),
      getActiveWeatherEvents: () => [
        { id: 1, kind: "drought", startTick: 0, endTick: 60, seasonKey: 4 },
      ],
      getOutbreakStatus: () => ({
        active: false,
        activeCount: 0,
        scheduledCount: 0,
        startTick: null,
        endTick: null,
        daysRemaining: 0,
        contagionRadiusMultiplier: 1,
        lastActivatedTick: null,
      }),
      getQuarantineStatus: () => ({
        active: false,
        startedTick: null,
        endedTick: null,
        lastNewSickTick: null,
        autoEndTick: null,
        daysUntilAutoEnd: 0,
      }),
    },
  } as unknown as SimRuntime;
}
