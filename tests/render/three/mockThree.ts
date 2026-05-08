import { vi } from "vitest";

const hoistedThreeMock = vi.hoisted(() => {
  const instances: unknown[] = [];

  class MockWebGLRenderer {
    readonly domElement: HTMLCanvasElement;
    outputColorSpace = "";
    readonly setClearColor = vi.fn();
    readonly setPixelRatio = vi.fn();
    readonly setSize = vi.fn();
    readonly render = vi.fn();
    readonly dispose = vi.fn();
    readonly forceContextLoss = vi.fn();

    constructor(options: { canvas?: HTMLCanvasElement } = {}) {
      this.domElement = options.canvas ?? document.createElement("canvas");
      instances.push(this);
    }
  }

  return {
    instances: instances as MockWebGLRenderer[],
    MockWebGLRenderer,
  };
});

vi.mock("three", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    WebGLRenderer: hoistedThreeMock.MockWebGLRenderer,
  };
});

export function getThreeMock(): typeof hoistedThreeMock {
  return hoistedThreeMock;
}

export function resetThreeMock(): void {
  hoistedThreeMock.instances.length = 0;
}
