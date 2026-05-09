import { deflateSync, inflateSync } from "fflate";

import { stableStringify } from "../persistence/stableJson";
import type { SessionRecord } from "./recorder";

export const SESSION_FORMAT_VERSION = 1;
export const SESSION_WARN_BYTES = 100 * 1024;
export const SESSION_MAX_FRAGMENT_BYTES = 100 * 1024;
export const SESSION_FRAGMENT_PREFIX = "#session=v1.";
export const SESSION_FILE_EXTENSION = ".session";
export const SESSION_FILE_MIME = "application/vnd.unsettled.session+json";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

export interface SessionExportResult {
  /** URL-fragment-safe record. May be truncated when the fragment cap is exceeded. */
  readonly record: SessionRecord;
  /** Full record for the file fallback and postcard/checkpoint payloads. Never URL-truncated. */
  readonly fileRecord: SessionRecord;
  readonly encoded: string;
  readonly fragment: string;
  readonly byteLength: number;
  readonly file: SessionExportFile;
  readonly warnings: readonly string[];
  readonly truncatedInputCount: number;
}

export interface SessionExportFile {
  readonly filename: string;
  readonly mimeType: string;
  readonly contents: string;
  readonly byteLength: number;
}

export interface SessionExportOptions {
  readonly warnAtBytes?: number;
  readonly maxFragmentBytes?: number;
}

export function exportSessionRecord(
  record: SessionRecord,
  options: SessionExportOptions = {},
): SessionExportResult {
  const warnAtBytes = options.warnAtBytes ?? SESSION_WARN_BYTES;
  const maxFragmentBytes = options.maxFragmentBytes ?? SESSION_MAX_FRAGMENT_BYTES;
  const fileRecord = normalizeSessionRecord(record);
  const fileContents = sessionRecordToString(fileRecord);
  let candidate = fileRecord;
  let compressed = compressRecord(candidate);
  const originalByteLength = compressed.byteLength;
  let truncatedInputCount = 0;

  while (compressed.byteLength > maxFragmentBytes && candidate.inputs.length > 0) {
    truncatedInputCount += 1;
    candidate = {
      ...candidate,
      truncatedInputCount,
      inputs: candidate.inputs.slice(1),
    };
    compressed = compressRecord(candidate);
  }

  const encoded = base64UrlEncode(compressed);
  const warnings: string[] = [];
  if (originalByteLength > warnAtBytes) {
    warnings.push(`session export is ${formatBytes(originalByteLength)}; use file fallback if the URL is too long`);
  }
  if (truncatedInputCount > 0) {
    warnings.push(`${truncatedInputCount} older input events were truncated to fit the URL fragment`);
  }
  return {
    record: candidate,
    fileRecord,
    encoded,
    fragment: SESSION_FRAGMENT_PREFIX + encoded,
    byteLength: compressed.byteLength,
    file: {
      filename: sessionFileName(fileRecord),
      mimeType: SESSION_FILE_MIME,
      contents: fileContents,
      byteLength: TEXT_ENCODER.encode(fileContents).byteLength,
    },
    warnings,
    truncatedInputCount,
  };
}

export function importSessionRecord(encoded: string): SessionRecord {
  const payload = encoded.startsWith(SESSION_FRAGMENT_PREFIX)
    ? encoded.slice(SESSION_FRAGMENT_PREFIX.length)
    : encoded.startsWith("session=v1.")
      ? encoded.slice("session=v1.".length)
      : encoded;
  const bytes = base64UrlDecode(payload);
  const json = TEXT_DECODER.decode(inflateSync(bytes));
  return parseSessionRecord(JSON.parse(json));
}

export function importSessionFile(contents: string): SessionRecord {
  const trimmed = contents.trim();
  if (trimmed.startsWith("{")) return parseSessionRecord(JSON.parse(trimmed));
  return importSessionRecord(trimmed);
}

export function parseSessionFragment(hash: string): SessionRecord | null {
  const normalized = hash.startsWith("#") ? hash : `#${hash}`;
  if (!normalized.startsWith(SESSION_FRAGMENT_PREFIX)) return null;
  return importSessionRecord(normalized);
}

export function sessionRecordToString(record: SessionRecord): string {
  return stableStringify(normalizeSessionRecord(record));
}

function compressRecord(record: SessionRecord): Uint8Array {
  return deflateSync(TEXT_ENCODER.encode(sessionRecordToString(record)), { level: 9 });
}

function normalizeSessionRecord(record: SessionRecord): SessionRecord {
  return {
    version: SESSION_FORMAT_VERSION,
    seed: record.seed,
    contentVersion: record.contentVersion,
    startedTick: Math.max(0, Math.trunc(record.startedTick)),
    finalTick: Math.max(0, Math.trunc(record.finalTick)),
    ...(record.truncatedInputCount !== undefined
      ? { truncatedInputCount: Math.max(0, Math.trunc(record.truncatedInputCount)) }
      : {}),
    inputs: [...record.inputs]
      .map((entry) => ({
        assignedTick: Math.max(0, Math.trunc(entry.assignedTick)),
        order: Math.max(0, Math.trunc(entry.order)),
        input: entry.input,
      }))
      .sort((left, right) => left.assignedTick - right.assignedTick || left.order - right.order),
  };
}

function parseSessionRecord(value: unknown): SessionRecord {
  if (!value || typeof value !== "object") throw new Error("session record must be an object");
  const input = value as Partial<SessionRecord>;
  if (input.version !== SESSION_FORMAT_VERSION) throw new Error("unsupported session version");
  if (typeof input.seed !== "string") throw new Error("session seed must be a string");
  if (typeof input.contentVersion !== "string") {
    throw new Error("session contentVersion must be a string");
  }
  if (!Number.isInteger(input.startedTick) || !Number.isInteger(input.finalTick)) {
    throw new Error("session ticks must be integers");
  }
  if (!Array.isArray(input.inputs)) throw new Error("session inputs must be an array");
  return normalizeSessionRecord(input as SessionRecord);
}

function base64UrlEncode(bytes: Uint8Array): string {
  const base64 =
    typeof Buffer !== "undefined"
      ? Buffer.from(bytes).toString("base64")
      : browserBase64Encode(bytes);
  return base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(
    Math.ceil(value.length / 4) * 4,
    "=",
  );
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(padded, "base64"));
  return browserBase64Decode(padded);
}

function browserBase64Encode(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    const chunk = bytes.subarray(index, index + 0x8000);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function browserBase64Decode(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function sessionFileName(record: SessionRecord): string {
  const seed = record.seed.replace(/[^a-zA-Z0-9_-]/gu, "-").slice(0, 32) || "seed";
  const tick = Math.max(0, Math.trunc(record.finalTick));
  return `unsettled-${seed}-tick-${tick}${SESSION_FILE_EXTENSION}`;
}
