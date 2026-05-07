import type { ContentBundle } from "../engine/content/schema";
import { createSim } from "../engine/ecs";
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  type DecodedSave,
  deserializeSnapshotSave,
  serializeSnapshot,
} from "../engine/persistence";
import type { SnapshotRuntimeState, SnapshotState } from "../engine/snapshot";

export interface ScenarioManifest {
  readonly id: string;
  readonly name: string;
  readonly contentVersion: string;
  readonly seed: string | number;
  readonly width: number;
  readonly height: number;
  readonly citizens: number;
  readonly startTick: number;
  readonly startingStock: Record<string, number>;
  readonly startingNeeds?: {
    readonly hunger?: number;
    readonly cold?: number;
  };
  readonly snapshot?: {
    readonly saveSchemaVersion?: number;
  };
  readonly requiredBuildings?: readonly string[];
  readonly success?: {
    readonly surviveDays: number;
    readonly minimumLivingCitizens: number;
  };
}

export interface LoadedScenario {
  readonly manifest: ScenarioManifest;
  readonly saveBytes: Uint8Array;
  readonly decoded: DecodedSave;
  readonly snapshot: SnapshotState;
}

type StockpileSnapshot = SnapshotRuntimeState["stockpiles"][number];

export function loadScenarioSnapshot(
  manifest: ScenarioManifest,
  contentBundle: ContentBundle,
): LoadedScenario {
  const startingSnapshot = materializeScenarioSnapshot(manifest, contentBundle);
  const saveBytes = serializeSnapshot(startingSnapshot, {
    saveSchemaVersion: manifest.snapshot?.saveSchemaVersion ?? CURRENT_SAVE_SCHEMA_VERSION,
  });
  const decoded = deserializeSnapshotSave(saveBytes);
  return { manifest, saveBytes, decoded, snapshot: decoded.snapshot };
}

export function materializeScenarioSnapshot(
  manifest: ScenarioManifest,
  contentBundle: ContentBundle,
): SnapshotState {
  const sim = createSim({
    seed: seedFromManifest(manifest.seed),
    contentVersion: manifest.contentVersion,
    contentBundle,
    width: manifest.width,
    height: manifest.height,
    citizenCount: manifest.citizens,
    autonomousJobs: true,
    defaultStockpile: true,
  });
  try {
    const snapshot = sim.takeSnapshot().state;
    return applyStartingNeeds(
      applyStartingStock({
        ...snapshot,
        tick: manifest.startTick,
        runtime: {
          ...snapshot.runtime,
          calendar: null,
          environment: null,
          notifications: [],
          notificationSnoozes: [],
        },
      },
      manifest.startingStock),
      manifest.startingNeeds,
    );
  } finally {
    sim.dispose();
  }
}

function applyStartingNeeds(
  snapshot: SnapshotState,
  startingNeeds: ScenarioManifest["startingNeeds"],
): SnapshotState {
  if (!startingNeeds) return snapshot;
  return {
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      citizenNeeds: snapshot.runtime.citizenNeeds.map((needs) => ({
        ...needs,
        ...(startingNeeds.hunger !== undefined ? { hunger: clampNeed(startingNeeds.hunger, 25) } : {}),
        ...(startingNeeds.cold !== undefined ? { cold: clampNeed(startingNeeds.cold, 20) } : {}),
      })),
    },
  };
}

function applyStartingStock(
  snapshot: SnapshotState,
  startingStock: Record<string, number>,
): SnapshotState {
  const [firstStockpile, ...restStockpiles] = snapshot.runtime.stockpiles;
  if (!firstStockpile) throw new Error("scenario requires a starter stockpile");

  const stockLines = Object.entries(startingStock)
    .map(([resourceId, count]) => ({ resourceId, count: Math.trunc(count) }))
    .filter((line) => Number.isFinite(line.count) && line.resourceId.length > 0 && line.count > 0)
    .sort((left, right) => left.resourceId.localeCompare(right.resourceId));
  if (stockLines.length > firstStockpile.slots.length) {
    throw new Error("scenario starting stock does not fit in starter stockpile");
  }

  const slots = firstStockpile.slots.map((slot, index) => {
    const stock = stockLines[index];
    return stock ? { resourceId: stock.resourceId, count: stock.count } : { ...slot };
  });
  const updatedFirst: StockpileSnapshot = { ...firstStockpile, slots };

  return {
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      stockpiles: [updatedFirst, ...restStockpiles],
    },
  };
}

function seedFromManifest(seed: string | number): bigint {
  return typeof seed === "number" ? BigInt(Math.trunc(seed)) : BigInt(seed);
}

function clampNeed(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}