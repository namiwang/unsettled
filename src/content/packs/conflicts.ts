import type {
  BuildingDef,
  ContentBundle,
  ProfessionDef,
  ResourceDef,
} from "../../engine/content/schema";
import type { ContentLoadError } from "../../engine/content/types";
import type { ScenarioManifest } from "../../runtime/scenario";
import type {
  ContentOrigin,
  ContentRegistry,
  ContentRegistryEntry,
} from "../registry";
import type {
  LoadedContentPack,
  PackConflictResolution,
  PackConflictWinner,
  PackContentKind,
} from "./types";

type ExtensibleContentDef = (ResourceDef | BuildingDef | ProfessionDef | ScenarioManifest) & {
  readonly id: string;
  readonly extends?: string;
};

type RegistryStore = Map<string, ContentRegistryEntry<ExtensibleContentDef>>;

interface KindSpec {
  readonly kind: PackContentKind;
  readonly token: "resource" | "building" | "profession" | "scenario";
  readonly label: string;
}

interface ParsedDefinitionRef {
  readonly originId: string;
  readonly kind: PackContentKind;
  readonly id: string;
  readonly key: string;
}

interface ExtendsGraphNode {
  readonly key: string;
  readonly kind: PackContentKind;
  readonly id: string;
  readonly originId: string;
  readonly originLabel: string;
  readonly def: ExtensibleContentDef;
  readonly path: string;
  readonly targetKey?: string;
}

interface ReplayConflictDecision {
  readonly kind: PackContentKind;
  readonly id: string;
  readonly winnerOriginId: string;
  readonly loserOriginId: string;
}

export interface PackConflictEndpoint {
  readonly kind: PackContentKind;
  readonly id: string;
  readonly originId: string;
  readonly originLabel: string;
}

export interface PackContentConflict {
  readonly kind: PackContentKind;
  readonly id: string;
  readonly existing: PackConflictEndpoint;
  readonly incoming: PackConflictEndpoint;
  readonly message: string;
}

export interface ContentPackConflictOptions {
  readonly conflictResolutions?: readonly PackConflictResolution[];
  readonly existingPacks?: readonly LoadedContentPack[];
}

export interface PackConflictAnalysis {
  readonly errors: readonly ContentLoadError[];
  readonly conflicts: readonly PackContentConflict[];
}

export interface ContentPackMergePlan extends PackConflictAnalysis {
  readonly planned: ReadonlyArray<() => void>;
}

const KIND_SPECS: readonly KindSpec[] = [
  { kind: "resources", token: "resource", label: "resource" },
  { kind: "buildings", token: "building", label: "building" },
  { kind: "professions", token: "profession", label: "profession" },
  { kind: "scenarios", token: "scenario", label: "scenario" },
];

const KIND_BY_TOKEN = new Map<string, PackContentKind>(
  KIND_SPECS.map((spec) => [spec.token, spec.kind]),
);

export function analyzeContentPackConflicts(
  registry: ContentRegistry,
  pack: LoadedContentPack,
  options: ContentPackConflictOptions = {},
): PackConflictAnalysis {
  const plan = collectContentPackMergePlan(registry, pack, options);
  return { errors: plan.errors, conflicts: plan.conflicts };
}

