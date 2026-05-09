import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
} from "three";

import type { BuildingSnapshot } from "../../../runtime/sim";
import { rectIntersectsCullBounds, type TileCullBounds } from "../../culling";
import type { RenderSnapshotView } from "../../snapshot-decoder";
import { DEFAULT_SEASON_MOOD, type SeasonMood, tintHexColorForMood } from "../lighting/season-mood";
import { setThreePickEntries, type ThreeEntityPickEntry } from "./pickable";

export const BUILDING_MESH_TYPE_CAPACITY = 256;

export interface BuildingMeshSpec {
  readonly defId: string;
  readonly label: string;
  readonly baseColor: string;
  readonly height: number;
  readonly silhouette: BuildingSilhouette;
}

export type BuildingSilhouette =
  | "cottage"
  | "road"
  | "workshop"
  | "hut"
  | "pier"
  | "field"
  | "storage"
  | "market"
  | "chapel"
  | "school"
  | "dock";

type BuildingStateName = BuildingSnapshot["state"];

export interface BuildingStateVisual {
  readonly color: string;
  readonly heightScale: number;
  readonly label: "foundation" | "framing" | "complete";
}

export interface BuildingMeshesDebugInfo {
  readonly buildingCount: number;
  readonly activeTypeCount: number;
  readonly skippedCulled: number;
  readonly skippedOverCapacity: number;
  readonly drawCalls: number;
  readonly registeredTypes: readonly string[];
}

export const BUILDING_MESH_SPECS: Readonly<Record<string, BuildingMeshSpec>> = {
  "building.blacksmith": {
    defId: "building.blacksmith",
    label: "Blacksmith",
    baseColor: "#735041",
    height: 0.9,
    silhouette: "workshop",
  },
  "building.brewer": {
    defId: "building.brewer",
    label: "Brewer",
    baseColor: "#806346",
    height: 0.78,
    silhouette: "workshop",
  },
  "building.chapel": {
    defId: "building.chapel",
    label: "Chapel",
    baseColor: "#d0c4a2",
    height: 1.35,
    silhouette: "chapel",
  },
  "building.crop_field": {
    defId: "building.crop_field",
    label: "Crop Field",
    baseColor: "#6f8e49",
    height: 0.06,
    silhouette: "field",
  },
  "building.dirt_road": {
    defId: "building.dirt_road",
    label: "Dirt Road",
    baseColor: "#8a7658",
    height: 0.035,
    silhouette: "road",
  },
  "building.fisher": {
    defId: "building.fisher",
    label: "Fisher Pier",
    baseColor: "#9b7b55",
    height: 0.22,
    silhouette: "pier",
  },
  "building.forager": {
    defId: "building.forager",
    label: "Forager Hut",
    baseColor: "#7e6a45",
    height: 0.72,
    silhouette: "hut",
  },
  "building.forester": {
    defId: "building.forester",
    label: "Forester Hut",
    baseColor: "#5f7443",
    height: 0.82,
    silhouette: "hut",
  },
  "building.granary": {
    defId: "building.granary",
    label: "Granary",
    baseColor: "#8d7a47",
    height: 1.05,
    silhouette: "storage",
  },
  "building.healer_house": {
    defId: "building.healer_house",
    label: "Healer House",
    baseColor: "#7f8c8b",
    height: 0.88,
    silhouette: "cottage",
  },
  "building.herbalist_hut": {
    defId: "building.herbalist_hut",
    label: "Herbalist Hut",
    baseColor: "#5d8a69",
    height: 0.76,
    silhouette: "hut",
  },
  "building.hunter": {
    defId: "building.hunter",
    label: "Hunter Lodge",
    baseColor: "#6f5d42",
    height: 0.78,
    silhouette: "hut",
  },
  "building.market": {
    defId: "building.market",
    label: "Market",
    baseColor: "#b08b55",
    height: 0.72,
    silhouette: "market",
  },
  "building.sawmill": {
    defId: "building.sawmill",
    label: "Sawmill",
    baseColor: "#8a623f",
    height: 0.82,
    silhouette: "workshop",
  },
  "building.school": {
    defId: "building.school",
    label: "School",
    baseColor: "#b89b65",
    height: 0.95,
    silhouette: "school",
  },
  "building.tailor": {
    defId: "building.tailor",
    label: "Tailor",
    baseColor: "#8f668f",
    height: 0.8,
    silhouette: "workshop",
  },
  "building.timber_cottage": {
    defId: "building.timber_cottage",
    label: "Timber Cottage",
    baseColor: "#8a5d3b",
    height: 0.82,
    silhouette: "cottage",
  },
  "building.toolmaker": {
    defId: "building.toolmaker",
    label: "Toolmaker",
    baseColor: "#5f6872",
    height: 0.84,
    silhouette: "workshop",
  },
  "building.trader_dock": {
    defId: "building.trader_dock",
    label: "Trader Dock",
    baseColor: "#7c6754",
    height: 0.42,
    silhouette: "dock",
  },
  "building.woodcutter": {
    defId: "building.woodcutter",
    label: "Woodcutter",
    baseColor: "#7a5438",
    height: 0.76,
    silhouette: "workshop",
  },
};

