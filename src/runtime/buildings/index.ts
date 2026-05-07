export {
  BUILDING_DIRT_ROAD,
  BUILDING_TIMBER_COTTAGE,
  BuildingCatalog,
  type BuildingCostLine,
  type BuildingRotation,
  createBuildingCatalog,
  type FootprintTile,
  normalizeRotation,
  type OrientedFootprint,
} from "./catalog";
export {
  BUILDING_STATES,
  type BuildingState,
  constructionBucketIndex,
  constructionStateForProgress,
} from "./lifecycle";
export {
  type BuildHaulReservation,
  BUILDING_RESERVATION_STATUSES,
  type BuildingCostSnapshot,
  buildingDeliveredCount,
  type BuildingDemolishResult,
  type BuildingFootprintTile,
  type BuildingMaterialReservationSnapshot,
  BuildingRegistry,
  buildingRequiredCount,
  type BuildingReservationStatus,
  type BuildingSnapshot,
  createBuildingRegistry,
  stockpileSlotHasResource,
  takeOneFromStockpile,
} from "./registry";
export {
  type BuildingPlacementErrorCode,
  type BuildingPlacementInput,
  type BuildingPlacementValidation,
  findDeliveryTile,
  placementFootprintTiles,
  type PlacementValidationContext,
  validateBuildingPlacement,
} from "./validation";
