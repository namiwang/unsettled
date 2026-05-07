import {
  createSimWorkerHost,
  type WorkerHandle,
  type WorkerToMain,
} from "../../../src/engine/worker";

export const TEST_CONTENT_BUNDLE = {
  contentVersion: "0.0.0",
  resources: [],
  buildings: [],
  professions: [],
};

export class LoopbackWorker implements WorkerHandle {
  readonly messagesToWorker: unknown[] = [];
  private readonly messageListeners = new Set<(event: MessageEvent<unknown>) => void>();
  private readonly errorListeners = new Set<(event: ErrorEvent) => void>();
  private nowMs = 0;
  private readonly host = createSimWorkerHost({
    autoLoop: false,
    now: () => this.nowMs,
    postMessage: (message) => this.emitMessage(message),
  });

  postMessage(message: unknown): void {
    this.messagesToWorker.push(message);
    this.host.receive(message);
  }

  terminate(): void {
    this.host.dispose();
  }

  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  addEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  addEventListener(
    type: "message" | "error",
    listener: ((event: MessageEvent<unknown>) => void) | ((event: ErrorEvent) => void),
  ): void {
    if (type === "message")
      this.messageListeners.add(listener as (event: MessageEvent<unknown>) => void);
    else this.errorListeners.add(listener as (event: ErrorEvent) => void);
  }

  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "error", listener: (event: ErrorEvent) => void): void;
  removeEventListener(
    type: "message" | "error",
    listener: ((event: MessageEvent<unknown>) => void) | ((event: ErrorEvent) => void),
  ): void {
    if (type === "message")
      this.messageListeners.delete(listener as (event: MessageEvent<unknown>) => void);
    else this.errorListeners.delete(listener as (event: ErrorEvent) => void);
  }

  advanceNow(ms: number): void {
    this.nowMs += ms;
  }

  emitError(message = "worker terminated"): void {
    const event = new ErrorEvent("error", { message });
    for (const listener of this.errorListeners) listener(event);
  }

  private emitMessage(message: WorkerToMain): void {
    const event = { data: message } as MessageEvent<unknown>;
    for (const listener of this.messageListeners) listener(event);
  }
}
