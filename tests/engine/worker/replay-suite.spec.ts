import { describe, expect, it } from "vitest";

import { createSim, type Sim } from "../../../src/engine/ecs";
import { SimClient } from "../../../src/engine/worker";
import { LoopbackWorker, TEST_CONTENT_BUNDLE } from "./helpers";

const CONTENT_VERSION = "base@0.0.0";
const DEFAULT_WORKER_REPLAY_TIMEOUT_MS = 40_000;
const AGENT_WALK_REPLAY_TIMEOUT_MS = 120_000;

interface ReplayScenario {
  readonly name: string;
  readonly seed: bigint;
  readonly width: number;
  readonly height: number;
  readonly citizenCount: number;
  readonly ticks: number;
  readonly applyCommands?: (driver: ReplayDriver) => Promise<void> | void;
}

interface ReplayDriver {
  getCitizens(): readonly { readonly id: number; readonly tileX: number; readonly tileY: number }[];
  goto(
    citizenId: number,
    target: { readonly x: number; readonly y: number },
  ): Promise<unknown> | void;
}

const SCENARIOS: readonly ReplayScenario[] = [
  {
    name: "empty-world",
    seed: 42n,
    width: 16,
    height: 16,
    citizenCount: 0,
    ticks: 120,
  },
  {
    name: "agent-walk-100",
    seed: 123n,
    width: 64,
    height: 64,
    citizenCount: 100,
    ticks: 120,
    applyCommands: async (driver) => {
      for (const citizen of driver.getCitizens()) {
        await driver.goto(citizen.id, {
          x: Math.min(63, citizen.tileX + 6),
          y: citizen.tileY,
        });
      }
    },
  },
];

describe("replay-worker smoke parity", () => {
  for (const scenario of SCENARIOS) {
    it(
      `matches main-thread snapshot bytes for ${scenario.name} across three runs`,
      async () => {
        for (let run = 0; run < 3; run++) {
          const main = await runMainScenario(scenario);
          const worker = await runWorkerScenario(scenario);
          expect(Array.from(worker)).toEqual(Array.from(main));
        }
      },
      scenario.name === "agent-walk-100"
        ? AGENT_WALK_REPLAY_TIMEOUT_MS
        : DEFAULT_WORKER_REPLAY_TIMEOUT_MS,
    );
  }
});

async function runMainScenario(scenario: ReplayScenario): Promise<Uint8Array> {
  const sim = createScenarioSim(scenario);
  await scenario.applyCommands?.({
    getCitizens: () => sim.getCitizens(),
    goto: (citizenId, target) => {
      sim.commandGoto(citizenId, target);
    },
  });
  for (let tick = 0; tick < scenario.ticks; tick++) sim.tickOnce();
  const bytes = sim.takeSnapshot().bytes;
  sim.dispose();
  return bytes;
}

async function runWorkerScenario(scenario: ReplayScenario): Promise<Uint8Array> {
  const worker = new LoopbackWorker();
  const client = new SimClient({ worker, now: () => 0 });
  await client.init({
    seed: scenario.seed,
    contentBundle: TEST_CONTENT_BUNDLE,
    contentVersion: CONTENT_VERSION,
    width: scenario.width,
    height: scenario.height,
    citizenCount: scenario.citizenCount,
  });
  await scenario.applyCommands?.({
    getCitizens: () => client.getProjection().getCitizens(),
    goto: (citizenId, target) =>
      client.applyInput({ kind: "goto", citizenIds: [citizenId], target }),
  });
  for (let tick = 0; tick < scenario.ticks; tick++) await client.stepOne();
  const snapshot = await client.requestSnapshot();
  client.dispose();
  return snapshot.bytes;
}

function createScenarioSim(scenario: ReplayScenario): Sim {
  return createSim({
    seed: scenario.seed,
    contentVersion: CONTENT_VERSION,
    width: scenario.width,
    height: scenario.height,
    citizenCount: scenario.citizenCount,
  });
}
