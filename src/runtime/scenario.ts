import { deflate, inflate } from "pako";

import type { ContentBundle } from "../engine/content/schema";
import { createSim } from "../engine/ecs";
import {
  CURRENT_SAVE_SCHEMA_VERSION,
  type DecodedSave,
  deserializeSnapshotSave,
  serializeSnapshot,
} from "../engine/persistence";
import { createRng } from "../engine/rng";
import type { SnapshotRuntimeState, SnapshotState } from "../engine/snapshot";
import { TICKS_PER_YEAR } from "./calendar";
import { RESOURCE_BERRY, RESOURCE_HERBS, RESOURCE_LOG } from "./resources";
import {
  type ClimateRegion,
  generateTerrain,
  normalizeClimateRegion,
  TILE_FOREST,
  TILE_WATER,
} from "./world";

export const SCENARIO_JSON_SCHEMA_VERSION = 1;
export const SCENARIO_MAP_WIDTH = 64;
export const SCENARIO_MAP_HEIGHT = 64;
export const SCENARIO_SUPPORTED_MAX_SIZE = 384;
export const SCENARIO_EXPERIMENTAL_MAX_SIZE = 512;
export const SCENARIO_PREVIEW_WIDTH = 32;
export const SCENARIO_PREVIEW_HEIGHT = 32;
export const DEFAULT_SCENARIO_SEED_TEXT = "20240509";
export const MAX_SCENARIO_SEED = 0xffffffffffffffffn;
export const SCENARIO_EXPORT_FILE_NAME = "scenario.json";
export const SCENARIO_SHARE_FRAGMENT_KEY = "scenario";
export const SCENARIO_SHARE_URL_LENGTH_LIMIT = 4096;

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export interface StartingResourceSettings {
  readonly logs: number;
  readonly food: number;
  readonly herbs: number;
}

export interface ScenarioEditorSettings {
  readonly name: string;
  readonly seed: string;
  readonly width: number;
  readonly height: number;
  readonly startingResources: StartingResourceSettings;
  readonly citizenCount: number;
  readonly citizenAges: readonly number[];
  readonly climate: ClimateRegion;
}

export interface ScenarioManifest {
  readonly schemaVersion?: number;
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly extends?: string;
  readonly contentVersion: string;
  readonly seed: string | number;
  readonly width: number;
  readonly height: number;
  readonly citizens: number;
  readonly citizenAges?: readonly number[];
  readonly climate?: ClimateRegion | string;
  readonly world?: {
    readonly maxSize?: number;
    readonly experimental512?: boolean;
  };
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

export interface ScenarioPreview {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
  readonly seed: string;
  readonly seedValid: boolean;
  readonly counts: {
    readonly grass: number;
    readonly forest: number;
    readonly water: number;
  };
  readonly walkablePercent: number;
}

export type ScenarioSeedParseResult =
  | { readonly ok: true; readonly value: bigint; readonly text: string }
  | { readonly ok: false; readonly error: "empty" | "format" | "range" };

export type ScenarioManifestParseResult =
  | { readonly ok: true; readonly manifest: ScenarioManifest }
  | { readonly ok: false; readonly error: string };

export interface ScenarioShareUrl {
  readonly url: string;
  readonly fragment: string;
  readonly length: number;
  readonly overLimit: boolean;
}

export const DEFAULT_SCENARIO_EDITOR_SETTINGS: ScenarioEditorSettings = {
  name: "Custom Settlement",
  seed: DEFAULT_SCENARIO_SEED_TEXT,
  width: SCENARIO_MAP_WIDTH,
  height: SCENARIO_MAP_HEIGHT,
  startingResources: {
    logs: 80,
    food: 60,
    herbs: 12,
  },
  citizenCount: 5,
  citizenAges: [2, 2, 3, 4, 6],
  climate: "temperate",
};

const DEFAULT_CITIZEN_AGE_PATTERN = [2, 2, 3, 4, 6, 8, 10, 1, 12, 5, 7, 9] as const;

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
  const climate = normalizeClimateRegion(manifest.climate);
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
    const scenarioSnapshot: SnapshotState = {
      ...snapshot,
      tick: normalizeTick(manifest.startTick),
      runtime: {
        ...snapshot.runtime,
        calendar: null,
        environment: null,
        scenario: scenarioRuntimeFromManifest(manifest, climate),
        notifications: [],
        notificationSnoozes: [],
      },
    };
    return applyCitizenAges(
      applyStartingNeeds(
        applyStartingStock(scenarioSnapshot, manifest.startingStock),
        manifest.startingNeeds,
      ),
      manifest.citizenAges,
    );
  } finally {
    sim.dispose();
  }
}