export function collectContentPackMergePlan(
  registry: ContentRegistry,
  pack: LoadedContentPack,
  options: ContentPackConflictOptions = {},
): ContentPackMergePlan {
  const resolutions = createResolutionIndex([
    ...(pack.conflictResolutions ?? []),
    ...(options.conflictResolutions ?? []),
  ]);
  const origin: ContentOrigin = {
    kind: "pack",
    packId: pack.id,
    version: pack.version,
    name: pack.name,
  };
  const planned: Array<() => void> = [];
  const errors: ContentLoadError[] = [];
  const conflicts: PackContentConflict[] = [];

  const duplicatePack = options.existingPacks?.find((existing) => existing.id === pack.id);
  if (duplicatePack) {
    errors.push({
      path: `${pack.id}:pack`,
      message: `pack id ${pack.id} is already installed as ${duplicatePack.name}@${duplicatePack.version}`,
    });
  }

  errors.push(...validateDuplicateIdsWithinPack(pack));
  errors.push(...validateExtendsGraph(registry, pack));

  for (const spec of KIND_SPECS) {
    const store = registryStore(registry, spec.kind);
    const originStore = registryOriginStore(registry, spec.kind);
    const seen = new Set<string>();
    for (const def of packDefinitions(pack, spec.kind)) {
      if (seen.has(def.id)) continue;
      seen.add(def.id);
      const incomingEntry = { id: def.id, def, origin };
      planned.push(() => {
        originStore.set(qualifiedDefinitionKey(pack.id, def.id), incomingEntry);
      });

      const existing = store.get(def.id);
      if (!existing) {
        planned.push(() => store.set(def.id, incomingEntry));
        continue;
      }

      const resolution = findResolutionForConflict(
        resolutions,
        spec.kind,
        def.id,
        originIdFor(existing.origin),
        pack.id,
      );
      if (isSafeExplicitOverride(def, spec.kind, existing) || resolution === "incoming") {
        planned.push(() => store.set(def.id, incomingEntry));
        continue;
      }
      if (resolution === "existing") continue;

      conflicts.push({
        kind: spec.kind,
        id: def.id,
        existing: {
          kind: spec.kind,
          id: existing.id,
          originId: originIdFor(existing.origin),
          originLabel: formatContentOrigin(existing.origin),
        },
        incoming: {
          kind: spec.kind,
          id: def.id,
          originId: pack.id,
          originLabel: `${pack.id}@${pack.version}`,
        },
        message: `${spec.label} id ${def.id} already exists in ${formatContentOrigin(
          existing.origin,
        )}`,
      });
    }
  }

  return { errors, conflicts, planned };
}

export function packConflictsToErrors(
  conflicts: readonly PackContentConflict[],
): ContentLoadError[] {
  return conflicts.map((conflict) => ({
    path: `${conflict.incoming.originId}:${conflict.kind}.${conflict.id}`,
    message: `${conflict.message}; choose which content wins before applying`,
  }));
}

export function normalizePackConflictResolutions(
  resolutions: readonly PackConflictResolution[],
): readonly PackConflictResolution[] {
  const byKey = new Map<string, PackConflictResolution>();
  for (const resolution of resolutions) {
    byKey.set(resolutionIdentityKey(resolution), resolution);
  }
  return [...byKey.values()].sort((left, right) =>
    left.kind.localeCompare(right.kind) ||
    left.id.localeCompare(right.id) ||
    compareOptionalString(left.existingOriginId, right.existingOriginId) ||
    compareOptionalString(left.incomingOriginId, right.incomingOriginId) ||
    left.winner.localeCompare(right.winner),
  );
}

export function replayPersistedPackConflictResolutions(
  base: ContentBundle,
  packs: readonly LoadedContentPack[],
): readonly PackConflictResolution[] {
  const originsByKey = collectContentOriginsByResolutionKey(base, packs);
  const decisionsByKey = new Map<string, ReplayConflictDecision[]>();

  for (const pack of sortedPacks(packs)) {
    for (const resolution of pack.conflictResolutions ?? []) {
      const pairResolution = completeResolutionOriginPair(
        resolution,
        pack.id,
        originsByKey.get(resolutionKey(resolution.kind, resolution.id)),
      );
      const decision = pairResolution ? replayDecisionFromResolution(pairResolution) : null;
      if (!decision) continue;
      const key = resolutionKey(decision.kind, decision.id);
      const bucket = decisionsByKey.get(key);
      if (bucket) bucket.push(decision);
      else decisionsByKey.set(key, [decision]);
    }
  }

  const replay: PackConflictResolution[] = [];
  for (const [key, decisions] of decisionsByKey) {
    replay.push(
      ...expandReplayConflictGroupResolutions(decisions, originsByKey.get(key)),
    );
  }

  return normalizePackConflictResolutions(replay);
}

