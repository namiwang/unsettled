import { describe, expect, it } from "vitest";

import buildingsJson from "../../content/base/buildings.json";
import manifestJson from "../../content/base/manifest.json";
import resourcesJson from "../../content/base/resources.json";
import firstWinterJson from "../../content/scenarios/first-winter.json";
import type { BuildingDef, ContentBundle, ResourceDef } from "../../src/engine/content/schema";
import { createSim, type Sim } from "../../src/engine/ecs";
import {
  calendarFromTick,
  TICKS_PER_DAY,
  TICKS_PER_MONTH,
  TICKS_PER_YEAR,
} from "../../src/runtime/calendar";
import type { ScenarioManifest } from "../../src/runtime/scenario";
import { loadScenarioSnapshot } from "../../src/runtime/scenario";

const FIRST_WINTER = firstWinterJson as ScenarioManifest;
const BASE_CONTENT: ContentBundle = {
  contentVersion: manifestJson.contentVersion,
  resources: resourcesJson as unknown as ResourceDef[],
  buildings: buildingsJson as unknown as BuildingDef[],
  professions: [],
};
const PHASE_CHECKPOINT_MONTH = 16;
const PHASE_CHECKPOINT_TICK = (PHASE_CHECKPOINT_MONTH - 1) * TICKS_PER_MONTH;
// These CPU-bound smoke replays still run their full tick counts and duplicate
// determinism assertions, but need headroom when the full Vitest suite runs
// many simulation files in parallel on the default worker pool.
const SCENARIO_REPLAY_TIMEOUT_MS = 60_000;
const FIVE_YEAR_POPULATION_SMOKE_TIMEOUT_MS = 120_000;

describe("first winter scenario", () => {
  it("loads the scenario through the save decoder and migration runner", () => {
    const loaded = loadScenarioSnapshot(FIRST_WINTER, BASE_CONTENT);

    expect(loaded.manifest.id).toBe("scenario.first_winter");
    expect(loaded.snapshot.contentVersion).toBe("0.9.9");
    expect(calendarFromTick(loaded.snapshot.tick)).toMatchObject({
      year: 1,
      month: 4,
      season: "Summer",
    });
    expect(loaded.manifest.success?.surviveDays).toBe(
      (PHASE_CHECKPOINT_TICK - loaded.snapshot.tick) / TICKS_PER_DAY,
    );
    expect(loaded.manifest.success?.minimumLivingCitizens).toBe(5);
    expect(
      loaded.decoded.migrationSteps.map((step) => `${step.fromVersion}->${step.toVersion}`),
    ).toEqual(["3->4", "4->5", "5->6", "6->7", "7->8", "8->9", "9->10"]);
    expect(stockpileCount(loaded.snapshot.runtime.stockpiles, "resource.firewood")).toBeGreaterThan(
      0,
    );
    expect(loaded.manifest.requiredBuildings).toEqual(
      expect.arrayContaining([
        "building.timber_cottage",
        "building.woodcutter",
        "building.forager",
        "building.fisher",
        "building.forester",
        "building.crop_field",
        "building.granary",
      ]),
    );
    const buildingIds = new Set(BASE_CONTENT.buildings.map((building) => building.id));
    expect(
      loaded.manifest.requiredBuildings?.every((buildingId) => buildingIds.has(buildingId)),
    ).toBe(true);
  });

  it(
    "keeps the no-extra-housing replay stable through the lifecycle grace period",
    () => {
      const loaded = loadScenarioSnapshot(FIRST_WINTER, BASE_CONTENT);
      const first = runScenarioReplay(loaded.snapshot, undefined, PHASE_CHECKPOINT_TICK);
      const second = runScenarioReplay(loaded.snapshot, undefined, PHASE_CHECKPOINT_TICK);

      expect(second.snapshotBytes).toEqual(first.snapshotBytes);
      expect(first.yearTwoDayOneLivingCitizens).toBeGreaterThanOrEqual(5);
      expect(first.livingCitizens).toBeGreaterThanOrEqual(5);
      expect(first.endCalendar).toMatchObject({ year: 2, month: 4, dayOfMonth: 1 });
    },
    SCENARIO_REPLAY_TIMEOUT_MS,
  );

  it("keeps the deterministic winning replay stable from the loaded snapshot", () => {
    const loaded = loadScenarioSnapshot(FIRST_WINTER, BASE_CONTENT);
    const first = runScenarioReplay(loaded.snapshot, placeTwoCottages, PHASE_CHECKPOINT_TICK);
    const second = runScenarioReplay(loaded.snapshot, placeTwoCottages, PHASE_CHECKPOINT_TICK);

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(first.yearTwoDayOneLivingCitizens).toBeGreaterThanOrEqual(
      FIRST_WINTER.success?.minimumLivingCitizens ?? 5,
    );
    expect(first.livingCitizens).toBeGreaterThanOrEqual(
      FIRST_WINTER.success?.minimumLivingCitizens ?? 5,
    );
    expect(first.endCalendar).toMatchObject({ year: 2, month: 4, dayOfMonth: 1 });
  }, SCENARIO_REPLAY_TIMEOUT_MS);

  it("keeps the five-year population smoke stable and repeatable", () => {
    const loaded = loadScenarioSnapshot(FIRST_WINTER, BASE_CONTENT);
    const first = runScenarioReplay(loaded.snapshot, placeTwoCottages, 5 * TICKS_PER_YEAR);
    const second = runScenarioReplay(loaded.snapshot, placeTwoCottages, 5 * TICKS_PER_YEAR);

    expect(second.snapshotBytes).toEqual(first.snapshotBytes);
    expect(first.yearTwoDayOneLivingCitizens).toBeGreaterThanOrEqual(
      FIRST_WINTER.success?.minimumLivingCitizens ?? 5,
    );
    expect(first.livingCitizens).toBeGreaterThanOrEqual(
      FIRST_WINTER.success?.minimumLivingCitizens ?? 5,
    );
    expect(first.endCalendar).toMatchObject({ year: 6, month: 1, dayOfMonth: 1 });
  }, FIVE_YEAR_POPULATION_SMOKE_TIMEOUT_MS);
});

