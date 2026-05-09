import { Either, ParseResult, Schema } from "effect";

import type { CalendarSnapshot } from "../../runtime/calendar";
import type { CitizenNotification, CitizenRenderSnapshot } from "../../runtime/citizens";
import type { FireSnapshot } from "../../runtime/disasters/fire";
import type { FloodStatusSnapshot, FloodTileSnapshot } from "../../runtime/disasters/flood";
import type { TornadoDamageReportSnapshot } from "../../runtime/disasters/tornado";
import type { ResourceLimitStatusSnapshot } from "../../runtime/economy";
import type { HouseholdSnapshot } from "../../runtime/households";
import type { LooseItemSnapshot } from "../../runtime/items";
import type { JobSnapshot } from "../../runtime/jobs";
import type { PathfindingDiagnostics } from "../../runtime/pathfinding";
import type { GraphStatsSnapshot, PopulationStatsSnapshot } from "../../runtime/stats";
import type { CropUnlockSnapshot, TradeStateSnapshot } from "../../runtime/trade";
import type {
  EnvironmentSnapshot,
  FishStockSnapshot,
  ResourceNodeSnapshot,
} from "../../runtime/world";
import type { StockpileZoneSnapshot } from "../../runtime/zones";
import { type ContentBundle, ContentBundleSchema, RawMaterialFlagSchema } from "../content/schema";

export const MAX_AGENTS = 2500;
export const MAX_WORKER_POSITION_BUFFERS = 4;

const PARSE_OPTIONS = {
  errors: "all",
  onExcessProperty: "error",
} as const;

const U32Schema = Schema.Number.pipe(
  Schema.int(),
  Schema.nonNegative(),
  Schema.lessThanOrEqualTo(0xffffffff),
);
const U16Schema = Schema.Number.pipe(
  Schema.int(),
  Schema.nonNegative(),
  Schema.lessThanOrEqualTo(0xffff),
);
const RotationSchema = Schema.Literal(0, 90, 180, 270);
const U8Schema = Schema.Number.pipe(
  Schema.int(),
  Schema.nonNegative(),
  Schema.lessThanOrEqualTo(0xff),
);
const SignedTickSchema = Schema.Number.pipe(Schema.int());
const NonNegativeNumberSchema = Schema.Number.pipe(Schema.nonNegative());
const WarningKindSchema = Schema.Literal(
  "low-food",
  "low-fuel",
  "homeless",
  "idle-workers",
  "blocked-storage",
  "no-fuel",
  "housing-full",
  "no-herbs",
);
const SpeedSchema = Schema.Literal(1, 2, 4, 8);
const Float32ArraySchema = Schema.declare(
  (value): value is Float32Array<ArrayBufferLike> => value instanceof Float32Array,
);

const FishStockSnapshotSchema = Schema.Struct({
  id: U32Schema,
  stock: U8Schema,
  maxStock: U8Schema,
  tileCount: U32Schema,
  originX: U16Schema,
  originY: U16Schema,
});

const TerrainChunkDeltaSchema = Schema.Struct({
  id: U32Schema,
  chunkX: U32Schema,
  chunkY: U32Schema,
  minX: U32Schema,
  minY: U32Schema,
  maxX: U32Schema,
  maxY: U32Schema,
  cells: Schema.Uint8ArrayFromSelf,
});

export const TileCoordSchema = Schema.Struct({
  x: U32Schema,
  y: U32Schema,
});

const GotoInputSchema = Schema.Struct({
  kind: Schema.Literal("goto"),
  citizenIds: Schema.Array(U32Schema),
  target: TileCoordSchema,
});
const EnqueueChopInputSchema = Schema.Struct({
  kind: Schema.Literal("enqueueChop"),
  nodeId: U32Schema,
});
const EnqueueGatherInputSchema = Schema.Struct({
  kind: Schema.Literal("enqueueGather"),
  nodeId: U32Schema,
});
const StockpileCreateInputSchema = Schema.Struct({
  x: U32Schema,
  y: U32Schema,
  w: U16Schema,
  h: U16Schema,
  acceptFlags: Schema.optional(Schema.Array(RawMaterialFlagSchema)),
});
const CreateStockpileInputSchema = Schema.Struct({
  kind: Schema.Literal("createStockpile"),
  zone: StockpileCreateInputSchema,
});
const DeleteStockpileInputSchema = Schema.Struct({
  kind: Schema.Literal("deleteStockpile"),
  zoneId: U32Schema,
});
const SetStockpileFlagsInputSchema = Schema.Struct({
  kind: Schema.Literal("setStockpileFlags"),
  zoneId: U32Schema,
  acceptFlags: Schema.Array(RawMaterialFlagSchema),
});
const PlaceBuildingInputSchema = Schema.Struct({
  kind: Schema.Literal("placeBuilding"),
  defId: Schema.String,
  x: U32Schema,
  y: U32Schema,
  rotation: RotationSchema,
});
const DemolishBuildingInputSchema = Schema.Struct({
  kind: Schema.Literal("demolishBuilding"),
  buildingId: U32Schema,
});
const SetBuildingWorkersInputSchema = Schema.Struct({
  kind: Schema.Literal("setBuildingWorkers"),
  buildingId: U32Schema,
  workers: U8Schema,
});
const SnoozeWarningInputSchema = Schema.Struct({
  kind: Schema.Literal("snoozeWarning"),
  warningKind: WarningKindSchema,
});
const SetProfessionQuotaInputSchema = Schema.Struct({
  kind: Schema.Literal("setProfessionQuota"),
  professionId: Schema.String,
  target: U8Schema,
});
const TradeInputSchema = Schema.Struct({
  kind: Schema.Literal("trade"),
  merchantId: U32Schema,
  goodId: Schema.String,
});
const SetResourceLimitInputSchema = Schema.Struct({
  kind: Schema.Literal("setResourceLimit"),
  resourceId: Schema.String,
  cap: Schema.NullOr(U32Schema),
});
const FireIgnitionCauseSchema = Schema.Literal("lightning", "hearth", "spread", "test");
const IgniteFireInputSchema = Schema.Struct({
  kind: Schema.Literal("igniteFire"),
  tileX: U16Schema,
  tileY: U16Schema,
  intensity: Schema.optional(U8Schema),
  cause: Schema.optional(FireIgnitionCauseSchema),
});
const TriggerOutbreakInputSchema = Schema.Struct({
  kind: Schema.Literal("triggerOutbreak"),
  citizenId: Schema.optional(U32Schema),
  targetTick: Schema.optional(U32Schema),
});
const TriggerTornadoInputSchema = Schema.Struct({
  kind: Schema.Literal("triggerTornado"),
  startX: Schema.optional(U16Schema),
  startY: Schema.optional(U16Schema),
  endX: Schema.optional(U16Schema),
  endY: Schema.optional(U16Schema),
  width: Schema.optional(U8Schema),
  severity: Schema.optional(U8Schema),
  targetTick: Schema.optional(U32Schema),
});
const TriggerFloodInputSchema = Schema.Struct({
  kind: Schema.Literal("triggerFlood"),
  durationDays: Schema.optional(U8Schema),
  minX: Schema.optional(U16Schema),
  minY: Schema.optional(U16Schema),
  maxX: Schema.optional(U16Schema),
  maxY: Schema.optional(U16Schema),
});
const SetQuarantineInputSchema = Schema.Struct({
  kind: Schema.Literal("setQuarantine"),
  active: Schema.Boolean,
});