export function formatContentOrigin(origin: ContentOrigin): string {
  if (origin.kind === "base") return `base@${origin.contentVersion}`;
  return `${origin.packId}@${origin.version}`;
}

function validateDuplicateIdsWithinPack(pack: LoadedContentPack): ContentLoadError[] {
  const errors: ContentLoadError[] = [];
  for (const spec of KIND_SPECS) {
    const seen = new Set<string>();
    for (const def of packDefinitions(pack, spec.kind)) {
      if (seen.has(def.id)) {
        errors.push({
          path: `${pack.id}:${spec.kind}.${def.id}`,
          message: `duplicate ${spec.label} id ${def.id} within pack`,
        });
        continue;
      }
      seen.add(def.id);
    }
  }
  return errors;
}

function validateExtendsGraph(
  registry: ContentRegistry,
  pack: LoadedContentPack,
): ContentLoadError[] {
  const errors: ContentLoadError[] = [];
  const nodes = new Map<string, ExtendsGraphNode>();

  for (const spec of KIND_SPECS) {
    for (const entry of registryOriginStore(registry, spec.kind).values()) {
      addGraphNode(nodes, errors, {
        key: qualifiedDefinitionKey(originIdFor(entry.origin), entry.id),
        kind: spec.kind,
        id: entry.id,
        originId: originIdFor(entry.origin),
        originLabel: formatContentOrigin(entry.origin),
        def: entry.def,
        path: `${originIdFor(entry.origin)}:${spec.kind}.${entry.id}`,
      });
    }

    for (const entry of registryStore(registry, spec.kind).values()) {
      addGraphNode(nodes, errors, {
        key: qualifiedDefinitionKey(originIdFor(entry.origin), entry.id),
        kind: spec.kind,
        id: entry.id,
        originId: originIdFor(entry.origin),
        originLabel: formatContentOrigin(entry.origin),
        def: entry.def,
        path: `${originIdFor(entry.origin)}:${spec.kind}.${entry.id}`,
      });
    }

    const seenIncoming = new Set<string>();
    for (const def of packDefinitions(pack, spec.kind)) {
      if (seenIncoming.has(def.id)) continue;
      seenIncoming.add(def.id);
      addGraphNode(nodes, errors, {
        key: qualifiedDefinitionKey(pack.id, def.id),
        kind: spec.kind,
        id: def.id,
        originId: pack.id,
        originLabel: `${pack.id}@${pack.version}`,
        def,
        path: `${pack.id}:${spec.kind}.${def.id}`,
      });
    }
  }

  const resolvedNodes = new Map<string, ExtendsGraphNode>();
  const knownOriginIds = new Set([...nodes.values()].map((node) => node.originId));
  for (const [key, node] of nodes) {
    const target = readExtendsTarget(node.def);
    if (!target) {
      resolvedNodes.set(key, node);
      continue;
    }

    const targetNode = nodes.get(target);
    const parsed = targetNode
      ? {
          originId: targetNode.originId,
          kind: targetNode.kind,
          id: targetNode.id,
          key: targetNode.key,
        }
      : parseQualifiedDefinitionRef(target, {
          expectedKind: node.kind,
          knownOriginIds,
        });
    if (!parsed) {
      errors.push({
        path: `${node.path}:extends`,
        message: `extends target ${target} must be parentPackId.${node.kind.slice(0, -1)}Id`,
      });
      resolvedNodes.set(key, node);
      continue;
    }
    if (parsed.kind !== node.kind) {
      errors.push({
        path: `${node.path}:extends`,
        message: `extends target ${target} is a ${parsed.kind} id, expected ${node.kind}`,
      });
      resolvedNodes.set(key, node);
      continue;
    }
    if (!nodes.has(parsed.key)) {
      errors.push({
        path: `${node.path}:extends`,
        message: `extends target ${target} was not found`,
      });
      resolvedNodes.set(key, { ...node, targetKey: parsed.key });
      continue;
    }
    resolvedNodes.set(key, { ...node, targetKey: parsed.key });
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  const cycleMessages = new Set<string>();
  const stack: string[] = [];

  const visit = (key: string): void => {
    if (visited.has(key)) return;
    if (visiting.has(key)) {
      const start = stack.indexOf(key);
      const cycleKeys = [...stack.slice(start < 0 ? 0 : start), key];
      const cycle = cycleKeys.map((cycleKey) => {
        const node = resolvedNodes.get(cycleKey);
        return node ? `${node.originId}.${node.id}` : cycleKey;
      });
      const message = `extends cycle detected: ${cycle.join(" -> ")}`;
      if (!cycleMessages.has(message)) {
        cycleMessages.add(message);
        const node = resolvedNodes.get(key);
        errors.push({ path: `${node?.path ?? key}:extends`, message });
      }
      return;
    }

    const node = resolvedNodes.get(key);
    if (!node) return;
    visiting.add(key);
    stack.push(key);
    if (node.targetKey && resolvedNodes.has(node.targetKey)) visit(node.targetKey);
    stack.pop();
    visiting.delete(key);
    visited.add(key);
  };

  for (const key of [...resolvedNodes.keys()].sort()) visit(key);

  return errors;
}

function addGraphNode(
  nodes: Map<string, ExtendsGraphNode>,
  errors: ContentLoadError[],
  node: ExtendsGraphNode,
): void {
  const existing = nodes.get(node.key);
  if (existing) {
    if (
      existing.kind === node.kind &&
      existing.id === node.id &&
      existing.originId === node.originId
    ) {
      return;
    }
    errors.push({
      path: node.path,
      message: `duplicate fully qualified content id ${node.key}`,
    });
    return;
  }
  nodes.set(node.key, node);
}

function isSafeExplicitOverride(
  def: ExtensibleContentDef,
  kind: PackContentKind,
  existing: ContentRegistryEntry<ExtensibleContentDef>,
): boolean {
  const target = readExtendsTarget(def);
  if (!target) return false;
  const parsed = parseQualifiedDefinitionRef(target, {
    expectedId: def.id,
    expectedKind: kind,
    expectedOriginId: originIdFor(existing.origin),
  });
  return (
    parsed?.originId === originIdFor(existing.origin) &&
    parsed.kind === kind &&
    parsed.id === existing.id &&
    parsed.key === qualifiedDefinitionKey(originIdFor(existing.origin), existing.id)
  );
}

interface ParseDefinitionRefOptions {
  readonly expectedId?: string;
  readonly expectedKind?: PackContentKind;
  readonly expectedOriginId?: string;
  readonly knownOriginIds?: ReadonlySet<string>;
}

function parseQualifiedDefinitionRef(
  ref: string,
  options: ParseDefinitionRefOptions = {},
): ParsedDefinitionRef | null {
  const candidates = parseQualifiedDefinitionRefCandidates(ref);
  if (candidates.length === 0) return null;

  const exact = candidates.find(
    (candidate) =>
      (options.expectedOriginId === undefined ||
        candidate.originId === options.expectedOriginId) &&
      (options.expectedKind === undefined || candidate.kind === options.expectedKind) &&
      (options.expectedId === undefined || candidate.id === options.expectedId),
  );
  if (exact) return exact;

  const knownCandidates = options.knownOriginIds
    ? candidates.filter((candidate) => options.knownOriginIds?.has(candidate.originId))
    : candidates;
  const expectedKindCandidates =
    options.expectedKind === undefined
      ? knownCandidates
      : knownCandidates.filter((candidate) => candidate.kind === options.expectedKind);
  const fallback =
    expectedKindCandidates.length > 0
      ? expectedKindCandidates
      : knownCandidates.length > 0
        ? knownCandidates
        : candidates;
  return [...fallback].sort(compareParsedDefinitionRefs)[0] ?? candidates[0] ?? null;
}

function parseQualifiedDefinitionRefCandidates(ref: string): ParsedDefinitionRef[] {
  const parts = ref.split(".");
  const candidates: ParsedDefinitionRef[] = [];
  for (let index = 1; index < parts.length - 1; index += 1) {
    const token = parts[index];
    const kind = token ? KIND_BY_TOKEN.get(token) : undefined;
    if (!kind) continue;
    const originId = parts.slice(0, index).join(".");
    const id = parts.slice(index).join(".");
    if (originId.length === 0 || id.length === 0) continue;
    candidates.push({ originId, kind, id, key: qualifiedDefinitionKey(originId, id) });
  }
  return candidates;
}

function compareParsedDefinitionRefs(left: ParsedDefinitionRef, right: ParsedDefinitionRef): number {
  const leftOriginSegments = left.originId.split(".").length;
  const rightOriginSegments = right.originId.split(".").length;
  return (
    rightOriginSegments - leftOriginSegments ||
    left.originId.localeCompare(right.originId) ||
    left.id.localeCompare(right.id)
  );
}

function originIdFor(origin: ContentOrigin): string {
  return origin.kind === "base" ? "base" : origin.packId;
}

function qualifiedDefinitionKey(originId: string, id: string): string {
  return `${originId}.${id}`;
}

function readExtendsTarget(def: ExtensibleContentDef): string | null {
  const target = def.extends?.trim();
  return target && target.length > 0 ? target : null;
}

type ResolutionIndex = Map<string, PackConflictResolution[]>;

function createResolutionIndex(
  resolutions: readonly PackConflictResolution[],
): ResolutionIndex {
  const byKey: ResolutionIndex = new Map();
  for (const resolution of resolutions) {
    const key = resolutionKey(resolution.kind, resolution.id);
    const bucket = byKey.get(key);
    if (bucket) bucket.push(resolution);
    else byKey.set(key, [resolution]);
  }
  return byKey;
}

function findResolutionForConflict(
  resolutions: ResolutionIndex,
  kind: PackContentKind,
  id: string,
  existingOriginId: string,
  incomingOriginId: string,
): PackConflictWinner | null {
  const candidates = resolutions.get(resolutionKey(kind, id));
  if (!candidates) return null;

  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const resolution = candidates[index];
    if (!resolution) continue;
    const winner = applyResolutionToConflict(resolution, existingOriginId, incomingOriginId);
    if (winner) return winner;
  }
  return null;
}

