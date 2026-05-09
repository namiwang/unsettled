import type { RawMaterialFlag } from "../content/schema";
import type { SimInput } from "../worker/protocol";
import type {
  SimRuntime,
  SimRuntimeProjection,
  SimRuntimeStats,
  WorkerTelemetrySnapshot,
} from "../worker/runtime";

export interface SessionInputRecord {
  readonly assignedTick: number;
  readonly order: number;
  readonly input: SimInput;
}

export interface SessionRecord {
  readonly version: 1;
  readonly seed: string;
  readonly contentVersion: string;
  readonly startedTick: number;
  readonly finalTick: number;
  readonly truncatedInputCount?: number;
  readonly inputs: readonly SessionInputRecord[];
}

export interface SessionRecorder {
  readonly seed: bigint;
  readonly contentVersion: string;
  recordInput(input: SimInput, assigned: Promise<{ readonly assignedTick: number }>): void;
  snapshot(finalTick: number): SessionRecord;
  clear(): void;
}

export function createSessionRecorder(options: {
  readonly seed: bigint;
  readonly contentVersion: string;
  readonly startedTick?: number;
}): SessionRecorder {
  let nextOrder = 0;
  const inputs: SessionInputRecord[] = [];
  const startedTick = options.startedTick ?? 0;
  return {
    seed: options.seed,
    contentVersion: options.contentVersion,
    recordInput(input, assigned): void {
      const order = nextOrder;
      nextOrder += 1;
      const recordedInput = cloneInput(input);
      void assigned.then(({ assignedTick }) => {
        inputs.push({ assignedTick, order, input: recordedInput });
        inputs.sort(compareSessionInputs);
      });
    },
    snapshot(finalTick): SessionRecord {
      return {
        version: 1,
        seed: options.seed.toString(),
        contentVersion: options.contentVersion,
        startedTick,
        finalTick,
        inputs: [...inputs].sort(compareSessionInputs),
      };
    },
    clear(): void {
      inputs.length = 0;
      nextOrder = 0;
    },
  };
}

export function wrapRuntimeWithSessionRecorder(
  runtime: SimRuntime,
  recorder: SessionRecorder,
): SimRuntime {
  const applyAndRecord = (input: SimInput): Promise<{ assignedTick: number }> => {
    const assigned = runtime.applyInput(input);
    recorder.recordInput(input, assigned);
    return assigned;
  };
  const projection: SimRuntimeProjection = {
    ...runtime.sim,
    commandEnqueueChop: (nodeId) => fireAndForget(applyAndRecord({ kind: "enqueueChop", nodeId })),
    commandEnqueueGather: (nodeId) =>
      fireAndForget(applyAndRecord({ kind: "enqueueGather", nodeId })),
    commandCreateStockpile: (input) =>
      fireAndForget(applyAndRecord({ kind: "createStockpile", zone: cloneStockpile(input) })),
    commandDeleteStockpile: (zoneId) =>
      fireAndForget(applyAndRecord({ kind: "deleteStockpile", zoneId })),
    commandSetStockpileFlags: (zoneId, acceptFlags) =>
      fireAndForget(
        applyAndRecord({
          kind: "setStockpileFlags",
          zoneId,
          acceptFlags: [...acceptFlags],
        }),
      ),
    commandPlaceBuilding: (input) =>
      fireAndForget(applyAndRecord({ kind: "placeBuilding", ...input })),
    commandDemolishBuilding: (buildingId) =>
      fireAndForget(applyAndRecord({ kind: "demolishBuilding", buildingId })),
    commandIgniteFire: (input) => fireAndForget(applyAndRecord({ kind: "igniteFire", ...input })),
    commandTriggerTornado: (input = {}) =>
      fireAndForget(applyAndRecord({ kind: "triggerTornado", ...input })),
    commandTriggerFlood: (input = {}) =>
      fireAndForget(applyAndRecord({ kind: "triggerFlood", ...input })),
    commandTriggerOutbreak: (input = {}) =>
      fireAndForget(applyAndRecord({ kind: "triggerOutbreak", ...input })),
    commandSetQuarantine: (active) =>
      fireAndForget(applyAndRecord({ kind: "setQuarantine", active })),
    commandSetBuildingWorkers: (buildingId, workers) =>
      fireAndForget(applyAndRecord({ kind: "setBuildingWorkers", buildingId, workers })),
    commandSnoozeWarning: (warningKind) =>
      fireAndForget(applyAndRecord({ kind: "snoozeWarning", warningKind })),
    commandGoto: (citizenId, target) =>
      fireAndForget(applyAndRecord({ kind: "goto", citizenIds: [citizenId], target })),
    commandGotoMany: (citizenIds, target) => {
      if (citizenIds.length === 0) return 0;
      void applyAndRecord({ kind: "goto", citizenIds: [...citizenIds], target }).catch(
        () => undefined,
      );
      return citizenIds.length;
    },
    commandSetProfessionQuota: (professionId, target) =>
      fireAndForget(applyAndRecord({ kind: "setProfessionQuota", professionId, target })),
    commandTrade: (input) => fireAndForget(applyAndRecord({ kind: "trade", ...input })),
    commandSetResourceLimit: (resourceId, cap) =>
      fireAndForget(applyAndRecord({ kind: "setResourceLimit", resourceId, cap })),
  };
  return {
    ...runtime,
    applyInput: applyAndRecord,
    get sim(): SimRuntimeProjection {
      return projection;
    },
  };
}

export function createReadOnlyRuntime(runtime: SimRuntime): SimRuntime {
  const projection: SimRuntimeProjection = {
    ...runtime.sim,
    commandEnqueueChop: () => false,
    commandEnqueueGather: () => false,
    commandCreateStockpile: () => false,
    commandDeleteStockpile: () => false,
    commandSetStockpileFlags: () => false,
    commandPlaceBuilding: () => false,
    commandDemolishBuilding: () => false,
    commandIgniteFire: () => false,
    commandTriggerTornado: () => false,
    commandTriggerFlood: () => false,
    commandTriggerOutbreak: () => false,
    commandSetQuarantine: () => false,
    commandSetBuildingWorkers: () => false,
    commandSnoozeWarning: () => false,
    commandGoto: () => false,
    commandGotoMany: () => 0,
    commandSetProfessionQuota: () => false,
    commandTrade: () => false,
    commandSetResourceLimit: () => false,
  };
  return {
    ...runtime,
    applyInput: () => Promise.reject(new Error("session mode is read-only")),
    get sim(): SimRuntimeProjection {
      return projection;
    },
  };
}

export function compareSessionInputs(left: SessionInputRecord, right: SessionInputRecord): number {
  return left.assignedTick - right.assignedTick || left.order - right.order;
}

function cloneInput(input: SimInput): SimInput {
  return JSON.parse(JSON.stringify(input)) as SimInput;
}

function cloneStockpile(input: {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly acceptFlags?: readonly RawMaterialFlag[] | undefined;
}): {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly acceptFlags?: readonly RawMaterialFlag[] | undefined;
} {
  return {
    x: input.x,
    y: input.y,
    w: input.w,
    h: input.h,
    ...(input.acceptFlags ? { acceptFlags: [...input.acceptFlags] } : {}),
  };
}

function fireAndForget(promise: Promise<unknown>): boolean {
  void promise.catch(() => undefined);
  return true;
}

export type SessionRecorderRuntimeSnapshot = SimRuntimeStats;
export type SessionRecorderWorkerTelemetry = WorkerTelemetrySnapshot;
