export const JOB_KINDS = [
  "chop",
  "haul",
  "gather",
  "eat",
  "buildHaul",
  "labor",
  "buildingHaul",
  "workplaceWork",
  "buildingGather",
  "eatFromBuilding",
  "treat",
  "bucketBrigade",
] as const;
export const JOB_STATUSES = ["pending", "claimed", "done", "failed"] as const;

export type JobKind = (typeof JOB_KINDS)[number];
export type JobStatus = (typeof JOB_STATUSES)[number];

interface BaseJobSnapshot {
  readonly id: number;
  readonly kind: JobKind;
  readonly status: JobStatus;
  readonly priority: number;
  readonly claimedBy: number | null;
  readonly createdTick: number;
}

export interface ChopJobSnapshot extends BaseJobSnapshot {
  readonly kind: "chop";
  readonly nodeId: number;
  readonly workTileX: number;
  readonly workTileY: number;
}

export interface GatherJobSnapshot extends BaseJobSnapshot {
  readonly kind: "gather";
  readonly nodeId: number;
  readonly workTileX: number;
  readonly workTileY: number;
}

export interface HaulJobSnapshot extends BaseJobSnapshot {
  readonly kind: "haul";
  readonly looseItemId: number;
  readonly zoneId: number;
  readonly slotIndex: number;
  readonly resourceId: string;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

export interface EatJobSnapshot extends BaseJobSnapshot {
  readonly kind: "eat";
  readonly citizenId: number;
  readonly zoneId: number;
  readonly slotIndex: number;
  readonly resourceId: string;
  readonly fromTileX: number;
  readonly fromTileY: number;
}

export interface BuildHaulJobSnapshot extends BaseJobSnapshot {
  readonly kind: "buildHaul";
  readonly buildingId: number;
  readonly reservationId: number;
  readonly zoneId: number;
  readonly slotIndex: number;
  readonly resourceId: string;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

export interface LaborJobSnapshot extends BaseJobSnapshot {
  readonly kind: "labor";
  readonly buildingId: number;
  readonly laborSlot: number;
  readonly workTileX: number;
  readonly workTileY: number;
}

export type BuildingHaulMode = "input" | "output" | "fuel" | "market";
export type BuildingHaulSourceEndpoint = "stockpile" | "building";
export type BuildingHaulDestinationEndpoint = "stockpile" | "building" | "homeFuel";

export interface BuildingHaulJobSnapshot extends BaseJobSnapshot {
  readonly kind: "buildingHaul";
  readonly mode: BuildingHaulMode;
  readonly resourceId: string;
  readonly amount: number;
  readonly fromEndpoint: BuildingHaulSourceEndpoint;
  readonly fromZoneId: number | null;
  readonly fromSlotIndex: number | null;
  readonly fromBuildingId: number | null;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toEndpoint: BuildingHaulDestinationEndpoint;
  readonly toZoneId: number | null;
  readonly toSlotIndex: number | null;
  readonly toBuildingId: number | null;
  readonly toTileX: number;
  readonly toTileY: number;
}

export type WorkplaceRecipeKind =
  | "woodcutter"
  | "fisher"
  | "hunter"
  | "foresterPlant"
  | "cropHarvest"
  | "sawmill"
  | "smith"
  | "toolmaker"
  | "tailor"
  | "brewer";

export interface WorkplaceWorkJobSnapshot extends BaseJobSnapshot {
  readonly kind: "workplaceWork";
  readonly buildingId: number;
  readonly workSlot: number;
  readonly recipe: WorkplaceRecipeKind;
  readonly workTileX: number;
  readonly workTileY: number;
  readonly outputResourceId: string | null;
  readonly outputCount: number;
  readonly plantTileX: number | null;
  readonly plantTileY: number | null;
  readonly workTicks: number;
}

export interface BuildingGatherJobSnapshot extends BaseJobSnapshot {
  readonly kind: "buildingGather";
  readonly buildingId: number;
  readonly nodeId: number;
  readonly requiredProfessionId: string | null;
  readonly workTileX: number;
  readonly workTileY: number;
  readonly toTileX: number;
  readonly toTileY: number;
  readonly outputResourceId: string;
  readonly outputCount: number;
}

export interface EatFromBuildingJobSnapshot extends BaseJobSnapshot {
  readonly kind: "eatFromBuilding";
  readonly citizenId: number;
  readonly buildingId: number;
  readonly resourceId: string;
  readonly fromTileX: number;
  readonly fromTileY: number;
}

export type TreatSourceEndpoint = "stockpile" | "building";

export interface TreatJobSnapshot extends BaseJobSnapshot {
  readonly kind: "treat";
  readonly buildingId: number;
  readonly patientCitizenId: number;
  readonly resourceId: string;
  readonly fromEndpoint: TreatSourceEndpoint;
  readonly fromZoneId: number | null;
  readonly fromSlotIndex: number | null;
  readonly fromBuildingId: number | null;
  readonly fromTileX: number;
  readonly fromTileY: number;
  readonly toTileX: number;
  readonly toTileY: number;
}

export interface BucketBrigadeJobSnapshot extends BaseJobSnapshot {
  readonly kind: "bucketBrigade";
  readonly fireId: number;
  readonly waterTileX: number;
  readonly waterTileY: number;
  readonly sourceTileX: number;
  readonly sourceTileY: number;
  readonly fireTileX: number;
  readonly fireTileY: number;
  readonly workTileX: number;
  readonly workTileY: number;
}

export type JobSnapshot =
  | ChopJobSnapshot
  | GatherJobSnapshot
  | HaulJobSnapshot
  | EatJobSnapshot
  | BuildHaulJobSnapshot
  | LaborJobSnapshot
  | BuildingHaulJobSnapshot
  | WorkplaceWorkJobSnapshot
  | BuildingGatherJobSnapshot
  | EatFromBuildingJobSnapshot
  | TreatJobSnapshot
  | BucketBrigadeJobSnapshot;
export type PendingJobInput =
  | Omit<ChopJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<GatherJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<HaulJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<EatJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<BuildHaulJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<LaborJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<BuildingHaulJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<WorkplaceWorkJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<BuildingGatherJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<EatFromBuildingJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<TreatJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<BucketBrigadeJobSnapshot, "id" | "status" | "claimedBy">;