function applyResolutionToConflict(
  resolution: PackConflictResolution,
  existingOriginId: string,
  incomingOriginId: string,
): PackConflictWinner | null {
  const storedExistingOriginId = resolution.existingOriginId;
  const storedIncomingOriginId = resolution.incomingOriginId;

  if (!storedExistingOriginId && !storedIncomingOriginId) return resolution.winner;

  if (
    originMatches(storedExistingOriginId, existingOriginId) &&
    originMatches(storedIncomingOriginId, incomingOriginId)
  ) {
    return resolution.winner;
  }

  if (
    originMatches(storedExistingOriginId, incomingOriginId) &&
    originMatches(storedIncomingOriginId, existingOriginId)
  ) {
    return invertConflictWinner(resolution.winner);
  }

  return null;
}

function originMatches(expected: string | undefined, actual: string): boolean {
  return expected === undefined || expected === actual;
}

function invertConflictWinner(winner: PackConflictWinner): PackConflictWinner {
  return winner === "incoming" ? "existing" : "incoming";
}

function collectContentOriginsByResolutionKey(
  base: ContentBundle,
  packs: readonly LoadedContentPack[],
): Map<string, Set<string>> {
  const originsByKey = new Map<string, Set<string>>();
  const addOrigin = (kind: PackContentKind, id: string, originId: string): void => {
    const key = resolutionKey(kind, id);
    const origins = originsByKey.get(key);
    if (origins) origins.add(originId);
    else originsByKey.set(key, new Set([originId]));
  };

  for (const def of base.resources) addOrigin("resources", def.id, "base");
  for (const def of base.buildings) addOrigin("buildings", def.id, "base");
  for (const def of base.professions ?? []) addOrigin("professions", def.id, "base");

  for (const pack of sortedPacks(packs)) {
    for (const spec of KIND_SPECS) {
      const seen = new Set<string>();
      for (const def of packDefinitions(pack, spec.kind)) {
        if (seen.has(def.id)) continue;
        seen.add(def.id);
        addOrigin(spec.kind, def.id, pack.id);
      }
    }
  }

  return originsByKey;
}

