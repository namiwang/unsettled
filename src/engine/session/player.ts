import { createSim, type Sim, type SimOptions } from "../ecs";
import { encodeSnapshot, type SimSnapshot, type SnapshotState } from "../snapshot";
import type { SessionInputRecord, SessionRecord } from "./recorder";

export type SessionMode = "play" | "session";

export interface SessionPlayer {
  readonly mode: SessionMode;
  readonly durationTicks: number;
  currentTick(): number;
  advance(deltaTicks: number): SimSnapshot;
  playToEnd(): SimSnapshot;
  seek(targetTick: number): SimSnapshot;
  currentSnapshot(): SimSnapshot;
  canApplyInput(): false;
}

export interface SessionPlayerOptions {
  readonly record: SessionRecord;
  readonly simOptions?: Omit<SimOptions, "seed" | "contentVersion" | "snapshot">;
  readonly checkpointIntervalTicks?: number;
}

interface Checkpoint {
  readonly tick: number;
  readonly state: SnapshotState;
  readonly nextInputIndex: number;
}

const DEFAULT_CHECKPOINT_INTERVAL_TICKS = 60 * 4 * 60;

export function createSessionPlayer(options: SessionPlayerOptions): SessionPlayer {
  const record = normalizeRecord(options.record);
  const checkpointIntervalTicks =
    options.checkpointIntervalTicks ?? DEFAULT_CHECKPOINT_INTERVAL_TICKS;
  const checkpoints: Checkpoint[] = [];
  let sim = createReplaySim(record, options.simOptions);
  let nextInputIndex = 0;

  const rememberCheckpoint = () => {
    const tick = sim.getTick();
    const last = checkpoints[checkpoints.length - 1];
    if (last && last.tick === tick) return;
    if (tick !== 0 && tick % checkpointIntervalTicks !== 0 && tick !== record.finalTick) return;
    checkpoints.push({ tick, state: sim.takeSnapshot().state, nextInputIndex });
  };

  const advanceTo = (targetTick: number): SimSnapshot => {
    const clampedTarget = clampTick(targetTick, record.finalTick);
    if (clampedTarget < sim.getTick()) {
      restoreNearestCheckpoint(clampedTarget);
    }
    while (sim.getTick() < clampedTarget) {
      const nextTick = (sim.getTick() + 1) >>> 0;
      while (
        nextInputIndex < record.inputs.length &&
        (record.inputs[nextInputIndex]?.assignedTick ?? Number.POSITIVE_INFINITY) <= nextTick
      ) {
        const next = record.inputs[nextInputIndex];
        if (next) sim.applyCommand(next.input);
        nextInputIndex += 1;
      }
      sim.tickOnce();
      rememberCheckpoint();
    }
    return sim.takeSnapshot();
  };

  const restoreNearestCheckpoint = (targetTick: number) => {
    const checkpoint =
      [...checkpoints].reverse().find((candidate) => candidate.tick <= targetTick) ?? null;
    sim.dispose();
    if (!checkpoint) {
      sim = createReplaySim(record, options.simOptions);
      nextInputIndex = 0;
      return;
    }
    sim = createReplaySim(record, options.simOptions, checkpoint.state);
    nextInputIndex = checkpoint.nextInputIndex;
  };

  return {
    mode: "session",
    durationTicks: record.finalTick,
    currentTick: () => sim.getTick(),
    advance: (deltaTicks) => advanceTo(sim.getTick() + Math.max(0, Math.trunc(deltaTicks))),
    playToEnd: () => advanceTo(record.finalTick),
    seek: advanceTo,
    currentSnapshot: () => sim.takeSnapshot(),
    canApplyInput: () => false,
  };
}

export function replaySessionToSnapshotBytes(options: SessionPlayerOptions): Uint8Array {
  return createSessionPlayer(options).playToEnd().bytes;
}

export function snapshotBytesEqual(left: SimSnapshot, right: SimSnapshot): boolean {
  if (left.bytes.byteLength !== right.bytes.byteLength) return false;
  for (let index = 0; index < left.bytes.byteLength; index += 1) {
    if (left.bytes[index] !== right.bytes[index]) return false;
  }
  return true;
}

function createReplaySim(
  record: SessionRecord,
  simOptions: SessionPlayerOptions["simOptions"],
  snapshot?: SnapshotState,
): Sim {
  return createSim({
    ...(simOptions ?? {}),
    seed: BigInt(record.seed),
    contentVersion: record.contentVersion,
    ...(snapshot ? { snapshot } : {}),
  });
}

function normalizeRecord(record: SessionRecord): SessionRecord {
  return {
    ...record,
    inputs: [...record.inputs].sort(compareInputs),
  };
}

function compareInputs(left: SessionInputRecord, right: SessionInputRecord): number {
  return left.assignedTick - right.assignedTick || left.order - right.order;
}

function clampTick(targetTick: number, finalTick: number): number {
  if (!Number.isFinite(targetTick)) return 0;
  return Math.max(0, Math.min(finalTick, Math.trunc(targetTick)));
}

export function encodeSessionSnapshot(snapshot: SimSnapshot): Uint8Array {
  return encodeSnapshot(snapshot.state);
}