export const BUILDING_STATE_VISUALS: Record<BuildingStateName, BuildingStateVisual> = {
  blueprint: { color: "#d8c28a", heightScale: 0.1, label: "foundation" },
  "under-construction-25": { color: "#b98a55", heightScale: 0.35, label: "framing" },
  "under-construction-50": { color: "#c69a63", heightScale: 0.55, label: "framing" },
  "under-construction-75": { color: "#d2aa70", heightScale: 0.75, label: "framing" },
  built: { color: "#ffffff", heightScale: 1, label: "complete" },
};

const CROP_PHASE_COLORS: Record<NonNullable<BuildingSnapshot["cropPhase"]>, string> = {
  fallow: "#6f5230",
  planted: "#6a8742",
  growing: "#528e49",
  harvestable: "#ab8e3e",
};

const DEFAULT_SPEC: BuildingMeshSpec = {
  defId: "building.unknown",
  label: "Unknown",
  baseColor: "#8a5d3b",
  height: 0.75,
  silhouette: "workshop",
};

interface TypeMesh {
  readonly spec: BuildingMeshSpec;
  readonly mesh: InstancedMesh<BoxGeometry, MeshLambertMaterial>;
  readonly pickEntries: ThreeEntityPickEntry[];
  count: number;
}

export class BuildingMeshes {
  readonly object = new Group();

  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private readonly meshesByType = new Map<string, TypeMesh>();
  private debugInfo: BuildingMeshesDebugInfo = {
    buildingCount: 0,
    activeTypeCount: 0,
    skippedCulled: 0,
    skippedOverCapacity: 0,
    drawCalls: 0,
    registeredTypes: registeredBuildingMeshTypes(),
  };

  constructor(capacityPerType = BUILDING_MESH_TYPE_CAPACITY) {
    this.object.name = "buildings";
    for (const spec of Object.values(BUILDING_MESH_SPECS)) {
      this.createTypeMesh(spec, capacityPerType);
    }
  }

  update(
    snapshot: RenderSnapshotView,
    mood: SeasonMood = DEFAULT_SEASON_MOOD,
    cullBounds: TileCullBounds | null = null,
  ): void {
    const buildings = snapshot.buildings as readonly BuildingSnapshot[];
    for (const typeMesh of this.meshesByType.values()) {
      typeMesh.count = 0;
      typeMesh.pickEntries.length = 0;
    }

    let skippedOverCapacity = 0;
    let skippedCulled = 0;
    for (const building of buildings) {
      if (!rectIntersectsCullBounds(cullBounds, building.x, building.y, building.w, building.h)) {
        skippedCulled += 1;
        continue;
      }
      const typeMesh =
        this.meshesByType.get(building.defId) ??
        this.createTypeMesh(buildingMeshSpec(building.defId));
      if (typeMesh.count >= typeMesh.mesh.instanceMatrix.count) {
        skippedOverCapacity += 1;
        continue;
      }
      const index = typeMesh.count;
      const visual = buildingStateVisual(building);
      const height = Math.max(0.03, typeMesh.spec.height * visual.heightScale);
      this.dummy.position.set(
        building.x + building.w / 2,
        height / 2 + 0.02,
        building.y + building.h / 2,
      );
      this.dummy.rotation.set(0, rotationRadians(building.rotation), 0);
      this.dummy.scale.set(Math.max(0.12, building.w), height, Math.max(0.12, building.h));
      this.dummy.updateMatrix();
      typeMesh.mesh.setMatrixAt(index, this.dummy.matrix);
      this.color.set(tintHexColorForMood(visual.color, mood, "building"));
      typeMesh.mesh.setColorAt(index, this.color);
      typeMesh.pickEntries[index] = {
        kind: "building",
        id: building.id,
        tileX: building.deliveryTileX,
        tileY: building.deliveryTileY,
      };
      typeMesh.count += 1;
    }

    let activeTypeCount = 0;
    for (const typeMesh of this.meshesByType.values()) {
      typeMesh.mesh.count = typeMesh.count;
      typeMesh.mesh.instanceMatrix.needsUpdate = true;
      if (typeMesh.mesh.instanceColor) typeMesh.mesh.instanceColor.needsUpdate = true;
      if (typeMesh.count > 0) {
        activeTypeCount += 1;
        typeMesh.mesh.computeBoundingSphere();
      }
      setThreePickEntries(typeMesh.mesh, typeMesh.pickEntries);
    }

    this.debugInfo = {
      buildingCount: buildings.length - skippedOverCapacity - skippedCulled,
      activeTypeCount,
      skippedCulled,
      skippedOverCapacity,
      drawCalls: activeTypeCount,
      registeredTypes: registeredBuildingMeshTypes(),
    };
  }

