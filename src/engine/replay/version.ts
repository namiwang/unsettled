import pkg from "../../../package.json";

/**
 * Captures the `@esengine/*` package set this binary was built against.
 * The replay fixture stores this string at write time; the runner compares
 * the run's value against the fixture's value and surfaces a clear error
 * on mismatch (phase 1.2 = audit finding, phase 6.2 = hard gate).
 */
export const ENGINE_VERSION = formatEngineVersion();

interface PackageJson {
  dependencies?: Record<string, string>;
}

function formatEngineVersion(): string {
  const deps = (pkg as PackageJson).dependencies ?? {};
  const parts: string[] = [];
  const wanted = [
    "@esengine/ecs-framework",
    "@esengine/ecs-framework-math",
    "@esengine/procgen",
    "@esengine/spatial",
    "@esengine/fsm",
    "@esengine/pathfinding",
  ];
  for (const name of wanted) {
    const v = deps[name];
    if (typeof v === "string") {
      const clean = v.replace(/^[\^~]/, "");
      parts.push(`${name.replace("@esengine/", "")}@${clean}`);
    }
  }
  return parts.join(" ");
}
