import { describe, expect, it } from "vitest";

import { createSim, type Sim } from "../../../src/engine/ecs";
import { TICKS_PER_MONTH, TICKS_PER_YEAR } from "../../../src/runtime/calendar";
import { FREEZING_THRESHOLD, HUNGER_MAX } from "../../../src/runtime/citizens";
import { QUARTER_TICKS, TERMINAL_QUARTERS } from "../../../src/runtime/lifecycle";
import { assignHomes, createHouseholdSim, householdContent, placeCottage, runTicks } from "../households/helpers";

describe("citizen lifecycle", () => {
  it("kills citizens by old age at their lifespan threshold", () => {
    const sim = restoreBeforeOldAgeDeath();
    try {
      sim.tickOnce();

      const dead = sim.getCitizen(1);
      expect(dead?.lifeStage).toBe("dead");
      expect(dead?.deathCause).toBe("oldAge");
      expect(dead?.deceasedAt).toBe(15 * TICKS_PER_YEAR);
      expect(sim.getPopulationStats().deathsByCause.oldAge).toBe(1);
      expect(deathEventMessage(sim)).toContain("died of old age");
    } finally {
      sim.dispose();
    }
  });

  it("kills terminal starvation quarterly, records grief, and recovers household happiness", () => {
    const sim = restoreBeforeTerminalStarvation();
    try {
      sim.tickOnce();

      const dead = sim.getCitizen(1);
      expect(dead?.lifeStage).toBe("dead");
      expect(dead?.deathCause).toBe("starvation");
      expect(dead?.deceasedAt).toBe(QUARTER_TICKS);
      expect(dead?.currentJobId).toBeNull();

      const household = sim.getHousehold(1);
      expect(household?.memberIds).toEqual([2]);
      expect(household?.happiness).toBe(6);
      expect(household?.grief).toEqual([{ citizenId: 1, startedAt: QUARTER_TICKS, remaining: 4 }]);
      expect(sim.getPopulationStats().deathsByCause.starvation).toBe(1);
      expect(sim.getPopulationStats().totalDeaths).toBe(1);
      expect(sim.getNotifications().some((event) => event.kind === "citizen-died")).toBe(true);

      runTicks(sim, TICKS_PER_MONTH);
      expect(sim.getCitizen(1)).toBeNull();
      expect(sim.getHousehold(1)?.happiness).toBe(7);
      expect(sim.getHousehold(1)?.grief).toEqual([{ citizenId: 1, startedAt: QUARTER_TICKS, remaining: 3 }]);
    } finally {
      sim.dispose();
    }
  });

  it("kills terminal cold quarterly and records a cause-specific death event", () => {
    const sim = restoreBeforeTerminalCold();
    try {
      sim.tickOnce();

      const dead = sim.getCitizen(1);
      expect(dead?.lifeStage).toBe("dead");
      expect(dead?.deathCause).toBe("cold");
      expect(dead?.deceasedAt).toBe(QUARTER_TICKS);
      expect(sim.getPopulationStats().deathsByCause.cold).toBe(1);
      expect(deathEventMessage(sim)).toContain("froze to death");
    } finally {
      sim.dispose();
    }
  });

  it("keeps a seeded collapse path repeatable", () => {
    const snapshot = terminalCollapseSnapshot();
    const first = runCollapsePath(snapshot);
    const second = runCollapsePath(snapshot);

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(first.livingCitizens).toBe(0);
    expect(first.totalDeaths).toBe(2);
  });

  it("samples monthly population totals by life stage", () => {
    const setup = createHouseholdSim({ citizenCount: 3, capacity: 3 });
    try {
      const snapshot = setup.takeSnapshot().state;
      const sim = createSim({
        contentBundle: householdContent(3),
        autonomousJobs: false,
        defaultStockpile: false,
        snapshot: {
          ...snapshot,
          tick: TICKS_PER_MONTH - 1,
          runtime: {
            ...snapshot.runtime,
            citizenIdentities: snapshot.runtime.citizenIdentities.map((identity, index) => {
              const ageYears = index === 0 ? 1 : index === 1 ? 3 : 12;
              return {
                ...identity,
                ageYears,
                bornAt: TICKS_PER_MONTH - Math.trunc(ageYears * TICKS_PER_YEAR),
                lifeStage: index === 0 ? "child" : index === 1 ? "adult" : "elder",
              };
            }),
          },
        },
      });
      try {
        sim.tickOnce();

        expect(sim.getPopulationStats().samples.at(-1)).toMatchObject({
          monthIndex: 1,
          tick: TICKS_PER_MONTH,
          total: 3,
          children: 1,
          adults: 1,
          elders: 1,
        });
      } finally {
        sim.dispose();
      }
    } finally {
      setup.dispose();
    }
  });
});

