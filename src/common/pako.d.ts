declare module "pako" {
  export interface DeflateOptions {
    readonly level?: -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
  }

  export interface InflateOptions {
    readonly raw?: boolean;
  }

  export function deflate(
    data: Uint8Array | ArrayBuffer | string,
    options?: DeflateOptions,
  ): Uint8Array;

  export function inflate(data: Uint8Array | ArrayBuffer, options?: InflateOptions): Uint8Array;
}