export function buildScenarioManifest(
  settings: ScenarioEditorSettings,
  contentVersion: string,
): ScenarioManifest {
  const normalized = normalizeScenarioEditorSettings(settings);
  const seed = parseScenarioSeed(normalized.seed);
  if (!seed.ok) throw new Error("invalid scenario seed");
  return {
    schemaVersion: SCENARIO_JSON_SCHEMA_VERSION,
    id: "scenario.editor.custom",
    name: normalized.name,
    description: "Custom scenario created in the in-browser scenario editor.",
    contentVersion,
    seed: seed.text,
    width: normalized.width,
    height: normalized.height,
    citizens: normalized.citizenCount,
    citizenAges: normalized.citizenAges,
    climate: normalized.climate,
    startTick: 0,
    snapshot: {
      saveSchemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    },
    startingStock: {
      [RESOURCE_BERRY]: normalized.startingResources.food,
      [RESOURCE_HERBS]: normalized.startingResources.herbs,
      [RESOURCE_LOG]: normalized.startingResources.logs,
    },
    startingNeeds: {
      hunger: 0,
      cold: 0,
    },
  };
}

export function normalizeScenarioEditorSettings(
  settings: ScenarioEditorSettings,
): ScenarioEditorSettings {
  const citizenCount = clampInteger(settings.citizenCount, 1, 12);
  return {
    name: normalizeScenarioName(settings.name),
    seed: settings.seed.trim(),
    width: clampInteger(settings.width, 16, 256),
    height: clampInteger(settings.height, 16, 256),
    startingResources: {
      logs: clampInteger(settings.startingResources.logs, 0, 300),
      food: clampInteger(settings.startingResources.food, 0, 300),
      herbs: clampInteger(settings.startingResources.herbs, 0, 120),
    },
    citizenCount,
    citizenAges: normalizeCitizenAges(settings.citizenAges, citizenCount),
    climate: normalizeClimateRegion(settings.climate),
  };
}

export function normalizeCitizenAges(
  ages: readonly number[] | undefined,
  count: number,
): readonly number[] {
  const normalizedCount = clampInteger(count, 1, 12);
  const output: number[] = [];
  for (let index = 0; index < normalizedCount; index += 1) {
    const fallback =
      DEFAULT_CITIZEN_AGE_PATTERN[index % DEFAULT_CITIZEN_AGE_PATTERN.length] ??
      DEFAULT_CITIZEN_AGE_PATTERN[0];
    output.push(clampInteger(ages?.[index] ?? fallback, 0, 14));
  }
  return output;
}

export function parseScenarioSeed(seed: string | number | bigint): ScenarioSeedParseResult {
  const text = typeof seed === "string" ? seed.trim() : String(seed);
  if (text.length === 0) return { ok: false, error: "empty" };
  if (!/^\d+$/.test(text)) return { ok: false, error: "format" };
  const value = BigInt(text);
  if (value > MAX_SCENARIO_SEED) return { ok: false, error: "range" };
  return { ok: true, value, text: value.toString() };
}

