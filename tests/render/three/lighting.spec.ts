import {
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  Scene,
  type WebGLRenderer,
} from "three";
import { describe, expect, it } from "vitest";

import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import { BuildingMeshes } from "../../../src/render/three/entities/BuildingMeshes";
import { CitizenMesh, type RenderCitizen } from "../../../src/render/three/entities/CitizenMesh";
import { ResourceMeshes } from "../../../src/render/three/entities/ResourceMeshes";
import {
  DEFAULT_DAY_CYCLE_TICKS_PER_DAY,
  sampleDayCycle,
} from "../../../src/render/three/lighting/day-cycle";
import {
  seasonMoodForSeason,
  tintHexColorForMood,
} from "../../../src/render/three/lighting/season-mood";
import {
  BlobShadowLayer,
  configureObjectShadowFlags,
  configureRendererShadowMaps,
  DEFAULT_SHADOW_QUALITY,
  normalizeShadowQuality,
  readStoredShadowQuality,
  writeStoredShadowQuality,
} from "../../../src/render/three/lighting/shadows";
import {
  AMBIENT_LIGHT_NAME,
  applySunLighting,
  createSunLightingRig,
  SUN_LIGHT_NAME,
} from "../../../src/render/three/lighting/sun";
import type { RendererFrameInput } from "../../../src/render/types";
import { TICKS_PER_DAY } from "../../../src/runtime/calendar";
import type { BuildingSnapshot } from "../../../src/runtime/sim";
import type { ResourceNodeSnapshot } from "../../../src/runtime/world";

describe("three lighting", () => {
  it("sets up directional sun and ambient lights", () => {
    const scene = new Scene();
    const rig = createSunLightingRig(scene);

    expect(rig.sunLight).toBeInstanceOf(DirectionalLight);
    expect(rig.sunLight.name).toBe(SUN_LIGHT_NAME);
    expect(rig.ambientLight.name).toBe(AMBIENT_LIGHT_NAME);
    expect(scene.children).toContain(rig.sunLight);
    expect(scene.children).toContain(rig.ambientLight);

    applySunLighting(rig, sampleDayCycle({ tick: TICKS_PER_DAY / 2 }), seasonMoodForSeason(1));
    expect(rig.sunLight.position.y).toBeGreaterThan(40);
    expect(rig.sunLight.intensity).toBeGreaterThan(rig.ambientLight.intensity);
  });

  it("maps tick modulo ticks-per-day to a smooth deterministic sun path", () => {
    expect(DEFAULT_DAY_CYCLE_TICKS_PER_DAY).toBe(TICKS_PER_DAY);

    const midnight = sampleDayCycle({ tick: 0, ticksPerDay: 60 });
    const morning = sampleDayCycle({ tick: 15, ticksPerDay: 60 });
    const noon = sampleDayCycle({ tick: 30, ticksPerDay: 60 });
    const wrapped = sampleDayCycle({ tick: 63, ticksPerDay: 60 });
    const unwrapped = sampleDayCycle({ tick: 3, ticksPerDay: 60 });
    const adjacent = sampleDayCycle({ tick: 16, ticksPerDay: 60 });

    expect(wrapped.progress).toBeCloseTo(unwrapped.progress);
    expect(morning.elevationRadians).toBeGreaterThan(midnight.elevationRadians);
    expect(noon.elevationRadians).toBeGreaterThan(morning.elevationRadians);
    expect(Math.abs(adjacent.elevationRadians - morning.elevationRadians)).toBeLessThan(0.12);
    expect(noon.direction.y).toBeGreaterThan(morning.direction.y);
  });

  it("applies season mood tints to building, tree/resource, and citizen materials", () => {
    const moods = [0, 1, 2, 3].map((season) => seasonMoodForSeason(season));
    expect(new Set(moods.map((mood) => mood.ambientColor)).size).toBe(4);
    expect(tintHexColorForMood("#808080", seasonMoodForSeason(2), "building")).not.toBe(
      tintHexColorForMood("#808080", seasonMoodForSeason(3), "building"),
    );

    const buildingMeshes = new BuildingMeshes();
    const resourceMeshes = new ResourceMeshes();
    const citizenMesh = new CitizenMesh(4);
    try {
      const autumn = seasonMoodForSeason("Autumn");
      buildingMeshes.update(snapshot({ buildings: [buildingAt(1)] }), autumn);
      const buildingColor = new Color();
      buildingMeshes.getMeshForType("building.timber_cottage")?.getColorAt(0, buildingColor);
      expect(`#${buildingColor.getHexString()}`).toBe(
        tintHexColorForMood("#8a5d3b", autumn, "building"),
      );

      const winter = seasonMoodForSeason("Winter");
      resourceMeshes.update(snapshot({ resourceNodes: [treeAt(2)] }), winter);
      const crown = resourceMeshes.object.getObjectByName("resource-tree-crowns");
      expect(crown).not.toBeNull();
      const crownMaterial = (crown as unknown as { material: { color: Color } }).material;
      expect(`#${crownMaterial.color.getHexString()}`).toBe(
        tintHexColorForMood("#2f5d3a", winter, "tree"),
      );

      const summer = seasonMoodForSeason("Summer");
      citizenMesh.update(snapshot({ citizens: [citizenAt(3)] }), frameInput(), summer);
      const citizenColor = new Color();
      citizenMesh.mesh.getColorAt(0, citizenColor);
      expect(`#${citizenColor.getHexString()}`).toBe(
        tintHexColorForMood("#6f6f6f", summer, "citizen"),
      );
    } finally {
      buildingMeshes.dispose();
      resourceMeshes.dispose();
      citizenMesh.dispose();
    }
  });

  it("updates blob shadows behind an off/blob/maps quality flag", () => {
    expect(normalizeShadowQuality("maps")).toBe("maps");
    expect(normalizeShadowQuality("bad")).toBe(DEFAULT_SHADOW_QUALITY);

    const storage = mapStorage();
    writeStoredShadowQuality(storage, "maps");
    expect(readStoredShadowQuality(storage)).toBe("maps");

    const shadows = new BlobShadowLayer();
    try {
      shadows.update(
        snapshot({
          buildings: [buildingAt(1)],
          citizens: [citizenAt(2), citizenAt(3, { atHome: true })],
        }),
        frameInput(),
        "blob",
      );
      expect(shadows.getDebugInfo()).toMatchObject({
        visible: true,
        buildingShadows: 1,
        citizenShadows: 1,
        drawCalls: 2,
      });

      shadows.update(
        snapshot({ buildings: [buildingAt(1)], citizens: [citizenAt(2)] }),
        null,
        "off",
      );
      expect(shadows.getDebugInfo()).toMatchObject({
        visible: false,
        buildingShadows: 0,
        citizenShadows: 0,
        drawCalls: 0,
      });
    } finally {
      shadows.dispose();
    }
  });

  it("configures low-resolution shadow maps only when maps quality is selected", () => {
    const renderer = { shadowMap: { enabled: false, autoUpdate: false, type: 0 } } as WebGLRenderer;
    configureRendererShadowMaps(renderer, "maps");
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(renderer.shadowMap.autoUpdate).toBe(true);

    configureRendererShadowMaps(renderer, "blob");
    expect(renderer.shadowMap.enabled).toBe(false);

    const group = new Group();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    group.add(mesh);
    configureObjectShadowFlags(group, "maps", { cast: true, receive: true });
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    configureObjectShadowFlags(group, "off", { cast: true, receive: true });
    expect(mesh.castShadow).toBe(false);
    expect(mesh.receiveShadow).toBe(false);
  });
});

