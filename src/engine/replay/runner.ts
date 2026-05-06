import { createSim } from "../ecs";
import type { SnapshotState } from "../snapshot";
import type { ReplayFixture, ReplayInput } from "./format";
import { ENGINE_VERSION } from "./version";

export interface ReplayResult {
  /** xxhash64 hex digest of the snapshot bytes after `ticks` ticks */
  hash: string;
  /** number of ticks actually executed by the runner */
  ticks: number;
  /** decoded snapshot state at end of run */
  snapshot: SnapshotState;
  /** byte payload of the snapshot used to compute `hash` */
  bytes: Uint8Array;
}

export interface RunReplayOptions {
  /** if true (default), throws when fixture.engineVersion ≠ runtime ENGINE_VERSION */
  strictEngineVersion?: boolean;
}

export class ReplayEngineMismatchError extends Error {
  constructor(
    readonly fixtureVersion: string,
    readonly runtimeVersion: string,
  ) {
    super(
      `replay engineVersion mismatch: fixture wants "${fixtureVersion}", runtime is "${runtimeVersion}"`,
    );
    this.name = "ReplayEngineMismatchError";
  }
}

/**
 * Build a sim from `(seed, contentVersion)`, apply inputs at their
 * `atTick`, run to `expected.ticks`, and return the snapshot + hash. The
 * runner does not consult `expected.hash` — pass the result to the
 * harness to assert.
 */
export function runReplay(
  fixture: ReplayFixture,
  options: RunReplayOptions = {},
): ReplayResult {
  if (options.strictEngineVersion !== false && fixture.engineVersion !== ENGINE_VERSION) {
    throw new ReplayEngineMismatchError(fixture.engineVersion, ENGINE_VERSION);
  }

  const seed = BigInt(fixture.seed);
  const sim = createSim({ seed, contentVersion: fixture.contentVersion });
  try {
    const inputs = sortInputsByTick(fixture.inputs);
    const targetTicks = fixture.expected.ticks;
    let inputIdx = 0;

    while (sim.getTick() < targetTicks) {
      while (inputIdx < inputs.length && inputs[inputIdx]!.atTick === sim.getTick()) {
        // phase 1.2 has no input-driven sim mutations; this is the slot
        // for phase 2+ to dispatch (build, place, hire, etc.).
        inputIdx += 1;
      }
      sim.tickOnce();
    }

    const snap = sim.takeSnapshot();
    return {
      hash: snap.hash,
      ticks: targetTicks,
      snapshot: snap.state,
      bytes: snap.bytes,
    };
  } finally {
    sim.dispose();
  }
}

function sortInputsByTick(inputs: readonly ReplayInput[]): ReplayInput[] {
  return [...inputs].sort((a, b) => {
    if (a.atTick !== b.atTick) return a.atTick - b.atTick;
    // stable secondary order so ties are deterministic across JS engines
    return a.kind.localeCompare(b.kind);
  });
}