export const SimInputSchema = Schema.Union(
  GotoInputSchema,
  EnqueueChopInputSchema,
  EnqueueGatherInputSchema,
  CreateStockpileInputSchema,
  DeleteStockpileInputSchema,
  SetStockpileFlagsInputSchema,
  PlaceBuildingInputSchema,
  DemolishBuildingInputSchema,
  SetBuildingWorkersInputSchema,
  SnoozeWarningInputSchema,
  SetProfessionQuotaInputSchema,
  TradeInputSchema,
  SetResourceLimitInputSchema,
  IgniteFireInputSchema,
  TriggerTornadoInputSchema,
  TriggerFloodInputSchema,
  TriggerOutbreakInputSchema,
  SetQuarantineInputSchema,
);
export type SimInput = typeof SimInputSchema.Type;

const BaseMessageSchema = {
  msgId: U32Schema,
} as const;

const InitMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("init"),
  seed: Schema.BigIntFromSelf.pipe(Schema.nonNegativeBigInt()),
  contentBundle: ContentBundleSchema,
  contentVersion: Schema.optional(Schema.String),
  fixtureName: Schema.optional(Schema.String),
  width: Schema.optional(U32Schema),
  height: Schema.optional(U32Schema),
  citizenCount: Schema.optional(U32Schema),
  snapshotBytes: Schema.optional(Schema.Uint8ArrayFromSelf),
});

const PauseMessageSchema = Schema.Struct({ ...BaseMessageSchema, type: Schema.Literal("pause") });
const ResumeMessageSchema = Schema.Struct({ ...BaseMessageSchema, type: Schema.Literal("resume") });
const StepOneMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("stepOne"),
});
const SetSpeedMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("setSpeed"),
  multiplier: SpeedSchema,
});
const ApplyInputMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("applyInput"),
  input: SimInputSchema,
});
const RequestSnapshotMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("requestSnapshot"),
});
const ReturnBufferMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("returnBuffer"),
  buffer: Float32ArraySchema,
});
const TerminateMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("terminate"),
});

export const MainToWorkerSchema = Schema.Union(
  InitMessageSchema,
  PauseMessageSchema,
  ResumeMessageSchema,
  StepOneMessageSchema,
  SetSpeedMessageSchema,
  ApplyInputMessageSchema,
  RequestSnapshotMessageSchema,
  ReturnBufferMessageSchema,
  TerminateMessageSchema,
);
export type MainToWorker = typeof MainToWorkerSchema.Type;

const WorkerWorldSchema = Schema.Struct({
  seed: Schema.BigIntFromSelf.pipe(Schema.nonNegativeBigInt()),
  width: U32Schema,
  height: U32Schema,
  terrain: Schema.Uint8ArrayFromSelf,
  biomeClimateBands: Schema.Uint8ArrayFromSelf,
  biomeFertility: Schema.Uint8ArrayFromSelf,
  biomeFauna: Schema.Uint8ArrayFromSelf,
  fishStocks: Schema.optionalWith(Schema.Array(FishStockSnapshotSchema), { default: () => [] }),
  cost: Schema.Uint8ArrayFromSelf,
});

