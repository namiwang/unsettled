// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SimRuntime } from "../../src/runtime/sim";
import type { GraphStatsSnapshot } from "../../src/runtime/stats";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.resetModules();
});

describe("GraphsPanel", () => {
  it("toggles open and renders monthly graph series", async () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const container = await mountGraphsPanel(fakeRuntime());
    const trigger = container.querySelector(".graphs-panel__trigger") as HTMLButtonElement;

    await act(async () => {
      trigger.click();
      await settle();
    });

    expect(container.textContent).toContain("Graphs");
    expect(container.textContent).toContain("Happiness");
    expect(container.textContent).toContain("Protein");
    expect(container.textContent).toContain("resource.firewood".replace(/^resource\./, ""));
    expect(container.querySelectorAll(".graphs-panel__chart")).toHaveLength(7);
    expect(container.querySelector(".graphs-panel")?.getAttribute("data-reduced-motion")).toBe("true");
  });
});

async function mountGraphsPanel(runtime: SimRuntime) {
  const { createRoot } = await import("react-dom/client");
  const { GraphsPanel } = await import("../../src/ui/GraphsPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(GraphsPanel, { runtime }));
    await settle();
  });
  return container;
}

function fakeRuntime(): SimRuntime {
  return {
    sim: {
      getGraphStats: () => stats(),
    },
  } as unknown as SimRuntime;
}

function stats(): GraphStatsSnapshot {
  return {
    lastSampleMonth: 1,
    lastGoodsByResource: { "resource.firewood": 24, "resource.berry": 6 },
    lastDeathsByCause: { oldAge: 0, cold: 1, starvation: 0, sickness: 0, accident: 0 },
    samples: [
      {
        monthIndex: 0,
        tick: 1200,
        population: 20,
        food: 40,
        foodByCategory: { Protein: 8, Fruit: 12, Vegetable: 10, Grain: 10 },
        fuel: 20,
        health: 8,
        happiness: 6,
        production: 0,
        productionByResource: {},
        deaths: 0,
        deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
      },
      {
        monthIndex: 1,
        tick: 2400,
        population: 20,
        food: 55,
        foodByCategory: { Protein: 10, Fruit: 15, Vegetable: 14, Grain: 16 },
        fuel: 24,
        health: 9,
        happiness: 8,
        production: 12,
        productionByResource: { "resource.firewood": 10, "resource.berry": 2 },
        deaths: 1,
        deathsByCause: { oldAge: 0, cold: 1, starvation: 0, sickness: 0, accident: 0 },
      },
    ],
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}
