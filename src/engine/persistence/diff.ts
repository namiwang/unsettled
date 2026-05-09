import { deflate, inflate } from "pako";

import { checksumBytes, checksumsEqual } from "./checksum";
import { PersistenceError } from "./types";

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

interface SnapshotByteDiff {
  readonly kind: "snapshot-byte-diff-v1";
  readonly baseChecksum: string;
  readonly targetChecksum: string;
  readonly targetByteLength: number;
  readonly prefixLength: number;
  readonly suffixLength: number;
  readonly patch: readonly number[];
}

export interface SnapshotDiffInfo {
  readonly baseChecksum: string;
  readonly targetChecksum: string;
  readonly targetByteLength: number;
  readonly diffByteLength: number;
  readonly patchByteLength: number;
}

export function createSnapshotDiff(
  baseSnapshot: Uint8Array,
  targetSnapshot: Uint8Array,
): { readonly payload: Uint8Array; readonly info: SnapshotDiffInfo } {
  const prefixLength = commonPrefixLength(baseSnapshot, targetSnapshot);
  const suffixLength = commonSuffixLength(baseSnapshot, targetSnapshot, prefixLength);
  const patch = targetSnapshot.subarray(prefixLength, targetSnapshot.byteLength - suffixLength);
  const diff: SnapshotByteDiff = {
    kind: "snapshot-byte-diff-v1",
    baseChecksum: checksumBytes(baseSnapshot),
    targetChecksum: checksumBytes(targetSnapshot),
    targetByteLength: targetSnapshot.byteLength,
    prefixLength,
    suffixLength,
    patch: Array.from(patch),
  };
  const payload = deflate(TEXT_ENCODER.encode(JSON.stringify(diff)), { level: 9 });
  return {
    payload,
    info: {
      baseChecksum: diff.baseChecksum,
      targetChecksum: diff.targetChecksum,
      targetByteLength: diff.targetByteLength,
      diffByteLength: payload.byteLength,
      patchByteLength: patch.byteLength,
    },
  };
}

export function applySnapshotDiff(baseSnapshot: Uint8Array, diffPayload: Uint8Array): Uint8Array {
  let diff: SnapshotByteDiff;
  try {
    diff = JSON.parse(TEXT_DECODER.decode(inflate(diffPayload))) as SnapshotByteDiff;
  } catch (error) {
    throw new PersistenceError("decode", "autosave diff could not be inflated or parsed", {
      cause: error,
    });
  }
  if (diff.kind !== "snapshot-byte-diff-v1") {
    throw new PersistenceError("decode", "autosave diff has an unsupported kind");
  }
  if (!checksumsEqual(checksumBytes(baseSnapshot), diff.baseChecksum)) {
    throw new PersistenceError("checksum-mismatch", "autosave diff base checksum does not match");
  }
  const patch = Uint8Array.from(diff.patch);
  const result = new Uint8Array(diff.targetByteLength);
  result.set(baseSnapshot.subarray(0, diff.prefixLength), 0);
  result.set(patch, diff.prefixLength);
  if (diff.suffixLength > 0) {
    result.set(
      baseSnapshot.subarray(baseSnapshot.byteLength - diff.suffixLength),
      diff.targetByteLength - diff.suffixLength,
    );
  }
  if (!checksumsEqual(checksumBytes(result), diff.targetChecksum)) {
    throw new PersistenceError("checksum-mismatch", "autosave diff target checksum does not match");
  }
  return result;
}

function commonPrefixLength(left: Uint8Array, right: Uint8Array): number {
  const limit = Math.min(left.byteLength, right.byteLength);
  let index = 0;
  while (index < limit && left[index] === right[index]) index += 1;
  return index;
}

function commonSuffixLength(left: Uint8Array, right: Uint8Array, prefixLength: number): number {
  const limit = Math.min(left.byteLength, right.byteLength) - prefixLength;
  let suffix = 0;
  while (
    suffix < limit &&
    left[left.byteLength - 1 - suffix] === right[right.byteLength - 1 - suffix]
  ) {
    suffix += 1;
  }
  return suffix;
}
