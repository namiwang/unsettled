import type { BuildingDef, ProfessionDef, ResourceDef } from "../../engine/content/schema";
import type { ScenarioManifest } from "../../runtime/scenario";
import type { PackManifest } from "../schema/pack";

export type PackContentKind = "resources" | "buildings" | "professions" | "scenarios";
export type PackConflictWinner = "existing" | "incoming";

export interface PackConflictResolution {
  readonly kind: PackContentKind;
  readonly id: string;
  readonly winner: PackConflictWinner;
  readonly existingOriginId?: string;
  readonly incomingOriginId?: string;
}

export interface PackContentDefinitions {
  readonly resources: readonly ResourceDef[];
  readonly buildings: readonly BuildingDef[];
  readonly professions: readonly ProfessionDef[];
  readonly scenarios: readonly ScenarioManifest[];
}

export interface PackAtlasAsset {
  readonly path: string;
  readonly mediaType: string;
  readonly byteLength: number;
  readonly bytes: Uint8Array;
}

export interface ContentPackRecord {
  readonly id: string;
  readonly version: string;
  readonly name: string;
  readonly manifest: PackManifest;
  readonly content: PackContentDefinitions;
  readonly atlases: readonly PackAtlasAsset[];
  readonly byteLength: number;
  readonly unpackedByteLength: number;
  readonly fileCount: number;
  readonly conflictResolutions?: readonly PackConflictResolution[];
}

export type LoadedContentPack = ContentPackRecord;