function completeResolutionOriginPair(
  resolution: PackConflictResolution,
  packId: string,
  origins: ReadonlySet<string> | undefined,
): PackConflictResolution | null {
  const incomingOriginId = resolution.incomingOriginId ?? packId;
  const existingOriginId =
    resolution.existingOriginId ?? inferExistingOriginId(incomingOriginId, origins);
  if (!existingOriginId) return null;
  return {
    ...resolution,
    existingOriginId,
    incomingOriginId,
  };
}

function replayDecisionFromResolution(
  resolution: PackConflictResolution,
): ReplayConflictDecision | null {
  const { existingOriginId, incomingOriginId } = resolution;
  if (!existingOriginId || !incomingOriginId) return null;
  if (existingOriginId === incomingOriginId) return null;
  return {
    kind: resolution.kind,
    id: resolution.id,
    winnerOriginId:
      resolution.winner === "existing" ? existingOriginId : incomingOriginId,
    loserOriginId:
      resolution.winner === "existing" ? incomingOriginId : existingOriginId,
  };
}

function expandReplayConflictGroupResolutions(
  decisions: readonly ReplayConflictDecision[],
  origins: ReadonlySet<string> | undefined,
): PackConflictResolution[] {
  const availableOrigins = origins ?? collectDecisionOrigins(decisions);
  const directedWins = new Map<string, Set<string>>();
  const undirected = new Map<string, Set<string>>();
  const originsInDecisions = new Set<string>();

  for (const decision of decisions) {
    if (
      !availableOrigins.has(decision.winnerOriginId) ||
      !availableOrigins.has(decision.loserOriginId)
    ) {
      continue;
    }
    addEdge(directedWins, decision.winnerOriginId, decision.loserOriginId);
    addEdge(undirected, decision.winnerOriginId, decision.loserOriginId);
    addEdge(undirected, decision.loserOriginId, decision.winnerOriginId);
    originsInDecisions.add(decision.winnerOriginId);
    originsInDecisions.add(decision.loserOriginId);
  }

  const replay: PackConflictResolution[] = [];
  for (const component of connectedOriginComponents(originsInDecisions, undirected)) {
    const orderedOrigins = component.sort((left, right) =>
      compareReplayOriginPriority(left, right, directedWins),
    );
    for (let winnerIndex = 0; winnerIndex < orderedOrigins.length; winnerIndex += 1) {
      const winnerOriginId = orderedOrigins[winnerIndex];
      if (!winnerOriginId) continue;
      for (
        let loserIndex = winnerIndex + 1;
        loserIndex < orderedOrigins.length;
        loserIndex += 1
      ) {
        const loserOriginId = orderedOrigins[loserIndex];
        const firstDecision = decisions[0];
        if (!loserOriginId || !firstDecision) continue;
        replay.push({
          kind: firstDecision.kind,
          id: firstDecision.id,
          existingOriginId: winnerOriginId,
          incomingOriginId: loserOriginId,
          winner: "existing",
        });
      }
    }
  }

  return replay;
}

