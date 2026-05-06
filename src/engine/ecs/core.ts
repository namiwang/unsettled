import { Core, LogLevel, Scene, setGlobalLogLevel } from "@esengine/ecs-framework";

/**
 * ESEngine `Core` is a process singleton. We hide that behind a tiny
 * lifecycle helper: tests and the app shell call `installCore` and
 * `uninstallCore` so global state never leaks across sims.
 *
 * Audit checklist (notes/tech/runtime/libraries.md → ESEngine integration):
 *  - tick: `Core.update(0.25)` is invoked from `tickOnce` only
 *  - rng: no `Math.random` in our scopes (lint-enforced)
 *  - iteration: empty matchers in 1.2; phase 2.1 sorts by stable id
 *  - ids: stable u32 wrapper deferred until first agent (phase 1.4)
 *  - serialization: custom snapshot, not `Scene.serialize()`
 */

export interface InstalledCore {
  scene: Scene;
  /** advance the framework by one fixed-step tick (0.25 s game time) */
  update: (dt: number) => void;
  /** disposes the global Core; safe to call repeatedly */
  dispose: () => void;
}

export function installCore(): InstalledCore {
  // Quiet the framework's lifecycle logging — we surface our own state via
  // the dev panel and replay harness. `Warn`/`Error` still come through.
  setGlobalLogLevel(LogLevel.Warn);

  if (Core.Instance !== null) {
    Core.destroy();
  }
  Core.create({ debug: false });

  const scene = new Scene();
  scene.name = "world";
  Core.setScene(scene);
  scene.begin();

  let disposed = false;
  return {
    scene,
    update(dt: number): void {
      if (disposed) return;
      Core.update(dt);
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      Core.destroy();
    },
  };
}
