import { PersistenceError, type SavePackReference } from "./types";

export interface SavePackVersionMismatch {
  readonly required: SavePackReference;
  readonly installed: SavePackReference;
}

export interface SavePackCompatibilityOptions {
  readonly allowMajorVersionMismatch?: boolean;
}

export class SavePackCompatibilityError extends PersistenceError {
  readonly missingPacks: readonly SavePackReference[];
  readonly majorVersionMismatches: readonly SavePackVersionMismatch[];

  constructor(options: {
    readonly missingPacks: readonly SavePackReference[];
    readonly majorVersionMismatches: readonly SavePackVersionMismatch[];
  }) {
    super(
      options.missingPacks.length > 0 ? "missing-pack" : "pack-version-mismatch",
      formatSavePackCompatibilityMessage(options),
    );
    this.name = "SavePackCompatibilityError";
    this.missingPacks = options.missingPacks;
    this.majorVersionMismatches = options.majorVersionMismatches;
  }
}

export function isSavePackCompatibilityError(
  error: unknown,
): error is SavePackCompatibilityError {
  return error instanceof SavePackCompatibilityError;
}

export function normalizeSavePackReferences(
  packs: readonly SavePackReference[] | undefined,
): SavePackReference[] {
  const byId = new Map<string, SavePackReference>();
  for (const pack of packs ?? []) {
    const id = pack.id.trim();
    const version = pack.version.trim();
    if (id.length === 0 || version.length === 0 || byId.has(id)) continue;
    byId.set(id, { id, version });
  }
  return [...byId.values()].sort(compareSavePackReferences);
}

export function readSavePackReferences(value: unknown): SavePackReference[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new PersistenceError("decode", "save header has an invalid pack list");
  }

  const packs: SavePackReference[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index] as Record<string, unknown> | null;
    if (!entry || typeof entry !== "object") {
      throw new PersistenceError("decode", `save header pack ${index} is invalid`);
    }
    const id = entry.id;
    const version = entry.version;
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new PersistenceError("decode", `save header pack ${index} has an invalid id`);
    }
    if (typeof version !== "string" || version.trim().length === 0) {
      throw new PersistenceError("decode", `save header pack ${index} has an invalid version`);
    }
    const normalized = { id: id.trim(), version: version.trim() };
    if (seen.has(normalized.id)) {
      throw new PersistenceError(
        "decode",
        `save header lists pack ${normalized.id} more than once`,
      );
    }
    seen.add(normalized.id);
    packs.push(normalized);
  }

  return normalizeSavePackReferences(packs);
}

export function checkSavePackCompatibility(
  requiredPacks: readonly SavePackReference[],
  installedPacks: readonly SavePackReference[],
  options: SavePackCompatibilityOptions = {},
): void {
  const required = normalizeSavePackReferences(requiredPacks);
  if (required.length === 0) return;

  const installedById = new Map(
    normalizeSavePackReferences(installedPacks).map((pack) => [pack.id, pack] as const),
  );
  const missingPacks: SavePackReference[] = [];
  const majorVersionMismatches: SavePackVersionMismatch[] = [];

  for (const requiredPack of required) {
    const installed = installedById.get(requiredPack.id);
    if (!installed) {
      missingPacks.push(requiredPack);
      continue;
    }
    if (!packMajorVersionsCompatible(requiredPack.version, installed.version)) {
      majorVersionMismatches.push({ required: requiredPack, installed });
    }
  }

  if (
    missingPacks.length > 0 ||
    (majorVersionMismatches.length > 0 && options.allowMajorVersionMismatch !== true)
  ) {
    throw new SavePackCompatibilityError({ missingPacks, majorVersionMismatches });
  }
}

export function formatSavePackReference(pack: SavePackReference): string {
  return `${pack.id} v${pack.version}`;
}

export function formatSavePackList(packs: readonly SavePackReference[]): string {
  return normalizeSavePackReferences(packs).map(formatSavePackReference).join(", ");
}

function formatSavePackCompatibilityMessage(options: {
  readonly missingPacks: readonly SavePackReference[];
  readonly majorVersionMismatches: readonly SavePackVersionMismatch[];
}): string {
  if (options.missingPacks.length === 1) {
    return `this save needs pack ${formatSavePackReference(options.missingPacks[0]!)}; install?`;
  }
  if (options.missingPacks.length > 1) {
    return `this save needs packs ${formatSavePackList(options.missingPacks)}; install?`;
  }

  if (options.majorVersionMismatches.length === 1) {
    const mismatch = options.majorVersionMismatches[0]!;
    return `this save needs pack ${formatSavePackReference(
      mismatch.required,
    )}; installed v${mismatch.installed.version} has a different major version. Continue?`;
  }

  const mismatches = options.majorVersionMismatches.map(
    (mismatch) =>
      `${formatSavePackReference(mismatch.required)} (installed v${mismatch.installed.version})`,
  );
  return `this save needs packs ${mismatches.join(
    ", ",
  )}; installed versions have different majors. Continue?`;
}

function packMajorVersionsCompatible(requiredVersion: string, installedVersion: string): boolean {
  if (requiredVersion === installedVersion) return true;
  const requiredMajor = parseMajorVersion(requiredVersion);
  const installedMajor = parseMajorVersion(installedVersion);
  return requiredMajor !== null && installedMajor !== null && requiredMajor === installedMajor;
}

function parseMajorVersion(version: string): number | null {
  const match = /^(0|[1-9]\d*)(?:\.|$)/.exec(version.trim());
  if (!match) return null;
  const rawMajor = match[1];
  if (rawMajor === undefined) return null;
  const major = Number(rawMajor);
  return Number.isSafeInteger(major) ? major : null;
}

function compareSavePackReferences(
  left: SavePackReference,
  right: SavePackReference,
): number {
  return left.id.localeCompare(right.id) || left.version.localeCompare(right.version);
}
