import type { WorkerHandle } from "./runtime";

export function createWorkerSim(): WorkerHandle {
  return new Worker(new URL("./sim.worker.ts", import.meta.url), {
    type: "module",
    name: "unsettled-sim",
  });
}
