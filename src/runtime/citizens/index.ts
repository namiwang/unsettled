export {
  ageYearsAtTick,
  BASE_LIFESPAN_YEARS,
  bornAtForAge,
  CHILD_AGE_YEARS,
  ELDER_AGE_YEARS,
  ensureLifecycleMetadata,
  LIFESPAN_VARIANCE_YEARS,
  lifeStageAtTick,
  recomputeAge,
  rollLifespanYears,
} from "./aging";
export { BirthSystem, type BirthSystemOptions } from "./birth";
export { Carry, Home } from "./components";
export { HomeSystem, isNightTick, NIGHT_CYCLE_TICKS, NIGHT_TICKS } from "./home";
export { DEATH_CAUSES, type DeathCause, Identity, LIFE_STAGES, type LifeStage } from "./identity";
export { Movement, MOVEMENT_STATES, type MovementState } from "./movement";
export { MovementSystem, type MovementSystemOptions } from "./movement-system";
export {
  COLD_MAX,
  COLD_SHIVER_THRESHOLD,
  COLD_UPDATE_TICKS,
  FREEZING_THRESHOLD,
  HUNGER_DECAY_TICKS,
  HUNGER_MAX,
  HUNGRY_THRESHOLD,
  Needs,
  NeedsSystem,
  type NeedsSystemOptions,
  STARVING_THRESHOLD,
} from "./needs";
export {
  type CitizenNotification,
  type CitizenNotificationKind,
  NotificationCenter,
  type NotificationSeverity,
  type NotificationSnoozeSnapshot,
} from "./notifications";
export { Position } from "./position";
export { CitizenRegistry, createCitizenRegistry } from "./registry";
export {
  type CitizenRenderSnapshot,
  citizenSnapshotFromEntity,
  movementStateFromByte,
  movementStateToByte,
} from "./snapshot";
export { respawnCitizen, spawnCitizen, type SpawnedCitizen, spawnInitialCitizens } from "./spawn";
export { createStuckConfig, DEFAULT_STUCK_CONFIG, type StuckConfig } from "./stuck";
export {
  clampToolDurability,
  consumeToolUse,
  hasUsableTool,
  MAX_TOOL_DURABILITY,
  resolveToolStateForWork,
  type ToolFetchContext,
  type ToolWorkState,
  tryFetchFreshTool,
} from "./tools";
