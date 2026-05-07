import { Core, LogLevel, Scene, setGlobalLogLevel } from "@esengine/ecs-framework";

/**
 * ESEngine `Core` is a process singleton. We hide that behind a tiny
 * lifecycle helper: tests and the app shell call `installCore` so scenes can
 * be advanced and disposed without leaking global framework state.
 *
 * Audit checklist (notes/tech/runtime/libraries.md → ESEngine integration):
 *  - tick: each installed `Scene` is advanced from `tickOnce` only
 *  - rng: no `Math.random` in our scopes (lint-enforced)
 *  - serialization: custom snapshot, not `Scene.serialize()`
 */

export interface InstalledCore {
  scene: Scene;
  /** advance the installed scene by one fixed-step tick (0.25 s game time) */
  update: (dt: number) => void;
  /** disposes the global Core; safe to call repeatedly */
  dispose: () => void;
}

let activeCoreInstalls = 0;

export function installCore(): InstalledCore {
  // Quiet the framework's lifecycle logging — we surface our own state via
  // the dev panel. `Warn`/`Error` still come through.
  setGlobalLogLevel(LogLevel.Warn);

  if (Core.Instance === null) {
    Core.create({ debug: false });
  }
  activeCoreInstalls += 1;

  const scene = new Scene();
  scene.name = "world";
  scene.begin();

  let disposed = false;
  return {
    scene,
    update(dt: number): void {
      if (disposed) return;
      void dt;
      scene.update();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      activeCoreInstalls = Math.max(0, activeCoreInstalls - 1);
      scene.end();
      if (activeCoreInstalls === 0) {
        Core.destroy();
      }
    },
  };
}