export function generateScenarioPreview(settings: ScenarioEditorSettings): ScenarioPreview {
  const normalized = normalizeScenarioEditorSettings(settings);
  const seed = parseScenarioSeed(normalized.seed);
  const seedValue = seed.ok ? seed.value : BigInt(DEFAULT_SCENARIO_SEED_TEXT);
  const terrain = generateTerrain(createRng(seedValue), {
    width: normalized.width,
    height: normalized.height,
  });
  const cells = new Uint8Array(SCENARIO_PREVIEW_WIDTH * SCENARIO_PREVIEW_HEIGHT);
  const counts = { grass: 0, forest: 0, water: 0 };
  for (const terrainId of terrain.cells) {
    if (terrainId === TILE_WATER) counts.water += 1;
    else if (terrainId === TILE_FOREST) counts.forest += 1;
    else counts.grass += 1;
  }
  for (let y = 0; y < SCENARIO_PREVIEW_HEIGHT; y += 1) {
    for (let x = 0; x < SCENARIO_PREVIEW_WIDTH; x += 1) {
      const sourceX = Math.min(
        terrain.width - 1,
        Math.trunc((x * terrain.width) / SCENARIO_PREVIEW_WIDTH),
      );
      const sourceY = Math.min(
        terrain.height - 1,
        Math.trunc((y * terrain.height) / SCENARIO_PREVIEW_HEIGHT),
      );
      cells[y * SCENARIO_PREVIEW_WIDTH + x] = terrain.get(sourceX, sourceY);
    }
  }
  const total = terrain.width * terrain.height;
  return {
    width: SCENARIO_PREVIEW_WIDTH,
    height: SCENARIO_PREVIEW_HEIGHT,
    cells,
    seed: seed.ok ? seed.text : normalized.seed,
    seedValid: seed.ok,
    counts,
    walkablePercent: total === 0 ? 0 : Math.round(((counts.grass + counts.forest) / total) * 100),
  };
}

export function serializeScenarioManifest(manifest: ScenarioManifest): string {
  return JSON.stringify(sortJsonValue(manifest), null, 2);
}

export function exportScenarioManifestJson(manifest: ScenarioManifest): string {
  return serializeScenarioManifest(manifest);
}

export function importScenarioManifestJson(text: string): ScenarioManifestParseResult {
  return parseScenarioManifestJson(text);
}

export function encodeScenarioSharePayload(manifest: ScenarioManifest): string {
  const bytes = TEXT_ENCODER.encode(serializeScenarioManifest(manifest));
  return bytesToBase64Url(deflate(bytes, { level: 9 }));
}