function restoreBeforeOldAgeDeath() {
  const setup = createHouseholdSim({ citizenCount: 1, capacity: 1 });
  try {
    const snapshot = setup.takeSnapshot().state;
    return createSim({
      contentBundle: householdContent(1),
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: {
        ...snapshot,
        tick: 15 * TICKS_PER_YEAR - 1,
        runtime: {
          ...snapshot.runtime,
          citizenIdentities: snapshot.runtime.citizenIdentities.map((identity) => ({
            ...identity,
            ageYears: 15,
            bornAt: 0,
            lifespanYears: 15,
            lifeStage: "elder",
          })),
        },
      },
    });
  } finally {
    setup.dispose();
  }
}

function deathEventMessage(sim: Sim): string | undefined {
  return sim.getNotifications().find((event) => event.kind === "citizen-died")?.message;
}

function restoreBeforeTerminalStarvation() {
  const setup = createHouseholdSim({ citizenCount: 2, capacity: 2 });
  try {
    placeCottage(setup);
    assignHomes(setup);
    const snapshot = setup.takeSnapshot().state;
    return createSim({
      contentBundle: householdContent(2),
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: {
        ...snapshot,
        tick: QUARTER_TICKS - 1,
        runtime: {
          ...snapshot.runtime,
          citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) =>
            needs.citizenId === 1
              ? {
                  ...needs,
                  hunger: HUNGER_MAX,
                  starvationQuarters: TERMINAL_QUARTERS - 1,
                  coldQuarters: 0,
                }
              : needs,
          ),
        },
      },
    });
  } finally {
    setup.dispose();
  }
}

function restoreBeforeTerminalCold() {
  const setup = createHouseholdSim({ citizenCount: 1, capacity: 1 });
  try {
    const snapshot = setup.takeSnapshot().state;
    return createSim({
      contentBundle: householdContent(1),
      autonomousJobs: false,
      defaultStockpile: false,
      snapshot: {
        ...snapshot,
        tick: QUARTER_TICKS - 1,
        runtime: {
          ...snapshot.runtime,
          citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) => ({
            ...needs,
            hunger: 17,
            cold: FREEZING_THRESHOLD,
            starvationQuarters: 0,
            coldQuarters: TERMINAL_QUARTERS - 1,
          })),
        },
      },
    });
  } finally {
    setup.dispose();
  }
}

function terminalCollapseSnapshot(): ReturnType<Sim["takeSnapshot"]>["state"] {
  const setup = createHouseholdSim({ citizenCount: 2, capacity: 2 });
  try {
    const snapshot = setup.takeSnapshot().state;
    return {
      ...snapshot,
      tick: QUARTER_TICKS - 1,
      runtime: {
        ...snapshot.runtime,
        citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) => ({
          ...needs,
          hunger: HUNGER_MAX,
          cold: 0,
          starvationQuarters: TERMINAL_QUARTERS - 1,
          coldQuarters: 0,
        })),
      },
    };
  } finally {
    setup.dispose();
  }
}

function runCollapsePath(snapshot: ReturnType<Sim["takeSnapshot"]>["state"]): {
  readonly snapshotBytes: readonly number[];
  readonly livingCitizens: number;
  readonly totalDeaths: number;
} {
  const sim = createSim({
    contentBundle: householdContent(2),
    autonomousJobs: false,
    defaultStockpile: false,
    snapshot,
  });
  try {
    sim.tickOnce();
    return {
      snapshotBytes: Array.from(sim.takeSnapshot().bytes),
      livingCitizens: sim.getCitizens().filter((citizen) => citizen.lifeStage !== "dead").length,
      totalDeaths: sim.getPopulationStats().totalDeaths,
    };
  } finally {
    sim.dispose();
  }
}