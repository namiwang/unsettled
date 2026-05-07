export const JOB_KINDS = ["chop", "haul", "gather", "eat", "buildHaul", "labor"] as const;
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

export type JobSnapshot =
  | ChopJobSnapshot
  | GatherJobSnapshot
  | HaulJobSnapshot
  | EatJobSnapshot
  | BuildHaulJobSnapshot
  | LaborJobSnapshot;
export type PendingJobInput =
  | Omit<ChopJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<GatherJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<HaulJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<EatJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<BuildHaulJobSnapshot, "id" | "status" | "claimedBy">
  | Omit<LaborJobSnapshot, "id" | "status" | "claimedBy">;