export function decodeScenarioSharePayload(payload: string): ScenarioManifestParseResult {
  try {
    const compressed = base64UrlToBytes(payload.trim());
    const json = TEXT_DECODER.decode(inflate(compressed));
    return parseScenarioManifestJson(json);
  } catch (error) {
    return {
      ok: false,
      error: `scenario share URL could not be decoded: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

export function buildScenarioShareFragment(manifest: ScenarioManifest): string {
  const payload = encodeScenarioSharePayload(manifest);
  return `#${SCENARIO_SHARE_FRAGMENT_KEY}=${encodeURIComponent(payload)}`;
}

export function parseScenarioShareFragment(fragment: string): ScenarioManifestParseResult | null {
  const hash = fragment.startsWith("#") ? fragment.slice(1) : fragment;
  if (hash.length === 0) return null;
  const params = new URLSearchParams(hash);
  const payload = params.get(SCENARIO_SHARE_FRAGMENT_KEY);
  return payload ? decodeScenarioSharePayload(payload) : null;
}

export function buildScenarioShareUrl(
  manifest: ScenarioManifest,
  pageUrl: string,
  lengthLimit = SCENARIO_SHARE_URL_LENGTH_LIMIT,
): ScenarioShareUrl {
  const fragment = buildScenarioShareFragment(manifest);
  const hashIndex = pageUrl.indexOf("#");
  const baseUrl = hashIndex >= 0 ? pageUrl.slice(0, hashIndex) : pageUrl;
  const url = `${baseUrl}${fragment}`;
  return {
    url,
    fragment,
    length: url.length,
    overLimit: url.length > lengthLimit,
  };
}

export function parseScenarioManifestJson(text: string): ScenarioManifestParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const record = asRecord(value);
  if (!record) return { ok: false, error: "scenario JSON must be an object" };
  const seedValue = record.seed;
  const seed =
    typeof seedValue === "string" || typeof seedValue === "number"
      ? seedValue
      : DEFAULT_SCENARIO_SEED_TEXT;
  const citizenCount = readInteger(record.citizens, DEFAULT_SCENARIO_EDITOR_SETTINGS.citizenCount);
  const description = readOptionalString(record.description);
  const extendsTarget = readOptionalString(record.extends);
  const startingNeeds = readStartingNeeds(record.startingNeeds);
  const world = readWorldOptions(record.world);
  const snapshot = readSnapshotOptions(record.snapshot);
  const requiredBuildings = readStringArray(record.requiredBuildings);
  const success = readSuccess(record.success);
  const width = readInteger(record.width, SCENARIO_MAP_WIDTH);
  const height = readInteger(record.height, SCENARIO_MAP_HEIGHT);
  const maxSize = scenarioMaxSize(world);
  if (width > maxSize || height > maxSize) {
    return {
      ok: false,
      error: `scenario map ${width}×${height} exceeds maxSize ${maxSize}; 512² requires world.experimental512`,
    };
  }
  const manifest: ScenarioManifest = {
    schemaVersion: readInteger(record.schemaVersion, SCENARIO_JSON_SCHEMA_VERSION),
    id: readString(record.id, "scenario.editor.custom"),
    name: readString(record.name, DEFAULT_SCENARIO_EDITOR_SETTINGS.name),
    ...(description !== undefined ? { description } : {}),
    ...(extendsTarget !== undefined ? { extends: extendsTarget } : {}),
    contentVersion: readString(record.contentVersion, "base@0.0.0"),
    seed,
    width,
    height,
    citizens: citizenCount,
    citizenAges: normalizeCitizenAges(readNumberArray(record.citizenAges), citizenCount),
    climate: normalizeClimateRegion(record.climate),
    ...(world !== undefined ? { world } : {}),
    startTick: readInteger(record.startTick, 0),
    startingStock: readNumberRecord(record.startingStock),
    ...(startingNeeds !== undefined ? { startingNeeds } : {}),
    ...(snapshot !== undefined ? { snapshot } : {}),
    ...(requiredBuildings !== undefined ? { requiredBuildings } : {}),
    ...(success !== undefined ? { success } : {}),
  };
  const parsedSeed = parseScenarioSeed(manifest.seed);
  if (!parsedSeed.ok) return { ok: false, error: "scenario seed is invalid" };
  return { ok: true, manifest: { ...manifest, seed: parsedSeed.text } };
}

export function scenarioSettingsFromManifest(manifest: ScenarioManifest): ScenarioEditorSettings {
  return normalizeScenarioEditorSettings({
    name: manifest.name,
    seed: String(manifest.seed),
    width: manifest.width,
    height: manifest.height,
    startingResources: {
      logs: manifest.startingStock[RESOURCE_LOG] ?? 0,
      food: manifest.startingStock[RESOURCE_BERRY] ?? 0,
      herbs: manifest.startingStock[RESOURCE_HERBS] ?? 0,
    },
    citizenCount: manifest.citizens,
    citizenAges: normalizeCitizenAges(manifest.citizenAges, manifest.citizens),
    climate: normalizeClimateRegion(manifest.climate),
  });
}

function applyCitizenAges(
  snapshot: SnapshotState,
  ages: readonly number[] | undefined,
): SnapshotState {
  const citizenIds = [...snapshot.citizens]
    .map((citizen) => citizen.id)
    .sort((left, right) => left - right);
  if (citizenIds.length === 0) return snapshot;
  const normalizedAges = normalizeCitizenAges(ages, citizenIds.length);
  const ageByCitizenId = new Map<number, number>();
  for (let index = 0; index < citizenIds.length; index += 1) {
    const citizenId = citizenIds[index];
    const age = normalizedAges[index];
    if (citizenId !== undefined && age !== undefined) ageByCitizenId.set(citizenId, age);
  }
  return {
    ...snapshot,
    runtime: {
      ...snapshot.runtime,
      citizenIdentities: snapshot.runtime.citizenIdentities.map((identity) => {
        const age = ageByCitizenId.get(identity.citizenId);
        if (age === undefined) return identity;
        return {
          ...identity,
          ageYears: age,
          lifeStage: lifeStageForAge(age),
          bornAt: bornAtForAge(age, snapshot.tick),
          lifespanYears: Math.max(identity.lifespanYears ?? 0, 15, age + 3),
        };
      }),
    },
  };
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
        ...(startingNeeds.hunger !== undefined
          ? { hunger: clampNeed(startingNeeds.hunger, 25) }
          : {}),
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

function scenarioRuntimeFromManifest(
  manifest: ScenarioManifest,
  climate: ClimateRegion,
): SnapshotRuntimeState["scenario"] {
  const seed = parseScenarioSeed(manifest.seed);
  return {
    id: manifest.id,
    name: manifest.name,
    seed: seed.ok ? seed.text : DEFAULT_SCENARIO_SEED_TEXT,
    climate,
  };
}

function seedFromManifest(seed: string | number): bigint {
  const parsed = parseScenarioSeed(seed);
  if (!parsed.ok) throw new Error("scenario seed is invalid");
  return parsed.value;
}

function clampNeed(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function normalizeTick(value: number): number {
  return clampInteger(value, 0, 0xffffffff);
}

function normalizeScenarioName(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 64) : DEFAULT_SCENARIO_EDITOR_SETTINGS.name;
}

function lifeStageForAge(ageYears: number): "child" | "adult" | "elder" {
  if (ageYears < 2) return "child";
  if (ageYears >= 12) return "elder";
  return "adult";
}

function bornAtForAge(ageYears: number, tick: number): number {
  return Math.trunc(tick - ageYears * TICKS_PER_YEAR);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

function readOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

function readNumberArray(value: unknown): readonly number[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry): entry is number => typeof entry === "number" && Number.isFinite(entry))
    : undefined;
}

function readStringArray(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const entries = value.filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );
  return entries.length > 0 ? entries : undefined;
}

