import type { BuildingSnapshot } from "../buildings";

export const BUILDING_WOODCUTTER = "building.woodcutter";
export const BUILDING_FORAGER = "building.forager";
export const BUILDING_FISHER = "building.fisher";
export const BUILDING_HUNTER = "building.hunter";
export const BUILDING_FORESTER = "building.forester";
export const BUILDING_CROP_FIELD = "building.crop_field";
export const BUILDING_GRANARY = "building.granary";
export const BUILDING_SAWMILL = "building.sawmill";
export const BUILDING_BLACKSMITH = "building.blacksmith";
export const BUILDING_TOOLMAKER = "building.toolmaker";
export const BUILDING_MARKET = "building.market";
export const BUILDING_TAILOR = "building.tailor";
export const BUILDING_SCHOOL = "building.school";
export const BUILDING_CHAPEL = "building.chapel";
export const BUILDING_BREWER = "building.brewer";
export const BUILDING_TRADER_DOCK = "building.trader_dock";
export const BUILDING_HERBALIST_HUT = "building.herbalist_hut";
export const BUILDING_HEALER_HOUSE = "building.healer_house";

export const SURVIVAL_WORKPLACE_IDS = [
  BUILDING_WOODCUTTER,
  BUILDING_FORAGER,
  BUILDING_FISHER,
  BUILDING_HUNTER,
  BUILDING_FORESTER,
  BUILDING_CROP_FIELD,
  BUILDING_SAWMILL,
  BUILDING_BLACKSMITH,
  BUILDING_TOOLMAKER,
  BUILDING_MARKET,
  BUILDING_TAILOR,
  BUILDING_SCHOOL,
  BUILDING_CHAPEL,
  BUILDING_BREWER,
  BUILDING_HERBALIST_HUT,
  BUILDING_HEALER_HOUSE,
] as const;

export type SurvivalWorkplaceId = (typeof SURVIVAL_WORKPLACE_IDS)[number];

export const CROP_PHASES = ["fallow", "planted", "growing", "harvestable"] as const;
export type CropPhase = (typeof CROP_PHASES)[number];

export const WARNING_KINDS = [
  "low-food",
  "low-fuel",
  "homeless",
  "idle-workers",
  "blocked-storage",
  "no-fuel",
  "housing-full",
  "no-herbs",
] as const;
export type WarningKind = (typeof WARNING_KINDS)[number];

export const EVENT_KINDS = [
  "season-change",
  "warning",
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
] as const;
export type SurvivalEventKind = (typeof EVENT_KINDS)[number];

export const BUILDING_WORK_RADIUS: Record<SurvivalWorkplaceId, number> = {
  [BUILDING_WOODCUTTER]: 0,
  [BUILDING_FORAGER]: 12,
  [BUILDING_FISHER]: 0,
  [BUILDING_HUNTER]: 12,
  [BUILDING_FORESTER]: 16,
  [BUILDING_CROP_FIELD]: 0,
  [BUILDING_SAWMILL]: 0,
  [BUILDING_BLACKSMITH]: 0,
  [BUILDING_TOOLMAKER]: 0,
  [BUILDING_MARKET]: 16,
  [BUILDING_TAILOR]: 0,
  [BUILDING_SCHOOL]: 16,
  [BUILDING_CHAPEL]: 16,
  [BUILDING_BREWER]: 0,
  [BUILDING_HERBALIST_HUT]: 12,
  [BUILDING_HEALER_HOUSE]: 16,
};

export function isSurvivalWorkplace(defId: string): defId is SurvivalWorkplaceId {
  return (SURVIVAL_WORKPLACE_IDS as readonly string[]).includes(defId);
}

export function isGranary(building: Pick<BuildingSnapshot, "defId" | "state">): boolean {
  return building.state === "built" && building.defId === BUILDING_GRANARY;
}
