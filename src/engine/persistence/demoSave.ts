import type { BuildingSnapshot } from "../../runtime/buildings";
import type { ContentBundle } from "../content/schema";
import { createSim } from "../ecs";
import type { SnapshotState } from "../snapshot";
import { deserializeSnapshotSave } from "./deserialize";
import { serializeSnapshot } from "./serialize";

const DEMO_SEED = 230231n;
const DEMO_BUILDINGS = [
  "building.timber_cottage",
  "building.timber_cottage",
  "building.granary",
  "building.woodcutter",
  "building.forager",
  "building.market",
] as const;

export function loadDemoSaveSnapshot(
  contentBundle: ContentBundle,
  contentVersion: string,
): SnapshotState {
  const sim = createSim({
    seed: DEMO_SEED,
    contentBundle,
    contentVersion: `base@${contentVersion}`,
    width: 64,
    height: 64,
    citizenCount: 12,
    autonomousJobs: false,
    defaultStockpile: true,
  });
  try {
    placeDemoBuildings(sim);
    for (let tick = 0; tick < 360; tick += 1) sim.tickOnce();
    const snapshot = sim.takeSnapshot().state;
    const buildings = snapshot.runtime.buildings as readonly BuildingSnapshot[];
    const demoState: SnapshotState = {
      ...snapshot,
      runtime: {
        ...snapshot.runtime,
        buildings: buildings.map((building) => ({
          ...building,
          state: "built",
          progress: 100,
          laborDone: building.laborRequired,
          buildCost: building.buildCost.map((line) => ({ ...line, delivered: line.required })),
          reservations: [],
          fuelOnHand: Math.min(8, building.fuelCapacity),
        })),
        notifications: [
          {
            id: 1,
            kind: "season-change",
            eventKind: "system",
            warningKind: null,
            severity: "info",
            citizenId: null,
            buildingId: null,
            tileX: null,
            tileY: null,
            tick: snapshot.tick,
            message: "Demo settlement loaded",
          },
          ...snapshot.runtime.notifications,
        ],
      },
    };
    const bytes = serializeSnapshot(demoState, {
      engineVersion: typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "0.23.10",
    });
    return deserializeSnapshotSave(bytes).snapshot;
  } finally {
    sim.dispose();
  }
}

interface DemoSim {
  commandPlaceBuilding(input: {
    readonly defId: string;
    readonly x: number;
    readonly y: number;
    readonly rotation: number;
  }): boolean;
}

function placeDemoBuildings(sim: DemoSim): void {
  for (const defId of DEMO_BUILDINGS) {
    let placed = false;
    for (let y = 18; y < 46 && !placed; y += 1) {
      for (let x = 18; x < 46 && !placed; x += 1) {
        placed = sim.commandPlaceBuilding({ defId, x, y, rotation: 0 });
      }
    }
  }
}
