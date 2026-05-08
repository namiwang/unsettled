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

describe("CitizenInspector — rendering and accessibility", () => {
  it("renders null when citizenId is null", async () => {
    const container = await mountCitizenInspector(null);
    expect(container.querySelector(".citizen-inspector")).toBeNull();
  });

  it("renders citizen details when provided", async () => {
    const container = await mountCitizenInspector(1);
    const aside = container.querySelector(".citizen-inspector");
    expect(aside).not.toBeNull();
    // Check for heading
    expect(container.querySelector("h2")).not.toBeNull();
    // Check aria-label
    expect(aside?.getAttribute("aria-label")).toBeTruthy();
  });

  it("has a close button with aria-label", async () => {
    const container = await mountCitizenInspector(1);
    const closeBtn = container.querySelector('button[aria-label*="Close"]');
    expect(closeBtn).not.toBeNull();
  });

  it("uses dl/dt/dd semantics for fields", async () => {
    const container = await mountCitizenInspector(1);
    const dl = container.querySelector("dl");
    expect(dl).not.toBeNull();
    expect(container.querySelectorAll("dt").length).toBeGreaterThan(0);
  });
});

describe("BuildingInspector — rendering and accessibility", () => {
  it("renders null when buildingId is null", async () => {
    const container = await mountBuildingInspector(null);
    expect(container.querySelector(".building-inspector")).toBeNull();
  });

  it("renders building details when provided", async () => {
    const container = await mountBuildingInspector(42);
    const aside = container.querySelector(".building-inspector");
    expect(aside).not.toBeNull();
    expect(container.querySelector("h2")).not.toBeNull();
  });

  it("has a demolish button", async () => {
    const container = await mountBuildingInspector(42);
    const demolishBtn = container.querySelector(".building-inspector__demolish");
    expect(demolishBtn).not.toBeNull();
  });

  it("close button has aria-label", async () => {
    const container = await mountBuildingInspector(42);
    const closeBtn = container.querySelector('button[aria-label="Close inspector"]');
    expect(closeBtn).not.toBeNull();
  });
});

// ---- Helpers ----

function fakeCitizen() {
  return {
    id: 1,
    name: "Alice",
    lifeStage: "adult" as const,
    ageYears: 25.5,
    professionId: "profession.woodcutter",
    tileX: 10,
    tileY: 15,
    hunger: 3,
    cold: 0,
    health: 9,
    happiness: 8,
    healthDrivers: [],
    happinessDrivers: [],
    sick: false,
    sickStart: null,
    sickDurationTicks: 0,
    treatedAt: null,
    toolDurability: 12,
    clothingDurability: 24,
    educated: true,
    schoolEligibleDays: 0,
    schoolAttendanceDays: 0,
    spiritualSatisfaction: 5,
    homeId: 1,
    householdId: 1,
    partnerId: null,
    parentIds: [],
    pregnant: false,
    gestationStart: null,
    carryResourceId: null,
    carryCount: 0,
    currentJobId: null,
    deathCause: null,
    deceasedAt: null,
  };
}

function fakeBuilding() {
  return {
    id: 42,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    state: "built" as const,
    progress: 100,
    buildCost: [],
    laborDone: 40,
    laborRequired: 40,
    occupants: 2,
    capacity: 4,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalCapacity: 0,
    internalInventory: [],
    stockBreakdown: [],
    fuelCapacity: 0,
    fuelOnHand: 0,
    recipe: null,
    productionProgress: 0,
    cropPhase: null,
    householdId: null,
    status: null,
    radius: 0,
  };
}

async function mountCitizenInspector(citizenId: number | null) {
  const { createRoot } = await import("react-dom/client");
  const { CitizenInspector } = await import("../../src/ui/Inspector/CitizenInspector");
  const React = await import("react");

  const citizen = citizenId !== null ? fakeCitizen() : null;
  const runtime = citizen
    ? {
        sim: {
          getCitizen: (id: number) => (id === citizen.id ? citizen : null),
          getHousehold: () => null,
        },
        getTick: () => 0,
      }
    : null;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(CitizenInspector, {
        runtime: runtime as never,
        citizenId,
        onClose: () => undefined,
      }),
    );
    await settle();
  });
  return container;
}

async function mountBuildingInspector(buildingId: number | null) {
  const { createRoot } = await import("react-dom/client");
  const { BuildingInspector } = await import("../../src/ui/Inspector/BuildingInspector");
  const React = await import("react");

  const building = buildingId !== null ? fakeBuilding() : null;
  const runtime = building
    ? {
        sim: {
          getBuilding: (id: number) => (id === building.id ? building : null),
          getCropOptions: () => [],
          getHousehold: () => null,
        },
      }
    : null;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(BuildingInspector, {
        runtime: runtime as never,
        buildingId,
        onClose: () => undefined,
      }),
    );
    await settle();
  });
  return container;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}
