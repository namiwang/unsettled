import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  SphereGeometry,
} from "three";

import type { LooseItemSnapshot } from "../../../runtime/items";
import type { ResourceNodeSnapshot } from "../../../runtime/world";
import type { StockpileZoneSnapshot } from "../../../runtime/zones";
import {
  pointInCullBounds,
  rectIntersectsCullBounds,
  type TileCullBounds,
} from "../../culling";
import type { RenderSnapshotView } from "../../snapshot-decoder";
import {
  DEFAULT_SEASON_MOOD,
  type SeasonMood,
  type SeasonMoodTarget,
  tintHexColorForMood,
} from "../lighting/season-mood";
import { setThreePickEntries, type ThreeEntityPickEntry } from "./pickable";

export const RESOURCE_MESH_CAPACITY = 1_200;
export const STOCKPILE_BOX_CAPACITY = 4_096;

export interface ResourceMeshDebugInfo {
  readonly resourceNodes: number;
  readonly looseItems: number;
  readonly stockpiles: number;
  readonly stockpileBoxes: number;
  readonly skippedCulled: number;
  readonly skippedOverCapacity: number;
  readonly drawCalls: number;
}

interface MeshBucket {
  readonly mesh: InstancedMesh<
    BoxGeometry | ConeGeometry | CylinderGeometry | SphereGeometry,
    MeshLambertMaterial
  >;
  readonly pickEntries: ThreeEntityPickEntry[];
  readonly baseColor: string;
  readonly moodTarget: SeasonMoodTarget;
  count: number;
}

const RESOURCE_COLORS: Readonly<Record<string, string>> = {
  "resource.ale": "#c9863a",
  "resource.berry": "#b84d68",
  "resource.clothing": "#8f668f",
  "resource.firewood": "#7d4e2c",
  "resource.fish": "#77a7bd",
  "resource.grain": "#c7a94f",
  "resource.herbs": "#65b78a",
  "resource.iron_ore": "#646a70",
  "resource.log": "#9b6a3f",
  "resource.plank": "#b48654",
  "resource.textile": "#bfa0c8",
  "resource.tool": "#7f8993",
  "resource.vegetable": "#7da85b",
  "resource.venison": "#9a5b4a",
};

const STOCKPILE_OFFSETS: readonly (readonly [number, number])[] = [
  [-0.16, -0.16],
  [0.16, -0.12],
  [-0.12, 0.16],
  [0.16, 0.16],
];

