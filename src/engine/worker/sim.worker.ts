import { createSimWorkerHost } from "./host";

const scope = self as DedicatedWorkerGlobalScope;
const host = createSimWorkerHost({
  postMessage(message, transfer) {
    scope.postMessage(message, transfer);
  },
});

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  host.receive(event.data);
});

export {};
