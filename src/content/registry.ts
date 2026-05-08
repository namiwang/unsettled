import type {
  BuildingDef,
  ContentBundle,
  ProfessionDef,
  ResourceDef,
  TraderDef,
} from "../engine/content/schema";
import type { ContentLoadError } from "../engine/content/types";
import type { ScenarioManifest } from "../runtime/scenario";
import {
  collectContentPackMergePlan,
  type ContentPackConflictOptions,
  packConflictsToErrors,
  replayPersistedPackConflictResolutions,
} from "./packs/conflicts";
import type { LoadedContentPack } from "./packs/types";

export type ContentOrigin =
  | {
      readonly kind: "base";
      readonly contentVersion: string;
    }
  | {
      readonly kind: "pack";
      readonly packId: string;
      readonly version: string;
      readonly name: string;
    };

export interface ContentRegistryEntry<T> {
  readonly id: string;
  readonly def: T;
  readonly origin: ContentOrigin;
}

export interface ContentRegistryOriginIndex {
  readonly resources: Map<string, ContentRegistryEntry<ResourceDef>>;
  readonly buildings: Map<string, ContentRegistryEntry<BuildingDef>>;
  readonly professions: Map<string, ContentRegistryEntry<ProfessionDef>>;
  readonly scenarios: Map<string, ContentRegistryEntry<ScenarioManifest>>;
}

export interface ContentRegistry {
  readonly contentVersion: string;
  readonly resources: Map<string, ContentRegistryEntry<ResourceDef>>;
  readonly buildings: Map<string, ContentRegistryEntry<BuildingDef>>;
  readonly professions: Map<string, ContentRegistryEntry<ProfessionDef>>;
  readonly traders: Map<string, ContentRegistryEntry<TraderDef>>;
  readonly scenarios: Map<string, ContentRegistryEntry<ScenarioManifest>>;
  readonly originIndex: ContentRegistryOriginIndex;
}

export type ContentRegistryResult =
  | { readonly ok: true; readonly registry: ContentRegistry }
  | { readonly ok: false; readonly errors: ContentLoadError[] };

export type RegistryContentKind =
  | "resources"
  | "buildings"
  | "professions"
  | "traders"
  | "scenarios";

export function createContentRegistry(base: ContentBundle): ContentRegistry {
  const origin: ContentOrigin = { kind: "base", contentVersion: base.contentVersion };
  const registry: ContentRegistry = {
    contentVersion: base.contentVersion,
    resources: new Map(),
    buildings: new Map(),
    professions: new Map(),
    traders: new Map(),
    scenarios: new Map(),
    originIndex: {
      resources: new Map(),
      buildings: new Map(),
      professions: new Map(),
      scenarios: new Map(),
    },
  };

  addIndexedEntries(registry.resources, registry.originIndex.resources, base.resources, origin);
  addIndexedEntries(registry.buildings, registry.originIndex.buildings, base.buildings, origin);
  addIndexedEntries(
    registry.professions,
    registry.originIndex.professions,
    base.professions ?? [],
    origin,
  );
  addEntries(registry.traders, base.traders ?? [], origin);
  return registry;
}

export function createContentRegistryWithPacks(
  base: ContentBundle,
  packs: readonly LoadedContentPack[],
): ContentRegistryResult {
  const registry = createContentRegistry(base);
  const errors: ContentLoadError[] = [];
  const seenPackIds = new Set<string>();
  const conflictResolutions = replayPersistedPackConflictResolutions(base, packs);
  for (const pack of [...packs].sort((left, right) => left.id.localeCompare(right.id))) {
    if (seenPackIds.has(pack.id)) {
      errors.push({
        path: `${pack.id}:pack`,
        message: `duplicate installed pack id ${pack.id}`,
      });
      continue;
    }
    seenPackIds.add(pack.id);
    errors.push(...mergeContentPackIntoRegistry(registry, pack, { conflictResolutions }));
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, registry };
}