const SeasonSchema = Schema.Literal("Spring", "Summer", "Autumn", "Winter");
const WeatherEventKindSchema = Schema.Literal("storm", "drought", "hail");
const LifeStageSchema = Schema.Literal("child", "adult", "elder", "dead");
const DeathCauseSchema = Schema.Literal("oldAge", "cold", "starvation", "sickness", "accident");
const HealthDriverSchema = Schema.Struct({
  kind: Schema.Literal("food", "warmth", "age", "sickness", "treatment", "clamp"),
  label: Schema.String,
  value: Schema.Number.pipe(
    Schema.int(),
    Schema.greaterThanOrEqualTo(-10),
    Schema.lessThanOrEqualTo(10),
  ),
});
const HappinessDriverSchema = Schema.Struct({
  kind: Schema.Literal(
    "food_variety",
    "housing",
    "services_health",
    "services_education",
    "services_worship",
    "grief",
  ),
  label: Schema.String,
  value: Schema.Number.pipe(
    Schema.int(),
    Schema.greaterThanOrEqualTo(-10),
    Schema.lessThanOrEqualTo(10),
  ),
});

const CalendarSnapshotSchema = Schema.Struct({
  year: U32Schema,
  month: U8Schema,
  week: U8Schema,
  day: U8Schema,
  dayOfMonth: U8Schema,
  dayOfYear: U16Schema,
  hour: U8Schema,
  season: SeasonSchema,
});

const EnvironmentSnapshotSchema = Schema.Struct({
  temperatureC: Schema.Number,
  tileHeatC: Schema.Number,
  coldWarningEmitted: Schema.Boolean,
});

const CitizenSnapshotSchema = Schema.Struct({
  id: U32Schema,
  name: Schema.String,
  ageYears: NonNegativeNumberSchema,
  lifeStage: LifeStageSchema,
  professionId: Schema.NullOr(Schema.String),
  partnerId: Schema.NullOr(U32Schema),
  householdId: Schema.NullOr(U32Schema),
  parentIds: Schema.NullOr(Schema.Tuple(U32Schema, U32Schema)),
  bornAt: Schema.NullOr(SignedTickSchema),
  lifespanYears: Schema.NullOr(U8Schema),
  deceasedAt: Schema.NullOr(U32Schema),
  deathCause: Schema.NullOr(DeathCauseSchema),
  corpseUntil: Schema.NullOr(U32Schema),
  pregnant: Schema.Boolean,
  gestationStart: Schema.NullOr(U32Schema),
  lastBirth: Schema.NullOr(U32Schema),
  followCitizenId: Schema.NullOr(U32Schema),
  toolDurability: U8Schema,
  clothingDurability: Schema.optionalWith(U8Schema, { default: () => 48 }),
  schoolAttendanceDays: Schema.optionalWith(U32Schema, { default: () => 0 }),
  schoolEligibleDays: Schema.optionalWith(U32Schema, { default: () => 0 }),
  educated: Schema.optionalWith(Schema.Boolean, { default: () => false }),
  tileX: U16Schema,
  tileY: U16Schema,
  prevTileX: U16Schema,
  prevTileY: U16Schema,
  state: U8Schema,
  facing: U8Schema,
  pathStep: U16Schema,
  targetTileX: U16Schema,
  targetTileY: U16Schema,
  stuckCount: U8Schema,
  ticksAtLastTile: U8Schema,
  path: Schema.Uint8ArrayFromSelf,
  hunger: U8Schema,
  cold: U8Schema,
  hungerAccumulator: U8Schema,
  starvationQuarters: U8Schema,
  coldQuarters: U8Schema,
  health: U8Schema,
  healthDrivers: Schema.Array(HealthDriverSchema),
  sick: Schema.Boolean,
  sickStart: Schema.NullOr(U32Schema),
  sickDurationTicks: U32Schema,
  treatedAt: Schema.NullOr(U32Schema),
  treatmentsReceived: U8Schema,
  happiness: Schema.optionalWith(U8Schema, { default: () => 7 }),
  happinessDrivers: Schema.optionalWith(Schema.Array(HappinessDriverSchema), { default: () => [] }),
  spiritualSatisfaction: Schema.optionalWith(U8Schema, { default: () => 0 }),
  carryResourceId: Schema.NullOr(Schema.String),
  carryCount: U8Schema,
  currentJobId: Schema.NullOr(U32Schema),
  homeId: Schema.NullOr(U32Schema),
  atHome: Schema.Boolean,
});

const ResourceNodeSnapshotSchema = Schema.Struct({
  id: U32Schema,
  kind: Schema.Literal("tree", "berryBush", "sapling", "herb"),
  tileX: U16Schema,
  tileY: U16Schema,
  hits: U8Schema,
  maxHits: U8Schema,
  dropResource: Schema.String,
  dropCount: U8Schema,
  createdTick: U32Schema,
  matureTick: Schema.NullOr(U32Schema),
});

const FireSnapshotSchema = Schema.Struct({
  id: U32Schema,
  tileX: U16Schema,
  tileY: U16Schema,
  intensity: U8Schema,
  startedTick: U32Schema,
  updatedTick: U32Schema,
  cause: FireIgnitionCauseSchema,
  buildingId: Schema.NullOr(U32Schema),
});

const LooseItemSnapshotSchema = Schema.Struct({
  id: U32Schema,
  resourceId: Schema.String,
  count: U8Schema,
  tileX: U16Schema,
  tileY: U16Schema,
});

const StockpileSlotSnapshotSchema = Schema.Struct({
  resourceId: Schema.NullOr(Schema.String),
  count: U16Schema,
});

const StockpileZoneSnapshotSchema = Schema.Struct({
  id: U32Schema,
  kind: Schema.Literal("stockpile"),
  x: U16Schema,
  y: U16Schema,
  w: U16Schema,
  h: U16Schema,
  acceptFlags: Schema.Array(RawMaterialFlagSchema),
  reservedCount: U16Schema,
  occupancy: U16Schema,
  slots: Schema.Array(StockpileSlotSnapshotSchema),
});