export class ResourceMeshes {
  readonly object = new Group();

  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private readonly treeTrunks = createBucket(
    "resource-tree-trunks",
    new CylinderGeometry(0.055, 0.075, 0.36, 6),
    "#704a2f",
    "tree",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly treeCrowns = createBucket(
    "resource-tree-crowns",
    new ConeGeometry(0.28, 0.62, 7),
    "#2f5d3a",
    "tree",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly berryBushes = createBucket(
    "resource-berry-bushes",
    new SphereGeometry(0.24, 7, 5),
    "#67a65d",
    "tree",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly saplings = createBucket(
    "resource-saplings",
    new ConeGeometry(0.15, 0.36, 5),
    "#9ecf73",
    "tree",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly herbs = createBucket(
    "resource-herbs",
    new ConeGeometry(0.12, 0.24, 5),
    "#65b78a",
    "tree",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly looseItems = createBucket(
    "resource-loose-items",
    new BoxGeometry(0.3, 0.18, 0.3),
    "#9b6a3f",
    "resource",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly stockpileBases = createBucket(
    "resource-stockpile-bases",
    new BoxGeometry(1, 0.04, 1),
    "#c9a96e",
    "resource",
    RESOURCE_MESH_CAPACITY,
  );
  private readonly stockpileBoxes = createBucket(
    "resource-stockpile-boxes",
    new BoxGeometry(0.26, 0.18, 0.26),
    "#b48654",
    "resource",
    STOCKPILE_BOX_CAPACITY,
  );

  private readonly buckets: readonly MeshBucket[] = [
    this.treeTrunks,
    this.treeCrowns,
    this.berryBushes,
    this.saplings,
    this.herbs,
    this.looseItems,
    this.stockpileBases,
    this.stockpileBoxes,
  ];

  private debugInfo: ResourceMeshDebugInfo = {
    resourceNodes: 0,
    looseItems: 0,
    stockpiles: 0,
    stockpileBoxes: 0,
    skippedCulled: 0,
    skippedOverCapacity: 0,
    drawCalls: 0,
  };
  private currentMood: SeasonMood = DEFAULT_SEASON_MOOD;

  constructor() {
    this.object.name = "resources";
    for (const bucket of this.buckets) this.object.add(bucket.mesh);
  }

  update(
    snapshot: RenderSnapshotView,
    mood: SeasonMood = DEFAULT_SEASON_MOOD,
    cullBounds: TileCullBounds | null = null,
  ): void {
    this.currentMood = mood;
    for (const bucket of this.buckets) {
      bucket.count = 0;
      bucket.pickEntries.length = 0;
      setBucketMaterialMood(bucket, mood);
    }

    let skippedOverCapacity = 0;
    let skippedCulled = 0;
    let visibleResourceNodes = 0;
    let visibleLooseItems = 0;
    let visibleStockpiles = 0;
    for (const node of snapshot.resourceNodes as readonly ResourceNodeSnapshot[]) {
      if (!pointInCullBounds(cullBounds, node.tileX, node.tileY)) {
        skippedCulled += 1;
        continue;
      }
      visibleResourceNodes += 1;
      skippedOverCapacity += this.writeResourceNode(node);
    }
    for (const item of snapshot.looseItems as readonly LooseItemSnapshot[]) {
      if (!pointInCullBounds(cullBounds, item.tileX, item.tileY)) {
        skippedCulled += 1;
        continue;
      }
      visibleLooseItems += 1;
      skippedOverCapacity += this.writeLooseItem(item);
    }
    let stockpileBoxes = 0;
    for (const stockpile of snapshot.stockpiles as readonly StockpileZoneSnapshot[]) {
      if (!rectIntersectsCullBounds(cullBounds, stockpile.x, stockpile.y, stockpile.w, stockpile.h)) {
        skippedCulled += 1;
        continue;
      }
      visibleStockpiles += 1;
      skippedOverCapacity += this.writeStockpileBase(stockpile);
      const result = this.writeStockpileBoxes(stockpile);
      skippedOverCapacity += result.skipped;
      stockpileBoxes += result.written;
    }

    let drawCalls = 0;
    for (const bucket of this.buckets) {
      bucket.mesh.count = bucket.count;
      bucket.mesh.instanceMatrix.needsUpdate = true;
      if (bucket.mesh.instanceColor) bucket.mesh.instanceColor.needsUpdate = true;
      if (bucket.count > 0) {
        drawCalls += 1;
        bucket.mesh.computeBoundingSphere();
      }
      setThreePickEntries(bucket.mesh, bucket.pickEntries);
    }

    this.debugInfo = {
      resourceNodes: visibleResourceNodes,
      looseItems: visibleLooseItems,
      stockpiles: visibleStockpiles,
      stockpileBoxes,
      skippedCulled,
      skippedOverCapacity,
      drawCalls,
    };
  }

  pickableObjects(): readonly InstancedMesh[] {
    return this.buckets.map((bucket) => bucket.mesh);
  }

  getDebugInfo(): ResourceMeshDebugInfo {
    return { ...this.debugInfo };
  }

  dispose(): void {
    for (const bucket of this.buckets) {
      bucket.mesh.geometry.dispose();
      if (Array.isArray(bucket.mesh.material)) {
        for (const material of bucket.mesh.material) material.dispose();
      } else {
        bucket.mesh.material.dispose();
      }
    }
    this.object.clear();
  }

  private writeResourceNode(node: ResourceNodeSnapshot): number {
    const centerX = node.tileX + 0.5;
    const centerZ = node.tileY + 0.5;
    const healthScale = Math.max(0.35, node.hits / Math.max(1, node.maxHits));
    const entry: ThreeEntityPickEntry = {
      kind: "resource-node",
      id: node.id,
      tileX: node.tileX,
      tileY: node.tileY,
    };

    if (node.kind === "tree") {
      const skippedTrunk = this.writeInstance(this.treeTrunks, entry, {
        x: centerX,
        y: 0.18,
        z: centerZ,
        scaleX: 1,
        scaleY: healthScale,
        scaleZ: 1,
      });
      const skippedCrown = this.writeInstance(this.treeCrowns, entry, {
        x: centerX,
        y: 0.55 * healthScale,
        z: centerZ,
        scaleX: healthScale,
        scaleY: healthScale,
        scaleZ: healthScale,
      });
      return skippedTrunk + skippedCrown;
    }

    if (node.kind === "berryBush") {
      return this.writeInstance(this.berryBushes, entry, {
        x: centerX,
        y: 0.18,
        z: centerZ,
        scaleX: healthScale,
        scaleY: Math.max(0.6, healthScale),
        scaleZ: healthScale,
      });
    }

    if (node.kind === "sapling") {
      return this.writeInstance(this.saplings, entry, { x: centerX, y: 0.18, z: centerZ });
    }

    return this.writeInstance(this.herbs, entry, { x: centerX, y: 0.12, z: centerZ });
  }

  private writeLooseItem(item: LooseItemSnapshot): number {
    const entry: ThreeEntityPickEntry = {
      kind: "loose-item",
      id: item.id,
      tileX: item.tileX,
      tileY: item.tileY,
    };
    const scale = Math.min(1.8, 0.85 + item.count * 0.08);
    return this.writeInstance(this.looseItems, entry, {
      x: item.tileX + 0.5,
      y: 0.11,
      z: item.tileY + 0.5,
      scaleX: scale,
      scaleY: Math.min(1.4, scale),
      scaleZ: scale,
      color: resourceColor(item.resourceId),
    });
  }

  private writeStockpileBase(stockpile: StockpileZoneSnapshot): number {
    const entry: ThreeEntityPickEntry = {
      kind: "stockpile",
      id: stockpile.id,
      tileX: stockpile.x,
      tileY: stockpile.y,
    };
    return this.writeInstance(this.stockpileBases, entry, {
      x: stockpile.x + stockpile.w / 2,
      y: 0.025,
      z: stockpile.y + stockpile.h / 2,
      scaleX: stockpile.w,
      scaleY: 1,
      scaleZ: stockpile.h,
      color: "#c9a96e",
    });
  }

  private writeStockpileBoxes(stockpile: StockpileZoneSnapshot): {
    readonly written: number;
    readonly skipped: number;
  } {
    let written = 0;
    let skipped = 0;
    for (let slotIndex = 0; slotIndex < stockpile.slots.length; slotIndex += 1) {
      const slot = stockpile.slots[slotIndex];
      if (!slot?.resourceId || slot.count <= 0) continue;
      const tileX = stockpile.x + (slotIndex % stockpile.w);
      const tileY = stockpile.y + Math.trunc(slotIndex / stockpile.w);
      const boxCount = stockpileVisualBoxCount(slot.count);
      for (let boxIndex = 0; boxIndex < boxCount; boxIndex += 1) {
        const offset =
          STOCKPILE_OFFSETS[boxIndex % STOCKPILE_OFFSETS.length] ?? STOCKPILE_OFFSETS[0];
        const level = Math.trunc(boxIndex / STOCKPILE_OFFSETS.length);
        const entry: ThreeEntityPickEntry = {
          kind: "stockpile",
          id: stockpile.id,
          tileX,
          tileY,
        };
        const result = this.writeInstance(this.stockpileBoxes, entry, {
          x: tileX + 0.5 + (offset?.[0] ?? 0),
          y: 0.14 + level * 0.18,
          z: tileY + 0.5 + (offset?.[1] ?? 0),
          color: resourceColor(slot.resourceId),
        });
        if (result > 0) skipped += result;
        else written += 1;
      }
    }
    return { written, skipped };
  }

  private writeInstance(
    bucket: MeshBucket,
    entry: ThreeEntityPickEntry,
    transform: {
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly scaleX?: number;
      readonly scaleY?: number;
      readonly scaleZ?: number;
      readonly color?: string;
    },
  ): number {
    if (bucket.count >= bucket.mesh.instanceMatrix.count) return 1;
    const index = bucket.count;
    this.dummy.position.set(transform.x, transform.y, transform.z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(transform.scaleX ?? 1, transform.scaleY ?? 1, transform.scaleZ ?? 1);
    this.dummy.updateMatrix();
    bucket.mesh.setMatrixAt(index, this.dummy.matrix);
    if (transform.color) {
      this.color.set(tintHexColorForMood(transform.color, this.currentMood, "resource"));
      bucket.mesh.setColorAt(index, this.color);
    }
    bucket.pickEntries[index] = entry;
    bucket.count += 1;
    return 0;
  }
}

export function stockpileVisualBoxCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.max(1, Math.min(8, Math.ceil(count / 10)));
}

export function resourceColor(resourceId: string): string {
  return RESOURCE_COLORS[resourceId] ?? "#9b6a3f";
}

function createBucket(
  name: string,
  geometry: BoxGeometry | ConeGeometry | CylinderGeometry | SphereGeometry,
  color: string,
  moodTarget: SeasonMoodTarget,
  capacity: number,
): MeshBucket {
  geometry.name = name + "-geometry";
  const material = new MeshLambertMaterial({ color, flatShading: true });
  material.name = name + "-material";
  const mesh = new InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.count = 0;
  mesh.frustumCulled = true;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  const pickEntries: ThreeEntityPickEntry[] = [];
  setThreePickEntries(mesh, pickEntries);
  return { mesh, pickEntries, baseColor: color, moodTarget, count: 0 };
}

function setBucketMaterialMood(bucket: MeshBucket, mood: SeasonMood): void {
  bucket.mesh.material.color.set(tintHexColorForMood(bucket.baseColor, mood, bucket.moodTarget));
}
