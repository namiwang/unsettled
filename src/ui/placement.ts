import type { BuildingDef } from "../engine/content/schema";
import type { BuildingPlacementValidation, BuildingRotation } from "../runtime/sim";

export type PlacementMode = "idle" | "selecting" | "placing" | "confirmed" | "cancelled";

export interface PlacementHover {
  readonly x: number;
  readonly y: number;
  readonly validation: BuildingPlacementValidation;
}

export interface PlacementState {
  readonly mode: PlacementMode;
  readonly defId: string | null;
  readonly rotation: BuildingRotation;
  readonly hover: PlacementHover | null;
}

export const IDLE_PLACEMENT: PlacementState = {
  mode: "idle",
  defId: null,
  rotation: 0,
  hover: null,
};

export interface PlacementGhost {
  readonly defId: string;
  readonly name: string;
  readonly valid: boolean;
  readonly reason: string | null;
  readonly footprintTiles: readonly { readonly x: number; readonly y: number }[];
}

export function openBuildMenu(state: PlacementState): PlacementState {
  return { ...state, mode: "selecting", hover: null };
}

export function startPlacement(definition: BuildingDef): PlacementState {
  return { mode: "placing", defId: definition.id, rotation: 0, hover: null };
}

export function rotatePlacement(state: PlacementState): PlacementState {
  if (state.mode !== "placing") return state;
  return { ...state, rotation: normalizeRotation(state.rotation + 90), hover: null };
}

export function updatePlacementHover(
  state: PlacementState,
  x: number,
  y: number,
  validation: BuildingPlacementValidation,
): PlacementState {
  if (state.mode !== "placing") return state;
  return { ...state, hover: { x, y, validation } };
}

export function confirmPlacement(state: PlacementState): PlacementState {
  if (state.mode !== "placing") return state;
  return { ...state, mode: "confirmed" };
}

export function cancelPlacement(state: PlacementState): PlacementState {
  if (state.mode === "idle") return state;
  return { ...IDLE_PLACEMENT, mode: "cancelled" };
}

export function finishPlacement(): PlacementState {
  return IDLE_PLACEMENT;
}

export function placementGhostForState(
  state: PlacementState,
  definitions: readonly BuildingDef[],
): PlacementGhost | null {
  if (state.mode !== "placing" || !state.defId || !state.hover) return null;
  const definition = definitions.find((candidate) => candidate.id === state.defId);
  if (!definition) return null;
  return {
    defId: definition.id,
    name: definition.name,
    valid: state.hover.validation.ok,
    reason: state.hover.validation.ok ? null : state.hover.validation.reason,
    footprintTiles: footprintTilesForDefinition(definition, state.hover.x, state.hover.y, state.rotation),
  };
}

export function footprintTilesForDefinition(
  definition: BuildingDef,
  anchorX: number,
  anchorY: number,
  rotation: number,
): readonly { readonly x: number; readonly y: number }[] {
  const baseWidth = definition.footprint?.w ?? 1;
  const baseHeight = definition.footprint?.h ?? 1;
  const baseTiles = normalizeDefinitionTiles(definition);
  const normalized = normalizeRotation(rotation);
  return baseTiles
    .map((tile) => rotateTile(tile.offsetX, tile.offsetY, baseWidth, baseHeight, normalized))
    .map((tile) => ({ x: anchorX + tile.offsetX, y: anchorY + tile.offsetY }))
    .sort((left, right) => left.y - right.y || left.x - right.x);
}

function normalizeDefinitionTiles(definition: BuildingDef): readonly { readonly offsetX: number; readonly offsetY: number }[] {
  const explicitTiles = definition.footprint?.tiles ?? [];
  if (explicitTiles.length > 0) {
    return explicitTiles
      .filter((tile) => tile.length >= 2)
      .map((tile) => ({ offsetX: Math.trunc(tile[0] ?? 0), offsetY: Math.trunc(tile[1] ?? 0) }));
  }
  const tiles: { offsetX: number; offsetY: number }[] = [];
  const width = definition.footprint?.w ?? 1;
  const height = definition.footprint?.h ?? 1;
  for (let offsetY = 0; offsetY < height; offsetY++) {
    for (let offsetX = 0; offsetX < width; offsetX++) tiles.push({ offsetX, offsetY });
  }
  return tiles;
}

function normalizeRotation(rotation: number): BuildingRotation {
  const normalized = ((Math.trunc(rotation) % 360) + 360) % 360;
  if (normalized < 45 || normalized >= 315) return 0;
  if (normalized < 135) return 90;
  if (normalized < 225) return 180;
  return 270;
}

function rotateTile(
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  rotation: BuildingRotation,
): { offsetX: number; offsetY: number } {
  switch (rotation) {
    case 90:
      return { offsetX: height - 1 - offsetY, offsetY: offsetX };
    case 180:
      return { offsetX: width - 1 - offsetX, offsetY: height - 1 - offsetY };
    case 270:
      return { offsetX: offsetY, offsetY: width - 1 - offsetX };
    case 0:
      return { offsetX, offsetY };
  }
}