const BaseJobFields = {
  id: U32Schema,
  status: Schema.Literal("pending", "claimed", "done", "failed"),
  priority: U8Schema,
  claimedBy: Schema.NullOr(U32Schema),
  createdTick: U32Schema,
} as const;

const ChopJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("chop"),
  nodeId: U32Schema,
  workTileX: U16Schema,
  workTileY: U16Schema,
});
const GatherJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("gather"),
  nodeId: U32Schema,
  workTileX: U16Schema,
  workTileY: U16Schema,
});
const HaulJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("haul"),
  looseItemId: U32Schema,
  zoneId: U32Schema,
  slotIndex: U16Schema,
  resourceId: Schema.String,
  fromTileX: U16Schema,
  fromTileY: U16Schema,
  toTileX: U16Schema,
  toTileY: U16Schema,
});
const EatJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("eat"),
  citizenId: U32Schema,
  zoneId: U32Schema,
  slotIndex: U16Schema,
  resourceId: Schema.String,
  fromTileX: U16Schema,
  fromTileY: U16Schema,
});
const BuildHaulJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("buildHaul"),
  buildingId: U32Schema,
  reservationId: U32Schema,
  zoneId: U32Schema,
  slotIndex: U16Schema,
  resourceId: Schema.String,
  fromTileX: U16Schema,
  fromTileY: U16Schema,
  toTileX: U16Schema,
  toTileY: U16Schema,
});
const LaborJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("labor"),
  buildingId: U32Schema,
  laborSlot: U8Schema,
  workTileX: U16Schema,
  workTileY: U16Schema,
});
const BuildingHaulJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("buildingHaul"),
  mode: Schema.Literal("fuel", "input", "market", "output"),
  resourceId: Schema.String,
  amount: U16Schema,
  fromEndpoint: Schema.Literal("stockpile", "building"),
  fromZoneId: Schema.NullOr(U32Schema),
  fromSlotIndex: Schema.NullOr(U16Schema),
  fromBuildingId: Schema.NullOr(U32Schema),
  fromTileX: U16Schema,
  fromTileY: U16Schema,
  toEndpoint: Schema.Literal("stockpile", "building", "homeFuel"),
  toZoneId: Schema.NullOr(U32Schema),
  toSlotIndex: Schema.NullOr(U16Schema),
  toBuildingId: Schema.NullOr(U32Schema),
  toTileX: U16Schema,
  toTileY: U16Schema,
});
const WorkplaceWorkJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("workplaceWork"),
  buildingId: U32Schema,
  workSlot: U8Schema,
  recipe: Schema.Literal(
    "woodcutter",
    "fisher",
    "hunter",
    "foresterPlant",
    "cropHarvest",
    "sawmill",
    "smith",
    "toolmaker",
    "tailor",
    "brewer",
  ),
  workTileX: U16Schema,
  workTileY: U16Schema,
  outputResourceId: Schema.NullOr(Schema.String),
  outputCount: U16Schema,
  plantTileX: Schema.NullOr(U16Schema),
  plantTileY: Schema.NullOr(U16Schema),
  workTicks: U16Schema,
});
const BuildingGatherJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("buildingGather"),
  buildingId: U32Schema,
  nodeId: U32Schema,
  requiredProfessionId: Schema.NullOr(Schema.String),
  workTileX: U16Schema,
  workTileY: U16Schema,
  toTileX: U16Schema,
  toTileY: U16Schema,
  outputResourceId: Schema.String,
  outputCount: U16Schema,
});
const EatFromBuildingJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("eatFromBuilding"),
  citizenId: U32Schema,
  buildingId: U32Schema,
  resourceId: Schema.String,
  fromTileX: U16Schema,
  fromTileY: U16Schema,
});
const TreatJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("treat"),
  buildingId: U32Schema,
  patientCitizenId: U32Schema,
  resourceId: Schema.String,
  fromEndpoint: Schema.Literal("stockpile", "building"),
  fromZoneId: Schema.NullOr(U32Schema),
  fromSlotIndex: Schema.NullOr(U16Schema),
  fromBuildingId: Schema.NullOr(U32Schema),
  fromTileX: U16Schema,
  fromTileY: U16Schema,
  toTileX: U16Schema,
  toTileY: U16Schema,
});
const BucketBrigadeJobSnapshotSchema = Schema.Struct({
  ...BaseJobFields,
  kind: Schema.Literal("bucketBrigade"),
  fireId: U32Schema,
  waterTileX: U16Schema,
  waterTileY: U16Schema,
  sourceTileX: U16Schema,
  sourceTileY: U16Schema,
  fireTileX: U16Schema,
  fireTileY: U16Schema,
  workTileX: U16Schema,
  workTileY: U16Schema,
});
const JobSnapshotSchema = Schema.Union(
  ChopJobSnapshotSchema,
  GatherJobSnapshotSchema,
  HaulJobSnapshotSchema,
  EatJobSnapshotSchema,
  BuildHaulJobSnapshotSchema,
  LaborJobSnapshotSchema,
  BuildingHaulJobSnapshotSchema,
  WorkplaceWorkJobSnapshotSchema,
  BuildingGatherJobSnapshotSchema,
  EatFromBuildingJobSnapshotSchema,
  TreatJobSnapshotSchema,
  BucketBrigadeJobSnapshotSchema,
);

