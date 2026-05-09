import { describe, expect, it, vi } from "vitest";

import {
  applyGamepadCursorMove,
  createGamepadPoller,
  DEFAULT_GAMEPAD_BINDINGS,
  readStoredGamepadBindings,
  writeStoredGamepadBindings,
} from "../../src/ui/input/gamepad";

describe("gamepad input", () => {
  it("maps standard gamepad buttons and sticks", () => {
    const onCameraPan = vi.fn();
    const onCursorMove = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const onMenuNavigate = vi.fn();
    const poller = createGamepadPoller({
      getGamepads: () => [fakeGamepad({ axes: [0.5, -0.25], pressed: [0, 13] })],
      onCameraPan,
      onCursorMove,
      onConfirm,
      onCancel,
      onMenuNavigate,
    });

    poller.pollOnce();
    expect(onCameraPan).toHaveBeenCalled();
    expect(onCursorMove).not.toHaveBeenCalled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onMenuNavigate).toHaveBeenCalledWith("down");

    poller.pollOnce();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("maps right-stick movement to a clamped virtual cursor", () => {
    const onCursorMove = vi.fn();
    const poller = createGamepadPoller({
      getGamepads: () => [fakeGamepad({ axes: [0, 0, 0.75, -0.5], pressed: [] })],
      onCursorMove,
    });

    poller.pollOnce();
    expect(onCursorMove).toHaveBeenCalledWith(7.5, -5);
    expect(applyGamepadCursorMove({ x: 98, y: 3 }, 10, -8, { width: 100, height: 50 })).toEqual({
      x: 100,
      y: 0,
    });
  });

  it("persists rebinding settings", () => {
    const storage = new MapStorage();
    const next = {
      ...DEFAULT_GAMEPAD_BINDINGS,
      confirm: 2,
      cancel: 3,
      menuUp: 4,
      menuDown: 5,
      menuLeft: 6,
      menuRight: 7,
    };
    writeStoredGamepadBindings(storage, next);
    expect(readStoredGamepadBindings(storage)).toEqual(next);
  });
});

function fakeGamepad(options: {
  readonly axes?: readonly number[];
  readonly pressed?: readonly number[];
}): Gamepad {
  const pressed = new Set(options.pressed ?? []);
  return {
    axes: [...(options.axes ?? [])],
    buttons: Array.from({ length: 16 }, (_, index) => ({
      pressed: pressed.has(index),
      touched: pressed.has(index),
      value: pressed.has(index) ? 1 : 0,
    })),
    connected: true,
    id: "standard-test-pad",
    index: 0,
    mapping: "standard",
    timestamp: 1,
    vibrationActuator: null,
  } as unknown as Gamepad;
}

class MapStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length(): number {
    return this.values.size;
  }
  clear(): void {
    this.values.clear();
  }
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}
