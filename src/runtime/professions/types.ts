export interface ProfessionQuota {
  readonly professionId: string;
  target: number;
  current: number;
}

export interface ProfessionAssignmentSnapshot {
  readonly quotas: readonly ProfessionQuota[];
}