const BuildingFootprintTileSchema = Schema.Struct({
  x: U16Schema,
  y: U16Schema,
});
const BuildingCostSnapshotSchema = Schema.Struct({
  resourceId: Schema.String,
  required: U16Schema,
  delivered: U16Schema,
  reserved: U16Schema,
  missing: U16Schema,
});
const BuildingMaterialReservationSnapshotSchema = Schema.Struct({
  id: U32Schema,
  buildingId: U32Schema,
  resourceId: Schema.String,
  sourceZoneId: U32Schema,
  sourceSlotIndex: U16Schema,
  sourceTileX: U16Schema,
  sourceTileY: U16Schema,
  status: Schema.Literal("reserved", "carried", "delivered"),
});
const BuildingInventorySnapshotSchema = Schema.Struct({
  resourceId: Schema.String,
  count: U16Schema,
});
const BuildingRecipeLineSnapshotSchema = Schema.Struct({
  resourceId: Schema.String,
  count: U16Schema,
});
const BuildingRecipeSnapshotSchema = Schema.Struct({
  recipeId: Schema.String,
  inputs: Schema.Array(BuildingRecipeLineSnapshotSchema),
  outputs: Schema.Array(BuildingRecipeLineSnapshotSchema),
  workTicks: U16Schema,
  professionId: Schema.NullOr(Schema.String),
});
const BuildingStockBreakdownSnapshotSchema = Schema.Struct({
  category: Schema.String,
  count: U16Schema,
});
const BuildingCropPhaseSchema = Schema.Literal("fallow", "planted", "growing", "harvestable");
const BuildingSnapshotSchema = Schema.Struct({
  id: U32Schema,
  defId: Schema.String,
  name: Schema.String,
  x: U16Schema,
  y: U16Schema,
  rotation: RotationSchema,
  w: U16Schema,
  h: U16Schema,
  state: Schema.Literal(
    "blueprint",
    "under-construction-25",
    "under-construction-50",
    "under-construction-75",
    "built",
  ),
  progress: U8Schema,
  laborDone: U32Schema,
  laborRequired: U32Schema,
  capacity: U16Schema,
  occupants: U16Schema,
  occupantIds: Schema.Array(U32Schema),
  householdId: Schema.NullOr(U32Schema),
  overcrowded: Schema.Boolean,
  workerCapacity: U16Schema,
  assignedWorkers: U16Schema,
  internalInventory: Schema.Array(BuildingInventorySnapshotSchema),
  internalCapacity: U16Schema,
  recipe: Schema.NullOr(BuildingRecipeSnapshotSchema),
  stockBreakdown: Schema.Array(BuildingStockBreakdownSnapshotSchema),
  fuelOnHand: U16Schema,
  fuelCapacity: U16Schema,
  productionProgress: U8Schema,
  cropPhase: Schema.NullOr(BuildingCropPhaseSchema),
  radius: U16Schema,
  cutWithinRadius: Schema.Boolean,
  status: Schema.NullOr(Schema.String),
  deliveryTileX: U16Schema,
  deliveryTileY: U16Schema,
  footprintTiles: Schema.Array(BuildingFootprintTileSchema),
  buildCost: Schema.Array(BuildingCostSnapshotSchema),
  reservations: Schema.Array(BuildingMaterialReservationSnapshotSchema),
});

const HouseholdInventoryStackSchema = Schema.Struct({
  resourceId: Schema.String,
  count: U16Schema,
});
const HouseholdGriefSchema = Schema.Struct({
  citizenId: U32Schema,
  startedAt: U32Schema,
  remaining: U8Schema,
});
const DietGroupSchema = Schema.Literal("Protein", "Fruit", "Vegetable", "Grain");
const DietEntrySchema = Schema.Struct({
  tick: U32Schema,
  group: DietGroupSchema,
});
const HouseholdSnapshotSchema = Schema.Struct({
  id: U32Schema,
  address: Schema.Struct({ buildingId: U32Schema }),
  memberIds: Schema.Array(U32Schema),
  inventory: Schema.Array(HouseholdInventoryStackSchema),
  happiness: U8Schema,
  grief: Schema.Array(HouseholdGriefSchema),
  diet: Schema.optional(Schema.Array(DietEntrySchema)),
  aleHappinessUntil: Schema.optional(Schema.NullOr(U32Schema)),
});

const PopulationSampleSchema = Schema.Struct({
  monthIndex: U32Schema,
  tick: U32Schema,
  births: U32Schema,
  deaths: U32Schema,
  total: U32Schema,
  children: U32Schema,
  adults: U32Schema,
  elders: U32Schema,
});
const DeathsByCauseSchema = Schema.Struct({
  oldAge: U32Schema,
  cold: U32Schema,
  starvation: U32Schema,
  sickness: U32Schema,
  accident: U32Schema,
});
const FoodByCategorySchema = Schema.Struct({
  Protein: U32Schema,
  Fruit: U32Schema,
  Vegetable: U32Schema,
  Grain: U32Schema,
});
const ResourceAmountMapSchema = Schema.Record({ key: Schema.String, value: U32Schema });
const PopulationStatsSchema = Schema.Struct({
  samples: Schema.Array(PopulationSampleSchema),
  currentMonthBirths: U32Schema,
  currentMonthDeaths: U32Schema,
  totalBirths: U32Schema,
  totalDeaths: U32Schema,
  deathsByCause: DeathsByCauseSchema,
  lastSampleMonth: SignedTickSchema,
});
const GraphStatsSampleSchema = Schema.Struct({
  monthIndex: U32Schema,
  tick: U32Schema,
  population: U32Schema,
  food: U32Schema,
  foodByCategory: FoodByCategorySchema,
  fuel: U32Schema,
  health: U8Schema,
  happiness: U8Schema,
  production: U32Schema,
  productionByResource: ResourceAmountMapSchema,
  deaths: U32Schema,
  deathsByCause: DeathsByCauseSchema,
});
const GraphStatsSchema = Schema.Struct({
  samples: Schema.Array(GraphStatsSampleSchema),
  lastSampleMonth: SignedTickSchema,
  lastGoodsByResource: Schema.NullOr(ResourceAmountMapSchema),
  lastDeathsByCause: Schema.NullOr(DeathsByCauseSchema),
});