function runScenarioReplay(
  snapshot: ReturnType<typeof loadScenarioSnapshot>["snapshot"],
  setup: ((sim: Sim) => void) | undefined,
  targetTick: number,
): {
  readonly snapshotBytes: readonly number[];
  readonly livingCitizens: number;
  readonly yearTwoDayOneLivingCitizens: number;
  readonly endCalendar: ReturnType<typeof calendarFromTick>;
} {
  const sim = createSim({
    contentBundle: BASE_CONTENT,
    autonomousJobs: true,
    defaultStockpile: false,
    snapshot,
  });
  try {
    setup?.(sim);
    let yearTwoDayOneLivingCitizens = sim
      .getCitizens()
      .filter((citizen) => citizen.lifeStage !== "dead").length;
    while (sim.getTick() < targetTick) {
      sim.tickOnce();
      if (sim.getTick() === TICKS_PER_YEAR) {
        yearTwoDayOneLivingCitizens = sim
          .getCitizens()
          .filter((citizen) => citizen.lifeStage !== "dead").length;
      }
    }
    return {
      snapshotBytes: Array.from(sim.takeSnapshot().bytes),
      livingCitizens: sim.getCitizens().filter((citizen) => citizen.lifeStage !== "dead").length,
      yearTwoDayOneLivingCitizens,
      endCalendar: calendarFromTick(sim.getTick()),
    };
  } finally {
    sim.dispose();
  }
}

function placeTwoCottages(sim: Sim): void {
  const origin = sim.getCitizens()[0];
  expect(origin).toBeDefined();
  const first = placeBuilding(sim, "building.timber_cottage", (x) => x >= origin!.tileX);
  placeBuilding(
    sim,
    "building.timber_cottage",
    (x, y) => Math.abs(x - first.x) + Math.abs(y - first.y) >= 6,
  );
}

function placeBuilding(
  sim: Sim,
  defId: string,
  predicate: (x: number, y: number) => boolean = () => true,
): ReturnType<Sim["getBuildings"]>[number] {
  const citizen = sim.getCitizens()[0];
  expect(citizen).toBeDefined();
  for (let radius = 1; radius < 24; radius += 1) {
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = citizen!.tileX + offsetX;
        const y = citizen!.tileY + offsetY;
        if (!predicate(x, y)) continue;
        if (sim.commandPlaceBuilding({ defId, x, y, rotation: 0 })) {
          const placed = [...sim.getBuildings()].sort((left, right) => right.id - left.id)[0];
          expect(placed).toBeDefined();
          return placed!;
        }
      }
    }
  }
  throw new Error("no scenario site found for " + defId);
}

function stockpileCount(
  stockpiles: ReturnType<typeof loadScenarioSnapshot>["snapshot"]["runtime"]["stockpiles"],
  resourceId: string,
): number {
  return stockpiles.reduce(
    (sum, stockpile) =>
      sum +
      stockpile.slots.reduce(
        (slotSum, slot) => slotSum + (slot.resourceId === resourceId ? slot.count : 0),
        0,
      ),
    0,
  );
}