function snapshot(input: {
  readonly citizens?: readonly RenderCitizen[];
  readonly resourceNodes?: readonly ResourceNodeSnapshot[];
  readonly buildings?: readonly BuildingSnapshot[];
}): RenderSnapshotView {
  return {
    tick: 1,
    width: 32,
    height: 32,
    terrain: new Uint8Array(32 * 32),
    citizens: input.citizens ?? [],
    resourceNodes: input.resourceNodes ?? [],
    looseItems: [],
    stockpiles: [],
    buildings: input.buildings ?? [],
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}

function frameInput(): RendererFrameInput {
  return {
    runtime: null,
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 320, height: 240, dpr: 1, bufferWidth: 320, bufferHeight: 240 },
    overlays: 0,
    hover: null,
    picked: null,
    selectedCitizenIds: [],
    selectedBuildingId: null,
    tickAlpha: 0.5,
    pathOverlayHeld: false,
    placementGhost: null,
    shadowQuality: "blob",
  };
}

function citizenAt(id: number, overrides: Partial<RenderCitizen> = {}): RenderCitizen {
  return {
    id,
    tileX: overrides.tileX ?? 2,
    tileY: overrides.tileY ?? 3,
    prevTileX: overrides.prevTileX ?? 2,
    prevTileY: overrides.prevTileY ?? 3,
    lifeStage: overrides.lifeStage ?? "adult",
    professionId: overrides.professionId ?? "profession.laborer",
    atHome: overrides.atHome ?? false,
  };
}

function treeAt(id: number): ResourceNodeSnapshot {
  return {
    id,
    kind: "tree",
    tileX: 4,
    tileY: 5,
    hits: 6,
    maxHits: 6,
    dropResource: "resource.log",
    dropCount: 1,
    createdTick: 0,
    matureTick: null,
  };
}

function buildingAt(id: number): BuildingSnapshot {
  return {
    id,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    x: 8,
    y: 9,
    rotation: 0,
    w: 2,
    h: 2,
    state: "built",
    progress: 100,
    laborDone: 0,
    laborRequired: 0,
    capacity: 4,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 0,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 4,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 8,
    deliveryTileY: 9,
    footprintTiles: [
      { x: 8, y: 9 },
      { x: 9, y: 9 },
      { x: 8, y: 10 },
      { x: 9, y: 10 },
    ],
    buildCost: [],
    reservations: [],
  };
}

function mapStorage(): {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
} {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}