const PathfindingDiagnosticsSchema = Schema.Struct({
  pathRequests: U32Schema,
  servicedThisTick: U32Schema,
  cacheHits: U32Schema,
  cacheMisses: U32Schema,
  cacheHitRate: NonNegativeNumberSchema,
  queueDepth: U32Schema,
  abandonedOverNodes: U32Schema,
  nodesSearchedLastTick: U32Schema,
  hierarchicalRequests: Schema.optionalWith(U32Schema, { default: () => 0 }),
  hierarchicalMemoizedRoutes: Schema.optionalWith(U32Schema, { default: () => 0 }),
});

const SurvivalEventKindSchema = Schema.Literal(
  "warning",
  "season-change",
  "building-complete",
  "citizen-spawned",
  "citizen-died",
  "sapling-matured",
  "wedding",
  "pregnancy",
  "birth",
  "merchant-arrived",
  "merchant-left",
  "trade-complete",
  "trade-failed",
  "sick",
  "weather-event",
  "fire",
  "tornado",
  "flood",
  "outbreak",
  "quarantine",
  "system",
);
const NotificationSeveritySchema = Schema.Literal("info", "yellow", "orange", "red");
const NotificationSchema = Schema.Struct({
  id: U32Schema,
  tick: U32Schema,
  citizenId: Schema.NullOr(U32Schema),
  buildingId: Schema.NullOr(U32Schema),
  fireId: Schema.optional(Schema.NullOr(U32Schema)),
  tileX: Schema.NullOr(U16Schema),
  tileY: Schema.NullOr(U16Schema),
  kind: Schema.Literal(
    "agent-stuck",
    "path-failed",
    "hungry",
    "starving",
    "homeless",
    "cold",
    "low-food",
    "low-fuel",
    "idle-workers",
    "blocked-storage",
    "no-fuel",
    "season-change",
    "building-complete",
    "sapling-matured",
    "citizen-spawned",
    "citizen-died",
    "housing-full",
    "wedding",
    "pregnancy",
    "birth",
    "merchant-arrived",
    "merchant-left",
    "trade-complete",
    "trade-failed",
    "sick",
    "no-herbs",
    "weather-event",
    "fire",
    "tornado",
    "flood",
    "outbreak",
    "quarantine",
  ),
  eventKind: SurvivalEventKindSchema,
  warningKind: Schema.NullOr(WarningKindSchema),
  severity: NotificationSeveritySchema,
  message: Schema.String,
});

const ScheduledEventSnapshotSchema = Schema.Struct({
  id: U32Schema,
  kind: Schema.String,
  targetTick: U32Schema,
  payload: Schema.NullOr(Schema.String),
});
const CropUnlockSnapshotSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
});
const TradeOfferSnapshotSchema = Schema.Struct({
  goodId: Schema.String,
  resourceId: Schema.String,
  count: U32Schema,
  availableCount: U32Schema,
  offerResourceId: Schema.String,
  offerCount: U32Schema,
  unlockCrop: Schema.NullOr(CropUnlockSnapshotSchema),
  livestock: Schema.Boolean,
});
const MerchantVisitSnapshotSchema = Schema.Struct({
  id: U32Schema,
  traderId: Schema.String,
  name: Schema.String,
  dockBuildingId: U32Schema,
  arrivalTick: U32Schema,
  leaveTick: U32Schema,
  goods: Schema.Array(TradeOfferSnapshotSchema),
});
const TradeResultSnapshotSchema = Schema.Struct({
  id: U32Schema,
  ok: Schema.Boolean,
  tick: U32Schema,
  message: Schema.String,
});
const TradeStateSnapshotSchema = Schema.Struct({
  scheduler: Schema.Array(ScheduledEventSnapshotSchema),
  merchants: Schema.Array(MerchantVisitSnapshotSchema),
  unlockedCrops: Schema.Array(CropUnlockSnapshotSchema),
  lastResult: Schema.NullOr(TradeResultSnapshotSchema),
  nextMerchantId: U32Schema,
  nextResultId: U32Schema,
});
const WeatherEventSnapshotSchema = Schema.Struct({
  id: U32Schema,
  kind: WeatherEventKindSchema,
  startTick: U32Schema,
  endTick: U32Schema,
  seasonKey: U32Schema,
});
const TornadoDamageReportSchema = Schema.Struct({
  id: U32Schema,
  tick: U32Schema,
  startX: U16Schema,
  startY: U16Schema,
  endX: U16Schema,
  endY: U16Schema,
  width: U8Schema,
  severity: U8Schema,
  damagedTiles: U32Schema,
  damagedBuildings: U32Schema,
  damagedBuildingIds: Schema.Array(U32Schema),
  uprootedNodes: U32Schema,
  destroyedBuildings: U32Schema,
});
const FloodTileSchema = Schema.Struct({
  tileX: U16Schema,
  tileY: U16Schema,
  startedTick: U32Schema,
  endTick: U32Schema,
});
const FloodStatusSchema = Schema.Struct({
  active: Schema.Boolean,
  floodedTiles: U32Schema,
  endTick: Schema.NullOr(U32Schema),
  daysRemaining: U32Schema,
});
const ResourceLimitStatusSnapshotSchema = Schema.Struct({
  resourceId: Schema.String,
  cap: Schema.NullOr(U32Schema),
  total: U32Schema,
  atLimit: Schema.Boolean,
});
const OutbreakStatusSnapshotSchema = Schema.Struct({
  active: Schema.Boolean,
  activeCount: U32Schema,
  scheduledCount: U32Schema,
  startTick: Schema.NullOr(U32Schema),
  endTick: Schema.NullOr(U32Schema),
  daysRemaining: U32Schema,
  contagionRadiusMultiplier: U32Schema,
  lastActivatedTick: Schema.NullOr(U32Schema),
});
const QuarantineStatusSnapshotSchema = Schema.Struct({
  active: Schema.Boolean,
  startedTick: Schema.NullOr(U32Schema),
  endedTick: Schema.NullOr(U32Schema),
  lastNewSickTick: Schema.NullOr(U32Schema),
  autoEndTick: Schema.NullOr(U32Schema),
  daysUntilAutoEnd: U32Schema,
});

const ReadyMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("ready"),
  engineVersion: Schema.String,
  contentVersion: Schema.String,
  tick: U32Schema,
  world: WorkerWorldSchema,
});

const TickReportMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("tickReport"),
  tick: U32Schema,
  tps: NonNegativeNumberSchema,
  paused: Schema.Boolean,
  speed: SpeedSchema,
  simMs: NonNegativeNumberSchema,
  calendar: CalendarSnapshotSchema,
  environment: EnvironmentSnapshotSchema,
  positions: Float32ArraySchema,
  count: U32Schema,
  citizens: Schema.Array(CitizenSnapshotSchema),
  resourceNodes: Schema.Array(ResourceNodeSnapshotSchema),
  terrainDeltas: Schema.optionalWith(Schema.Array(TerrainChunkDeltaSchema), {
    default: () => [],
  }),
  fires: Schema.optionalWith(Schema.Array(FireSnapshotSchema), { default: () => [] }),
  fishStocks: Schema.optionalWith(Schema.Array(FishStockSnapshotSchema), { default: () => [] }),
  looseItems: Schema.Array(LooseItemSnapshotSchema),
  stockpiles: Schema.Array(StockpileZoneSnapshotSchema),
  buildings: Schema.Array(BuildingSnapshotSchema),
  households: Schema.Array(HouseholdSnapshotSchema),
  populationStats: PopulationStatsSchema,
  graphStats: Schema.optionalWith(GraphStatsSchema, {
    default: () => ({
      samples: [],
      lastSampleMonth: -1,
      lastGoodsByResource: null,
      lastDeathsByCause: null,
    }),
  }),
  jobs: Schema.Array(JobSnapshotSchema),
  trade: TradeStateSnapshotSchema,
  activeWeatherEvents: Schema.optionalWith(Schema.Array(WeatherEventSnapshotSchema), {
    default: () => [],
  }),
  tornadoReports: Schema.optionalWith(Schema.Array(TornadoDamageReportSchema), {
    default: () => [],
  }),
  floodedTiles: Schema.optionalWith(Schema.Array(FloodTileSchema), { default: () => [] }),
  floodStatus: Schema.optionalWith(FloodStatusSchema, {
    default: () => ({
      active: false,
      floodedTiles: 0,
      endTick: null,
      daysRemaining: 0,
    }),
  }),
  cropOptions: Schema.Array(CropUnlockSnapshotSchema),
  resourceLimits: Schema.Array(ResourceLimitStatusSnapshotSchema),
  outbreakStatus: Schema.optionalWith(OutbreakStatusSnapshotSchema, {
    default: () => ({
      active: false,
      activeCount: 0,
      scheduledCount: 0,
      startTick: null,
      endTick: null,
      daysRemaining: 0,
      contagionRadiusMultiplier: 1,
      lastActivatedTick: null,
    }),
  }),
  quarantineStatus: Schema.optionalWith(QuarantineStatusSnapshotSchema, {
    default: () => ({
      active: false,
      startedTick: null,
      endedTick: null,
      lastNewSickTick: null,
      autoEndTick: null,
      daysUntilAutoEnd: 0,
    }),
  }),
  diagnostics: PathfindingDiagnosticsSchema,
  latestNotification: Schema.NullOr(NotificationSchema),
  notifications: Schema.Array(NotificationSchema),
  warnings: Schema.Array(NotificationSchema),
});

const SnapshotReadyMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("snapshotReady"),
  bytes: Schema.Uint8ArrayFromSelf,
  hash: U32Schema,
});

const ErrorMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("error"),
  code: Schema.String,
  message: Schema.String,
  where: Schema.String,
});

const AckMessageSchema = Schema.Struct({
  ...BaseMessageSchema,
  type: Schema.Literal("ack"),
  assignedTick: Schema.optional(U32Schema),
});

export const WorkerToMainSchema = Schema.Union(
  ReadyMessageSchema,
  TickReportMessageSchema,
  SnapshotReadyMessageSchema,
  ErrorMessageSchema,
  AckMessageSchema,
);
export type WorkerToMain = typeof WorkerToMainSchema.Type;

export type WorkerReadyMessage = Extract<WorkerToMain, { type: "ready" }>;
export type WorkerTickReport = Extract<WorkerToMain, { type: "tickReport" }>;
export type WorkerSnapshotReady = Extract<WorkerToMain, { type: "snapshotReady" }>;
export type WorkerAck = Extract<WorkerToMain, { type: "ack" }>;
export type WorkerErrorMessage = Extract<WorkerToMain, { type: "error" }>;
export type WorkerWorldMessage = WorkerReadyMessage["world"];
export type WorkerTerrainChunkDelta = NonNullable<WorkerTickReport["terrainDeltas"]>[number];

