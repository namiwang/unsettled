import buildingsJson from "../../../content/base/buildings.json";
// JSON imports are inlined at build time; production never fetches content
// over the network (see notes/tech/web/build-deploy.md).
import manifestJson from "../../../content/base/manifest.json";
import professionsJson from "../../../content/base/professions.json";
import resourcesJson from "../../../content/base/resources.json";
import type { AppStatus, BootResult, ContentLoadError } from "./types";
import { parseBundle } from "./validate";

export type { AppStatus, BootResult, ContentLoadError };

/**
 * Boot-time validator. Runs on the main thread in phase 1; moves to the
 * worker init in phase 5.
 */
export async function bootContent(): Promise<BootResult> {
  const parsed = parseBundle({
    manifest: manifestJson,
    resources: resourcesJson,
    buildings: buildingsJson,
    professions: professionsJson,
  });

  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  return { ok: true, manifest: parsed.result.manifest, bundle: parsed.result.bundle };
}