  pickableObjects(): readonly InstancedMesh<BoxGeometry, MeshLambertMaterial>[] {
    return Array.from(this.meshesByType.values(), (typeMesh) => typeMesh.mesh);
  }

  getDebugInfo(): BuildingMeshesDebugInfo {
    return { ...this.debugInfo, registeredTypes: [...this.debugInfo.registeredTypes] };
  }

  getMeshForType(defId: string): InstancedMesh<BoxGeometry, MeshLambertMaterial> | null {
    return this.meshesByType.get(defId)?.mesh ?? null;
  }

  dispose(): void {
    for (const typeMesh of this.meshesByType.values()) {
      typeMesh.mesh.geometry.dispose();
      typeMesh.mesh.material.dispose();
    }
    this.meshesByType.clear();
    this.object.clear();
  }

  private createTypeMesh(spec: BuildingMeshSpec, capacity = BUILDING_MESH_TYPE_CAPACITY): TypeMesh {
    const geometry = createBuildingGeometry(spec);
    const material = new MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    material.name = `building-${spec.defId}`;
    const mesh = new InstancedMesh(geometry, material, capacity);
    mesh.name = spec.defId;
    mesh.count = 0;
    mesh.frustumCulled = true;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    const typeMesh: TypeMesh = { spec, mesh, pickEntries: [], count: 0 };
    this.meshesByType.set(spec.defId, typeMesh);
    this.object.add(mesh);
    setThreePickEntries(mesh, typeMesh.pickEntries);
    return typeMesh;
  }
}

export function registeredBuildingMeshTypes(): readonly string[] {
  return Object.keys(BUILDING_MESH_SPECS).sort();
}

export function buildingMeshSpec(defId: string): BuildingMeshSpec {
  return BUILDING_MESH_SPECS[defId] ?? { ...DEFAULT_SPEC, defId };
}

export function missingBuildingMeshTypes(defIds: readonly string[]): readonly string[] {
  const registered = new Set(registeredBuildingMeshTypes());
  return [...defIds].sort().filter((defId) => !registered.has(defId));
}

export function buildingStateVisual(
  building: Pick<BuildingSnapshot, "state" | "cropPhase" | "defId">,
): BuildingStateVisual {
  const stateVisual = BUILDING_STATE_VISUALS[building.state];
  if (building.state !== "built") return stateVisual;
  if (building.cropPhase) {
    return {
      color: CROP_PHASE_COLORS[building.cropPhase] ?? stateVisual.color,
      heightScale: stateVisual.heightScale,
      label: stateVisual.label,
    };
  }
  const spec = buildingMeshSpec(building.defId);
  return { ...stateVisual, color: spec.baseColor };
}

function createBuildingGeometry(spec: BuildingMeshSpec): BoxGeometry {
  const geometry = new BoxGeometry(1, 1, 1, 1, spec.silhouette === "chapel" ? 2 : 1, 1);
  geometry.name = `building-${spec.silhouette}`;
  return geometry;
}

function rotationRadians(rotation: BuildingSnapshot["rotation"]): number {
  return (rotation * Math.PI) / 180;
}
