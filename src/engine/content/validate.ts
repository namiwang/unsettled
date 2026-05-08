import { Effect, Either, ParseResult, Schema } from "effect";

import {
  type BuildingDef,
  BuildingDefSchema,
  type ContentBundle,
  type Manifest,
  ManifestSchema,
  type ProfessionDef,
  ProfessionDefSchema,
  type ResourceDef,
  ResourceDefSchema,
  type TraderDef,
  TraderDefSchema,
} from "./schema";
import type { ContentLoadError } from "./types";

export interface ParsedBundle {
  manifest: Manifest;
  bundle: ContentBundle;
}

export interface ParseBundleInput {
  manifest: unknown;
  resources: unknown;
  buildings: unknown;
  professions: unknown;
  traders?: unknown;
}

interface DecodedBundleInput {
  manifest: Manifest;
  resources: ReadonlyArray<ResourceDef>;
  buildings: ReadonlyArray<BuildingDef>;
  professions: ReadonlyArray<ProfessionDef>;
  traders: ReadonlyArray<TraderDef>;
}

const CONTENT_PARSE_OPTIONS = {
  errors: "all",
  onExcessProperty: "error",
} as const;

export function parseBundleEffect(
  input: ParseBundleInput,
): Effect.Effect<ParsedBundle, ContentLoadError[]> {
  return decodeBundleInput(input).pipe(Effect.map(toParsedBundle));
}

export function decodeContent<A, I>(
  schema: Schema.Schema<A, I, never>,
  value: unknown,
  file: string,
): Either.Either<A, ContentLoadError[]> {
  const decoded = Schema.decodeUnknownEither(schema, CONTENT_PARSE_OPTIONS)(value);
  if (Either.isRight(decoded)) return Either.right(decoded.right);
  return Either.left(parseErrorToErrors(decoded.left, file));
}

export function collectContentResults<A extends object>(results: {
  [K in keyof A]: Either.Either<A[K], ContentLoadError[]>;
}): Either.Either<A, ContentLoadError[]> {
  const values = {} as A;
  const errors: ContentLoadError[] = [];

  for (const key of Object.keys(results) as Array<keyof A>) {
    const result = results[key];
    if (Either.isRight(result)) values[key] = result.right;
    else errors.push(...result.left);
  }

  if (errors.length > 0) return Either.left(errors);
  return Either.right(values);
}

export function contentResultToEffect<A>(
  result: Either.Either<A, ContentLoadError[]>,
): Effect.Effect<A, ContentLoadError[]> {
  if (Either.isRight(result)) return Effect.succeed(result.right);
  return Effect.fail(result.left);
}

function decodeBundleInput(
  input: ParseBundleInput,
): Effect.Effect<DecodedBundleInput, ContentLoadError[]> {
  return contentResultToEffect(
    collectContentResults<DecodedBundleInput>({
      manifest: decodeContent(ManifestSchema, input.manifest, "manifest.json"),
      resources: decodeContent(Schema.Array(ResourceDefSchema), input.resources, "resources.json"),
      buildings: decodeContent(Schema.Array(BuildingDefSchema), input.buildings, "buildings.json"),
      professions: decodeContent(
        Schema.Array(ProfessionDefSchema),
        input.professions,
        "professions.json",
      ),
      traders: decodeContent(Schema.Array(TraderDefSchema), input.traders ?? [], "traders.json"),
    }),
  );
}

function toParsedBundle({
  manifest,
  resources,
  buildings,
  professions,
  traders,
}: DecodedBundleInput): ParsedBundle {
  const bundle: ContentBundle = {
    contentVersion: manifest.contentVersion,
    resources,
    buildings,
    professions,
    traders,
  };

  return { manifest, bundle };
}

function parseErrorToErrors(err: ParseResult.ParseError, file: string): ContentLoadError[] {
  return ParseResult.ArrayFormatter.formatErrorSync(err).map((issue) => ({
    path: formatIssuePath(file, issue.path),
    message: issue.message,
  }));
}

function formatIssuePath(file: string, path: readonly unknown[]): string {
  if (path.length === 0) return file;

  const parts = path.map(String);
  const first = parts[0] ?? "";
  const rest = parts.slice(1);
  if (/^\d+$/.test(first)) {
    return `${file}[${first}]${rest.length > 0 ? `:${rest.join(".")}` : ""}`;
  }

  return `${file}:${parts.join(".")}`;
}