export function mergeContentPackIntoRegistry(
  registry: ContentRegistry,
  pack: LoadedContentPack,
  options: ContentPackConflictOptions = {},
): ContentLoadError[] {
  const { errors, conflicts, planned } = collectContentPackMergePlan(registry, pack, options);
  const allErrors = [...errors, ...packConflictsToErrors(conflicts)];
  if (allErrors.length > 0) return allErrors;
  for (const apply of planned) apply();
  return [];
}

export function validateContentPackMerge(
  registry: ContentRegistry,
  pack: LoadedContentPack,
  options: ContentPackConflictOptions = {},
): ContentLoadError[] {
  const { errors, conflicts } = collectContentPackMergePlan(registry, pack, options);
  return [...errors, ...packConflictsToErrors(conflicts)];
}

export function registryToContentBundle(registry: ContentRegistry): ContentBundle {
  return {
    contentVersion: registry.contentVersion,
    resources: [...registry.resources.values()].map((entry) => entry.def),
    buildings: [...registry.buildings.values()].map((entry) => entry.def),
    professions: [...registry.professions.values()].map((entry) => entry.def),
    traders: [...registry.traders.values()].map((entry) => entry.def),
  };
}

export function listRegistryEntries(
  registry: ContentRegistry,
  kind: "resources",
): ContentRegistryEntry<ResourceDef>[];
export function listRegistryEntries(
  registry: ContentRegistry,
  kind: "buildings",
): ContentRegistryEntry<BuildingDef>[];
export function listRegistryEntries(
  registry: ContentRegistry,
  kind: "professions",
): ContentRegistryEntry<ProfessionDef>[];
export function listRegistryEntries(
  registry: ContentRegistry,
  kind: "traders",
): ContentRegistryEntry<TraderDef>[];
export function listRegistryEntries(
  registry: ContentRegistry,
  kind: "scenarios",
): ContentRegistryEntry<ScenarioManifest>[];
export function listRegistryEntries(
  registry: ContentRegistry,
  kind: RegistryContentKind,
): Array<ContentRegistryEntry<ResourceDef | BuildingDef | ProfessionDef | TraderDef | ScenarioManifest>> {
  return [...registry[kind].values()];
}

export function getRegistryEntry(
  registry: ContentRegistry,
  kind: "resources",
  id: string,
): ContentRegistryEntry<ResourceDef> | undefined;
export function getRegistryEntry(
  registry: ContentRegistry,
  kind: "buildings",
  id: string,
): ContentRegistryEntry<BuildingDef> | undefined;
export function getRegistryEntry(
  registry: ContentRegistry,
  kind: "professions",
  id: string,
): ContentRegistryEntry<ProfessionDef> | undefined;
export function getRegistryEntry(
  registry: ContentRegistry,
  kind: "traders",
  id: string,
): ContentRegistryEntry<TraderDef> | undefined;
export function getRegistryEntry(
  registry: ContentRegistry,
  kind: "scenarios",
  id: string,
): ContentRegistryEntry<ScenarioManifest> | undefined;
export function getRegistryEntry(
  registry: ContentRegistry,
  kind: RegistryContentKind,
  id: string,
): ContentRegistryEntry<ResourceDef | BuildingDef | ProfessionDef | TraderDef | ScenarioManifest> | undefined {
  return registry[kind].get(id);
}

function addEntries<T extends { readonly id: string }>(
  store: Map<string, ContentRegistryEntry<T>>,
  defs: readonly T[],
  origin: ContentOrigin,
): void {
  for (const def of defs) {
    store.set(def.id, { id: def.id, def, origin });
  }
}

function addIndexedEntries<T extends { readonly id: string }>(
  store: Map<string, ContentRegistryEntry<T>>,
  originStore: Map<string, ContentRegistryEntry<T>>,
  defs: readonly T[],
  origin: ContentOrigin,
): void {
  for (const def of defs) {
    const entry = { id: def.id, def, origin };
    store.set(def.id, entry);
    originStore.set(originIndexKey(origin, def.id), entry);
  }
}

function originIndexKey(origin: ContentOrigin, id: string): string {
  return `${origin.kind === "base" ? "base" : origin.packId}.${id}`;
}
