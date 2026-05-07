import {
  createMainThreadSimRuntime,
  createWorkerSimRuntime,
  type InterpolatedPositionBuffer,
  type ScheduleCancel,
  type Scheduler,
  type SimRuntime,
  type SimRuntimeOptions,
  type SimRuntimeProjection,
  type SimRuntimeStats,
  type SimRuntimeStatsListener,
  type SimWorldProjection,
  type Speed,
  SPEEDS,
  type WorkerTelemetrySnapshot,
} from "../../engine/worker";
export type {
  BuildingPlacementInput,
  BuildingPlacementValidation,
  BuildingRotation,
  BuildingSnapshot,
} from "../buildings";

export { SPEEDS };
export type {
  InterpolatedPositionBuffer,
  ScheduleCancel,
  Scheduler,
  SimRuntime,
  SimRuntimeOptions,
  SimRuntimeProjection,
  SimRuntimeStats,
  SimRuntimeStatsListener,
  SimWorldProjection,
  Speed,
  WorkerTelemetrySnapshot,
};

export function createSimRuntime(options: SimRuntimeOptions = {}): SimRuntime {
  if (options.useWorker) return createWorkerSimRuntime(options);
  return createMainThreadSimRuntime(options);
}
