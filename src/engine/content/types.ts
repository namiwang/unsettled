import type { ContentBundle, Manifest } from "./schema";

export type AppStatus = "booting" | "ready" | "error";

export interface ContentLoadError {
  /** dot-path through the offending def, or file-relative locator. */
  path: string;
  message: string;
}

export type BootResult =
  | {
      ok: true;
      bundle: ContentBundle;
      manifest: Manifest;
    }
  | {
      ok: false;
      errors: ContentLoadError[];
    };
