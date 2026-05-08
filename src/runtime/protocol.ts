import type { RawMaterialFlag } from "../engine/content/schema";
import type { BuildingPlacementInput } from "./buildings";
import type { WarningKind } from "./survival";
import type { TradeCommandInput } from "./trade";
import type { StockpileCreateInput } from "./zones";

export interface TileCoord {
  readonly x: number;
  readonly y: number;
}

export interface GotoCommand {
  readonly kind: "goto";
  readonly citizenIds: readonly number[];
  readonly target: TileCoord;
}

export interface EnqueueChopCommand {
  readonly kind: "enqueueChop";
  readonly nodeId: number;
}

export interface EnqueueGatherCommand {
  readonly kind: "enqueueGather";
  readonly nodeId: number;
}

export interface CreateStockpileCommand {
  readonly kind: "createStockpile";
  readonly zone: StockpileCreateInput;
}

export interface DeleteStockpileCommand {
  readonly kind: "deleteStockpile";
  readonly zoneId: number;
}

export interface SetStockpileFlagsCommand {
  readonly kind: "setStockpileFlags";
  readonly zoneId: number;
  readonly acceptFlags: readonly RawMaterialFlag[];
}

export interface PlaceBuildingCommand extends BuildingPlacementInput {
  readonly kind: "placeBuilding";
}

export interface DemolishBuildingCommand {
  readonly kind: "demolishBuilding";
  readonly buildingId: number;
}

export interface SetBuildingWorkersCommand {
  readonly kind: "setBuildingWorkers";
  readonly buildingId: number;
  readonly workers: number;
}

export interface SnoozeWarningCommand {
  readonly kind: "snoozeWarning";
  readonly warningKind: WarningKind;
}

export interface SetProfessionQuotaCommand {
  readonly kind: "setProfessionQuota";
  readonly professionId: string;
  readonly target: number;
}

export interface TradeCommand extends TradeCommandInput {
  readonly kind: "trade";
}

export interface SetResourceLimitCommand {
  readonly kind: "setResourceLimit";
  readonly resourceId: string;
  readonly cap: number | null;
}

export type SimCommand =
  | GotoCommand
  | EnqueueChopCommand
  | EnqueueGatherCommand
  | CreateStockpileCommand
  | DeleteStockpileCommand
  | SetStockpileFlagsCommand
  | PlaceBuildingCommand
  | DemolishBuildingCommand
  | SetBuildingWorkersCommand
  | SnoozeWarningCommand
  | SetProfessionQuotaCommand
  | TradeCommand
  | SetResourceLimitCommand;
