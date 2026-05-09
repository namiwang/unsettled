import type { JobKind, JobSnapshot } from "./types";

export enum JobPriorityBand {
  ROUTINE = 0,
  NORMAL = 50,
  IMPORTANT = 75,
  SURVIVAL = 100,
  EMERGENCY = 1_000,
}

export const EMERGENCY_REPAIR_PRIORITY = JobPriorityBand.EMERGENCY + 10;
export const EMERGENCY_TREATMENT_PRIORITY = JobPriorityBand.EMERGENCY + 20;
export const EMERGENCY_FIRE_PRIORITY = JobPriorityBand.EMERGENCY + 30;

const EMERGENCY_JOB_KINDS = new Set<JobKind>(["bucketBrigade", "treat"]);

export function isEmergencyPriority(priority: number): boolean {
  return Number.isFinite(priority) && priority >= JobPriorityBand.EMERGENCY;
}

export function isEmergencyJob(job: Pick<JobSnapshot, "kind" | "priority">): boolean {
  return isEmergencyPriority(job.priority) || EMERGENCY_JOB_KINDS.has(job.kind);
}