function collectDecisionOrigins(
  decisions: readonly ReplayConflictDecision[],
): ReadonlySet<string> {
  const origins = new Set<string>();
  for (const decision of decisions) {
    origins.add(decision.winnerOriginId);
    origins.add(decision.loserOriginId);
  }
  return origins;
}

function connectedOriginComponents(
  origins: ReadonlySet<string>,
  edges: ReadonlyMap<string, ReadonlySet<string>>,
): string[][] {
  const components: string[][] = [];
  const visited = new Set<string>();
  for (const origin of [...origins].sort((left, right) => left.localeCompare(right))) {
    if (visited.has(origin)) continue;
    const component: string[] = [];
    const stack = [origin];
    visited.add(origin);
    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      component.push(current);
      for (const neighbor of [...(edges.get(current) ?? [])].sort((left, right) =>
        left.localeCompare(right),
      )) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        stack.push(neighbor);
      }
    }
    components.push(component);
  }
  return components;
}

function compareReplayOriginPriority(
  left: string,
  right: string,
  directedWins: ReadonlyMap<string, ReadonlySet<string>>,
): number {
  if (left === right) return 0;
  const leftBeatsRight = originCanReach(left, right, directedWins);
  const rightBeatsLeft = originCanReach(right, left, directedWins);
  if (leftBeatsRight && !rightBeatsLeft) return -1;
  if (rightBeatsLeft && !leftBeatsRight) return 1;
  return left.localeCompare(right);
}

