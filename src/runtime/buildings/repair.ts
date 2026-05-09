import type { BuildingCostSnapshot } from "./registry";

export const MAX_REPAIR_DAMAGE_SEVERITY = 10;
export const DEFAULT_REPAIR_LABOR_FRACTION = 0.45;
export const DEFAULT_REPAIR_MATERIAL_FRACTION = 0.25;
export const DEFAULT_MIN_REPAIR_PROGRESS = 35;

export interface RepairDamagePlanInput {
  readonly laborRequired: number;
  readonly laborDone: number;
  readonly buildCost: readonly BuildingCostSnapshot[];
  readonly severity: number;
  readonly laborFraction?: number | undefined;
  readonly materialFraction?: number | undefined;
  readonly minimumProgress?: number | undefined;
}

export interface RepairDamagePlan {
  readonly severity: number;
  readonly laborLoss: number;
  readonly minimumLaborDone: number;
  readonly materialShortfalls: readonly {
    readonly resourceId: string;
    readonly count: number;
  }[];
}

export function createRepairDamagePlan(input: RepairDamagePlanInput): RepairDamagePlan {
  const severity = normalizeRepairSeverity(input.severity);
  const laborRequired = normalizeNonNegativeInt(input.laborRequired);
  const laborFraction = clampFraction(input.laborFraction ?? DEFAULT_REPAIR_LABOR_FRACTION);
  const materialFraction = clampFraction(
    input.materialFraction ?? DEFAULT_REPAIR_MATERIAL_FRACTION,
  );
  const minimumProgress = Math.min(
    99,
    Math.max(0, normalizeNonNegativeInt(input.minimumProgress ?? DEFAULT_MIN_REPAIR_PROGRESS)),
  );
  const laborLoss =
    laborRequired <= 0
      ? 0
      : Math.max(1, Math.ceil(laborRequired * laborFraction * (severity / MAX_REPAIR_DAMAGE_SEVERITY)));
  const minimumLaborDone =
    laborRequired <= 0 ? 0 : Math.floor((laborRequired * minimumProgress) / 100);

  return {
    severity,
    laborLoss,
    minimumLaborDone,
    materialShortfalls: input.buildCost
      .map((costLine) => {
        const required = normalizeNonNegativeInt(costLine.required);
        return {
          resourceId: costLine.resourceId,
          count: repairMaterialShortfall(required, severity, materialFraction),
        };
      })
      .filter((entry) => entry.count > 0)
      .sort((left, right) => left.resourceId.localeCompare(right.resourceId)),
  };
}

export function repairMaterialShortfall(
  required: number,
  severity: number,
  materialFraction = DEFAULT_REPAIR_MATERIAL_FRACTION,
): number {
  const normalizedRequired = normalizeNonNegativeInt(required);
  if (normalizedRequired <= 0) return 0;
  const normalizedSeverity = normalizeRepairSeverity(severity);
  const fraction = clampFraction(materialFraction);
  if (fraction <= 0 || normalizedSeverity <= 0) return 0;
  return Math.min(
    normalizedRequired,
    Math.max(
      1,
      Math.ceil(
        normalizedRequired * fraction * (normalizedSeverity / MAX_REPAIR_DAMAGE_SEVERITY),
      ),
    ),
  );
}

export function normalizeRepairSeverity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_REPAIR_DAMAGE_SEVERITY, Math.max(1, Math.trunc(value)));
}

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function normalizeNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}