function readNumberRecord(value: unknown): Record<string, number> {
  const record = asRecord(value);
  if (!record) return {};
  const output: Record<string, number> = {};
  for (const [key, entry] of Object.entries(record).sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    if (typeof entry === "number" && Number.isFinite(entry)) output[key] = Math.trunc(entry);
  }
  return output;
}

function readStartingNeeds(value: unknown): ScenarioManifest["startingNeeds"] {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    ...(typeof record.hunger === "number" ? { hunger: record.hunger } : {}),
    ...(typeof record.cold === "number" ? { cold: record.cold } : {}),
  };
}

function readWorldOptions(value: unknown): ScenarioManifest["world"] {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    ...(typeof record.maxSize === "number" ? { maxSize: Math.trunc(record.maxSize) } : {}),
    ...(typeof record.experimental512 === "boolean"
      ? { experimental512: record.experimental512 }
      : {}),
  };
}

function scenarioMaxSize(world: ScenarioManifest["world"]): number {
  const requested = Math.trunc(world?.maxSize ?? SCENARIO_SUPPORTED_MAX_SIZE);
  if (requested >= SCENARIO_EXPERIMENTAL_MAX_SIZE && world?.experimental512 === true) {
    return SCENARIO_EXPERIMENTAL_MAX_SIZE;
  }
  return Math.min(Math.max(16, requested), SCENARIO_SUPPORTED_MAX_SIZE);
}

function readSnapshotOptions(value: unknown): ScenarioManifest["snapshot"] {
  const record = asRecord(value);
  if (!record) return undefined;
  return {
    ...(typeof record.saveSchemaVersion === "number"
      ? { saveSchemaVersion: Math.trunc(record.saveSchemaVersion) }
      : {}),
  };
}

function readSuccess(value: unknown): ScenarioManifest["success"] {
  const record = asRecord(value);
  if (!record) return undefined;
  if (typeof record.surviveDays !== "number" || typeof record.minimumLivingCitizens !== "number") {
    return undefined;
  }
  return {
    surviveDays: Math.trunc(record.surviveDays),
    minimumLivingCitizens: Math.trunc(record.minimumLivingCitizens),
  };
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue);
  if (!value || typeof value !== "object") {
    if (typeof value === "bigint") return value.toString();
    return value;
  }
  const sorted: Record<string, unknown> = {};
  const input = value as Record<string, unknown>;
  for (const key of Object.keys(input).sort()) {
    const child = input[key];
    if (child !== undefined) sorted[key] = sortJsonValue(child);
  }
  return sorted;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return globalThis.btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function base64UrlToBytes(payload: string): Uint8Array {
  const normalized = payload.replaceAll("-", "+").replaceAll("_", "/");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = globalThis.atob(`${normalized}${padding}`);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
