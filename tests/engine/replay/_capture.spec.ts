/**
 * Run-once helper to (re)capture the `empty-world` replay fixture's hash.
 * Skipped by default — set `WRITE_REPLAY_FIXTURE=1` to regenerate. The
 * companion `harness.spec.ts` asserts the captured hash on every run.
 *
 *     WRITE_REPLAY_FIXTURE=1 pnpm test -- tests/engine/replay/_capture
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, it } from "vitest";

import { createSim } from "../../../src/engine/ecs/createSim";
import { ENGINE_VERSION } from "../../../src/engine/replay/version";

// vitest is invoked from `app/`, so cwd-relative paths resolve correctly.
const FIXTURE_PATH = resolve(process.cwd(), "tests/fixtures/replay/empty-world.json");
const SEED = 42n;
const CONTENT_VERSION = "base@0.0.0";
const TICKS = 100;

describe.skipIf(!process.env.WRITE_REPLAY_FIXTURE)("(meta) capture replay fixture", () => {
  it("writes empty-world.json", () => {
    const sim = createSim({ seed: SEED, contentVersion: CONTENT_VERSION });
    for (let i = 0; i < TICKS; i++) sim.tickOnce();
    const snap = sim.takeSnapshot();
    sim.dispose();

    const fixture = {
      seed: SEED.toString(),
      engineVersion: ENGINE_VERSION,
      contentVersion: CONTENT_VERSION,
      startedAt: 0,
      inputs: [],
      expected: { ticks: TICKS, hash: snap.hash },
    };

    writeFileSync(FIXTURE_PATH, JSON.stringify(fixture, null, 2) + "\n");
  });
});
