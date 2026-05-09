import { unzlibSync, zlibSync } from "fflate";
import { deflate, inflate } from "pako";

export const LEGACY_PAKO_CODEC_VERSION = 1;
export const ZSTD_FALLBACK_CODEC_VERSION = 2;
export const CURRENT_CODEC_NAME = "zstd-fallback";

export interface CompressionResult {
  readonly bytes: Uint8Array;
  readonly codecName: string;
  readonly uncompressedByteLength: number;
  readonly legacyByteLength: number;
}

export function compressSaveBody(bodyBytes: Uint8Array, codecVersion: number): CompressionResult {
  const legacy = deflate(bodyBytes, { level: 6 });
  if (codecVersion === LEGACY_PAKO_CODEC_VERSION) {
    return {
      bytes: legacy,
      codecName: "pako-deflate",
      uncompressedByteLength: bodyBytes.byteLength,
      legacyByteLength: legacy.byteLength,
    };
  }
  if (codecVersion === ZSTD_FALLBACK_CODEC_VERSION) {
    const fallback = zlibSync(bodyBytes, { level: 9, mem: 12 });
    return {
      bytes: fallback,
      codecName: CURRENT_CODEC_NAME,
      uncompressedByteLength: bodyBytes.byteLength,
      legacyByteLength: legacy.byteLength,
    };
  }
  throw new RangeError(`unsupported save codec version ${codecVersion}`);
}

export function decompressSaveBody(compressed: Uint8Array, codecVersion: number): Uint8Array {
  if (codecVersion === LEGACY_PAKO_CODEC_VERSION) return inflate(compressed);
  if (codecVersion === ZSTD_FALLBACK_CODEC_VERSION) return unzlibSync(compressed);
  throw new RangeError(`unsupported save codec version ${codecVersion}`);
}