export interface ApplyInputAck {
  readonly assignedTick: number;
}

export function parseMainToWorkerMessage(value: unknown): MainToWorker {
  return decodeOrThrow(MainToWorkerSchema, value, "MainToWorker");
}

export function parseWorkerToMainMessage(value: unknown): WorkerToMain {
  return decodeOrThrow(WorkerToMainSchema, value, "WorkerToMain");
}

export function protocolErrorMessage(error: ParseResult.ParseError): string {
  return ParseResult.ArrayFormatter.formatErrorSync(error)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "message";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

export function tryParseMainToWorkerMessage(
  value: unknown,
): { ok: true; message: MainToWorker } | { ok: false; msgId: number; error: string } {
  const decoded = Schema.decodeUnknownEither(MainToWorkerSchema, PARSE_OPTIONS)(value);
  if (Either.isRight(decoded)) return { ok: true, message: decoded.right };
  return { ok: false, msgId: readMsgId(value), error: protocolErrorMessage(decoded.left) };
}

export function tryParseWorkerToMainMessage(
  value: unknown,
): { ok: true; message: WorkerToMain } | { ok: false; msgId: number; error: string } {
  const decoded = Schema.decodeUnknownEither(WorkerToMainSchema, PARSE_OPTIONS)(value);
  if (Either.isRight(decoded)) return { ok: true, message: decoded.right };
  return { ok: false, msgId: readMsgId(value), error: protocolErrorMessage(decoded.left) };
}

export function snapshotHash(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function estimatePayloadBytes(message: MainToWorker | WorkerToMain): number {
  switch (message.type) {
    case "tickReport":
      return (
        message.positions.byteLength +
        message.count * 8 +
        terrainDeltaPayloadBytes(message.terrainDeltas)
      );
    case "snapshotReady":
      return message.bytes.byteLength;
    case "ready":
      return (
        message.world.terrain.byteLength +
        message.world.biomeClimateBands.byteLength +
        message.world.biomeFertility.byteLength +
        message.world.biomeFauna.byteLength +
        message.world.fishStocks.length * 16 +
        message.world.cost.byteLength
      );
    case "returnBuffer":
      return message.buffer.byteLength;
    case "init":
      return message.snapshotBytes?.byteLength ?? 128;
    default:
      return 128;
  }
}

export function transferForMainToWorker(message: MainToWorker): Transferable[] {
  if (message.type === "init" && message.snapshotBytes) {
    return [message.snapshotBytes.buffer as ArrayBuffer];
  }
  if (message.type === "returnBuffer") return [message.buffer.buffer as ArrayBuffer];
  return [];
}

export function transferForWorkerToMain(message: WorkerToMain): Transferable[] {
  if (message.type === "tickReport") {
    return [
      message.positions.buffer as ArrayBuffer,
      ...(message.terrainDeltas ?? []).map((delta) => delta.cells.buffer as ArrayBuffer),
    ];
  }

  return [];
}

function terrainDeltaPayloadBytes(
  terrainDeltas: readonly WorkerTerrainChunkDelta[] | undefined,
): number {
  let bytes = 0;
  for (const delta of terrainDeltas ?? []) bytes += delta.cells.byteLength + 32;
  return bytes;
}

function decodeOrThrow<A, I>(schema: Schema.Schema<A, I, never>, value: unknown, label: string): A {
  const decoded = Schema.decodeUnknownEither(schema, PARSE_OPTIONS)(value);
  if (Either.isRight(decoded)) return decoded.right;
  throw new TypeError(`${label} protocol decode failed: ${protocolErrorMessage(decoded.left)}`);
}

function readMsgId(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const msgId = (value as { msgId?: unknown }).msgId;
  if (typeof msgId !== "number" || !Number.isInteger(msgId) || msgId < 0) return 0;
  return msgId >>> 0;
}

export type ProtocolContentBundle = ContentBundle;
export type ProtocolCalendarSnapshot = CalendarSnapshot;
export type ProtocolFishStockSnapshot = FishStockSnapshot;
export type ProtocolEnvironmentSnapshot = EnvironmentSnapshot;
export type ProtocolCitizenSnapshot = CitizenRenderSnapshot;
export type ProtocolPathfindingDiagnostics = PathfindingDiagnostics;
export type ProtocolCitizenNotification = CitizenNotification;
export type ProtocolResourceNodeSnapshot = ResourceNodeSnapshot;
export type ProtocolFireSnapshot = FireSnapshot;
export type ProtocolTornadoDamageReportSnapshot = TornadoDamageReportSnapshot;
export type ProtocolFloodTileSnapshot = FloodTileSnapshot;
export type ProtocolFloodStatusSnapshot = FloodStatusSnapshot;
export type ProtocolLooseItemSnapshot = LooseItemSnapshot;
export type ProtocolStockpileZoneSnapshot = StockpileZoneSnapshot;
export type ProtocolJobSnapshot = JobSnapshot;
export type ProtocolHouseholdSnapshot = HouseholdSnapshot;
export type ProtocolPopulationStatsSnapshot = PopulationStatsSnapshot;
export type ProtocolGraphStatsSnapshot = GraphStatsSnapshot;
export type ProtocolTradeStateSnapshot = TradeStateSnapshot;
export type ProtocolCropUnlockSnapshot = CropUnlockSnapshot;
export type ProtocolResourceLimitStatusSnapshot = ResourceLimitStatusSnapshot;
