import { Effect } from "effect";

import buildingsJson from "../../../content/base/buildings.json";
// JSON imports are inlined at build time; production never fetches content
// over the network (see notes/tech/web/build-deploy.md).
import manifestJson from "../../../content/base/manifest.json";
import professionsJson from "../../../content/base/professions.json";
import resourcesJson from "../../../content/base/resources.json";
import tradersJson from "../../../content/base/traders.json";
import type { AppStatus, BootResult, ContentLoadError } from "./types";
import { parseBundleEffect } from "./validate";

export type { AppStatus, BootResult, ContentLoadError };

/**
 * Boot-time validator. Runs on the main thread in phase 1; moves to the
 * worker init in phase 5.
 */
export async function bootContent(): Promise<BootResult> {
  return Effect.runPromise(bootContentEffect());
}

const bootContentEffect = (): Effect.Effect<BootResult> =>
  parseBundleEffect({
    manifest: manifestJson,
    resources: resourcesJson,
    buildings: buildingsJson,
    professions: professionsJson,
    traders: tradersJson,
  }).pipe(
    Effect.match({
      onFailure: (errors) => ({ ok: false, errors }),
      onSuccess: ({ manifest, bundle }) => ({ ok: true, manifest, bundle }),
    }),
  );