function originCanReach(
  from: string,
  target: string,
  edges: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const visited = new Set<string>();
  const stack = [...(edges.get(from) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || visited.has(current)) continue;
    if (current === target) return true;
    visited.add(current);
    stack.push(...(edges.get(current) ?? []));
  }
  return false;
}

function addEdge(
  edges: Map<string, Set<string>>,
  from: string,
  to: string,
): void {
  const targets = edges.get(from);
  if (targets) targets.add(to);
  else edges.set(from, new Set([to]));
}

function inferExistingOriginId(
  incomingOriginId: string,
  origins: ReadonlySet<string> | undefined,
): string | null {
  const candidates = [...(origins ?? [])]
    .filter((originId) => originId !== incomingOriginId)
    .sort((left, right) => left.localeCompare(right));
  return candidates.length === 1 ? candidates[0] ?? null : null;
}

function sortedPacks(packs: readonly LoadedContentPack[]): LoadedContentPack[] {
  return [...packs].sort((left, right) => left.id.localeCompare(right.id));
}

function resolutionIdentityKey(resolution: PackConflictResolution): string {
  return [
    resolution.kind,
    resolution.id,
    resolution.existingOriginId ?? "",
    resolution.incomingOriginId ?? "",
  ].join(":");
}

function compareOptionalString(left: string | undefined, right: string | undefined): number {
  return (left ?? "").localeCompare(right ?? "");
}

function resolutionKey(kind: PackContentKind, id: string): string {
  return `${kind}:${id}`;
}

function registryStore(registry: ContentRegistry, kind: PackContentKind): RegistryStore {
  switch (kind) {
    case "resources":
      return registry.resources as unknown as RegistryStore;
    case "buildings":
      return registry.buildings as unknown as RegistryStore;
    case "professions":
      return registry.professions as unknown as RegistryStore;
    case "scenarios":
      return registry.scenarios as unknown as RegistryStore;
  }
}

function registryOriginStore(registry: ContentRegistry, kind: PackContentKind): RegistryStore {
  switch (kind) {
    case "resources":
      return registry.originIndex.resources as unknown as RegistryStore;
    case "buildings":
      return registry.originIndex.buildings as unknown as RegistryStore;
    case "professions":
      return registry.originIndex.professions as unknown as RegistryStore;
    case "scenarios":
      return registry.originIndex.scenarios as unknown as RegistryStore;
  }
}

function packDefinitions(
  pack: LoadedContentPack,
  kind: PackContentKind,
): readonly ExtensibleContentDef[] {
  switch (kind) {
    case "resources":
      return pack.content.resources as readonly ExtensibleContentDef[];
    case "buildings":
      return pack.content.buildings as readonly ExtensibleContentDef[];
    case "professions":
      return pack.content.professions as readonly ExtensibleContentDef[];
    case "scenarios":
      return pack.content.scenarios as readonly ExtensibleContentDef[];
  }
}

export type { PackConflictResolution, PackConflictWinner, PackContentKind };
