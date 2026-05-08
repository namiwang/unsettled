import {
  TILE_FOREST,
  TILE_GRASS,
  TILE_MARSH,
  TILE_PATH,
  TILE_ROAD,
  TILE_SAND,
  TILE_SNOW,
  TILE_WATER,
} from "../runtime/world";

export interface TerrainStyle {
  id: number;
  name: string;
  color: string;
}

const UNKNOWN_TERRAIN: TerrainStyle = {
  id: -1,
  name: "unknown",
  color: "#d65a5a",
};

export const TERRAIN_STYLES: readonly TerrainStyle[] = [
  { id: TILE_GRASS, name: "grass", color: "#5f8d4e" },
  { id: TILE_WATER, name: "water", color: "#3d6f8e" },
  { id: TILE_SAND, name: "sand", color: "#b8a15f" },
  { id: TILE_FOREST, name: "forest", color: "#456f3f" },
  { id: TILE_SNOW, name: "snow", color: "#d8e5e5" },
  { id: TILE_MARSH, name: "marsh", color: "#5d7660" },
  { id: TILE_ROAD, name: "road", color: "#8a7658" },
  { id: TILE_PATH, name: "path", color: "#9c7a4d" },
] as const;

const STYLE_BY_ID = new Map<number, TerrainStyle>(TERRAIN_STYLES.map((style) => [style.id, style]));

export function terrainStyle(id: number): TerrainStyle {
  return STYLE_BY_ID.get(id) ?? UNKNOWN_TERRAIN;
}

export function terrainColor(id: number): string {
  return terrainStyle(id).color;
}

export function terrainName(id: number): string {
  return terrainStyle(id).name;
}

export function knownTerrainIds(): number[] {
  return TERRAIN_STYLES.map((style) => style.id);
}

export function assertKnownTerrainIds(ids: Iterable<number>): void {
  for (const id of ids) {
    if (!STYLE_BY_ID.has(id)) {
      throw new RangeError(`No render color registered for terrain id ${id}`);
    }
  }
}
