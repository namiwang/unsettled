import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CitizenRenderSnapshot } from "../../src/runtime/citizens";
import type { SimRuntime } from "../../src/runtime/sim";
import type { PopulationStatsSnapshot } from "../../src/runtime/stats";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.resetModules();
});

describe("PopulationPanel", () => {
  it("toggles open and renders totals, age bars, and monthly samples", async () => {
    const container = await mountPopulationPanel(fakeRuntime());
    const trigger = container.querySelector(".population-panel__trigger") as HTMLButtonElement;

    await act(async () => {
      trigger.click();
      await settle();
    });

    expect(container.textContent).toContain("Population");
    expect(container.textContent).toContain("Children");
    expect(container.textContent).toContain("Adults");
    expect(container.textContent).toContain("Elders");
    expect(container.textContent).toContain("Last monthly samples");
    expect(container.querySelector(".population-panel__chart")).not.toBeNull();
  });
});

async function mountPopulationPanel(runtime: SimRuntime) {
  const { createRoot } = await import("react-dom/client");
  const { PopulationPanel } = await import("../../src/ui/PopulationPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(React.createElement(PopulationPanel, { runtime }));
    await settle();
  });
  return container;
}

function fakeRuntime(): SimRuntime {
  const citizens = [citizen(1, "child"), citizen(2, "adult"), citizen(3, "elder")];
  return {
    sim: {
      getCitizens: () => citizens,
      getPopulationStats: () => stats(),
    },
  } as unknown as SimRuntime;
}

function citizen(id: number, lifeStage: CitizenRenderSnapshot["lifeStage"]): CitizenRenderSnapshot {
  return {
    id,
    name: "Citizen " + id,
    ageYears: lifeStage === "child" ? 1 : lifeStage === "elder" ? 12 : 3,
    lifeStage,
    professionId: lifeStage === "adult" ? "profession.laborer" : null,
    partnerId: null,
    householdId: null,
    parentIds: null,
    bornAt: null,
    lifespanYears: null,
    deceasedAt: null,
    deathCause: null,
    corpseUntil: null,
    pregnant: false,
    gestationStart: null,
    lastBirth: null,
    followCitizenId: null,
    toolDurability: 24,
    clothingDurability: 48,
    schoolAttendanceDays: 0,
    schoolEligibleDays: 0,
    educated: false,
    tileX: id,
    tileY: id,
    prevTileX: id,
    prevTileY: id,
    state: 0,
    facing: 0,
    path: new Uint8Array(),
    pathStep: 0,
    targetTileX: id,
    targetTileY: id,
    stuckCount: 0,
    ticksAtLastTile: 0,
    homeId: null,
    atHome: false,
    hunger: 0,
    cold: 0,
    hungerAccumulator: 0,
    starvationQuarters: 0,
    coldQuarters: 0,
    health: 8,
    healthDrivers: [],
    sick: false,
    sickStart: null,
    sickDurationTicks: 0,
    treatedAt: null,
    treatmentsReceived: 0,
    happiness: 7,
    happinessDrivers: [],
    spiritualSatisfaction: 0,
    carryResourceId: null,
    carryCount: 0,
    currentJobId: null,
  };
}

function stats(): PopulationStatsSnapshot {
  return {
    samples: [
      { monthIndex: 0, tick: 1, births: 1, deaths: 0, total: 3, children: 1, adults: 1, elders: 1 },
    ],
    currentMonthBirths: 1,
    currentMonthDeaths: 0,
    totalBirths: 1,
    totalDeaths: 0,
    deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    lastSampleMonth: 0,
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}