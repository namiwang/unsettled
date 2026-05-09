import {
  type Camera,
  clampCamera,
  panCamera,
  type Point,
  type ViewportSize,
  type WorldPixelBounds,
} from "../../render/camera";

export type GamepadButtonAction =
  | "confirm"
  | "cancel"
  | "menuUp"
  | "menuDown"
  | "menuLeft"
  | "menuRight";

export interface GamepadBindings {
  readonly confirm: number;
  readonly cancel: number;
  readonly menuUp: number;
  readonly menuDown: number;
  readonly menuLeft: number;
  readonly menuRight: number;
}

export interface GamepadPollerOptions {
  readonly enabled?: boolean;
  readonly getGamepads: () => readonly (Gamepad | null)[];
  readonly bindings?: GamepadBindings;
  readonly onCameraPan?: (dx: number, dy: number) => void;
  readonly onCursorMove?: (dx: number, dy: number) => void;
  readonly onConfirm?: () => void;
  readonly onCancel?: () => void;
  readonly onMenuNavigate?: (direction: "up" | "down" | "left" | "right") => void;
  readonly onConnectionChange?: (connected: boolean, label: string) => void;
}

export interface GamepadPoller {
  readonly pollOnce: () => void;
  readonly start: () => void;
  readonly stop: () => void;
  readonly dispose: () => void;
}

export const DEFAULT_GAMEPAD_BINDINGS: GamepadBindings = {
  confirm: 0,
  cancel: 1,
  menuUp: 12,
  menuDown: 13,
  menuLeft: 14,
  menuRight: 15,
};

export const GAMEPAD_BINDINGS_STORAGE_KEY = "unsettled.gamepad.bindings.v1";

const POLL_MS = 1000 / 60;
const AXIS_DEADZONE = 0.18;
const CAMERA_PAN_PER_POLL = 18;
const CURSOR_PAN_PER_POLL = 10;

export function createGamepadPoller(options: GamepadPollerOptions): GamepadPoller {
  const bindings = options.bindings ?? DEFAULT_GAMEPAD_BINDINGS;
  let timer: ReturnType<typeof setInterval> | null = null;
  let wasConnected = false;
  let previousButtons = new Set<number>();

  const pollOnce = () => {
    if (options.enabled === false) return;
    const gamepad = options.getGamepads().find((candidate) => candidate?.connected) ?? null;
    if (!gamepad) {
      if (wasConnected) options.onConnectionChange?.(false, "Gamepad disconnected");
      wasConnected = false;
      previousButtons = new Set();
      return;
    }
    if (!wasConnected) options.onConnectionChange?.(true, gamepad.id || "Gamepad connected");
    wasConnected = true;

    const leftX = axis(gamepad, 0);
    const leftY = axis(gamepad, 1);
    if (leftX !== 0 || leftY !== 0) {
      options.onCameraPan?.(leftX * CAMERA_PAN_PER_POLL, leftY * CAMERA_PAN_PER_POLL);
    }

    const rightX = axis(gamepad, 2);
    const rightY = axis(gamepad, 3);
    if (rightX !== 0 || rightY !== 0) {
      options.onCursorMove?.(rightX * CURSOR_PAN_PER_POLL, rightY * CURSOR_PAN_PER_POLL);
    }

    const pressed = pressedButtons(gamepad);
    if (justPressed(pressed, previousButtons, bindings.confirm)) options.onConfirm?.();
    if (justPressed(pressed, previousButtons, bindings.cancel)) options.onCancel?.();
    if (justPressed(pressed, previousButtons, bindings.menuUp)) options.onMenuNavigate?.("up");
    if (justPressed(pressed, previousButtons, bindings.menuDown)) options.onMenuNavigate?.("down");
    if (justPressed(pressed, previousButtons, bindings.menuLeft)) options.onMenuNavigate?.("left");
    if (justPressed(pressed, previousButtons, bindings.menuRight)) options.onMenuNavigate?.("right");
    previousButtons = pressed;
  };

  return {
    pollOnce,
    start(): void {
      if (timer !== null || options.enabled === false) return;
      timer = setInterval(pollOnce, POLL_MS);
    },
    stop(): void {
      if (timer === null) return;
      clearInterval(timer);
      timer = null;
    },
    dispose(): void {
      if (timer !== null) clearInterval(timer);
      timer = null;
      previousButtons = new Set();
      wasConnected = false;
    },
  };
}

export function readStoredGamepadBindings(storage: Storage | null | undefined): GamepadBindings {
  if (!storage) return DEFAULT_GAMEPAD_BINDINGS;
  try {
    const raw = storage.getItem(GAMEPAD_BINDINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_GAMEPAD_BINDINGS;
    return normalizeGamepadBindings(JSON.parse(raw));
  } catch {
    return DEFAULT_GAMEPAD_BINDINGS;
  }
}

export function writeStoredGamepadBindings(
  storage: Storage | null | undefined,
  bindings: GamepadBindings,
): void {
  if (!storage) return;
  storage.setItem(GAMEPAD_BINDINGS_STORAGE_KEY, JSON.stringify(normalizeGamepadBindings(bindings)));
}

export function normalizeGamepadBindings(value: unknown): GamepadBindings {
  const input = value && typeof value === "object" ? (value as Partial<GamepadBindings>) : {};
  return {
    confirm: buttonIndex(input.confirm, DEFAULT_GAMEPAD_BINDINGS.confirm),
    cancel: buttonIndex(input.cancel, DEFAULT_GAMEPAD_BINDINGS.cancel),
    menuUp: buttonIndex(input.menuUp, DEFAULT_GAMEPAD_BINDINGS.menuUp),
    menuDown: buttonIndex(input.menuDown, DEFAULT_GAMEPAD_BINDINGS.menuDown),
    menuLeft: buttonIndex(input.menuLeft, DEFAULT_GAMEPAD_BINDINGS.menuLeft),
    menuRight: buttonIndex(input.menuRight, DEFAULT_GAMEPAD_BINDINGS.menuRight),
  };
}

export function applyGamepadCameraPan(
  camera: Camera,
  dx: number,
  dy: number,
  bounds: WorldPixelBounds,
  viewport: ViewportSize,
): void {
  panCamera(camera, dx / camera.zoom, dy / camera.zoom);
  clampCamera(camera, bounds, viewport);
}

export function applyGamepadCursorMove(
  cursor: Point,
  dx: number,
  dy: number,
  viewport: ViewportSize,
): Point {
  return {
    x: clamp(cursor.x + dx, 0, Math.max(0, viewport.width)),
    y: clamp(cursor.y + dy, 0, Math.max(0, viewport.height)),
  };
}

export function focusNextInteractive(direction: "up" | "down" | "left" | "right"): void {
  const focusables = Array.from(
    document.querySelectorAll<HTMLElement>(
      "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
    ),
  ).filter((element) => element.offsetParent !== null || element === document.activeElement);
  if (focusables.length === 0) return;
  const current = document.activeElement;
  const currentIndex = current instanceof HTMLElement ? focusables.indexOf(current) : -1;
  const delta = direction === "up" || direction === "left" ? -1 : 1;
  const nextIndex = (currentIndex + delta + focusables.length) % focusables.length;
  focusables[nextIndex]?.focus();
}

export function dispatchGamepadConfirm(): boolean {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) {
    active.click();
    return true;
  }
  return false;
}

export function dispatchGamepadCancel(): void {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function pressedButtons(gamepad: Gamepad): Set<number> {
  const pressed = new Set<number>();
  for (let index = 0; index < gamepad.buttons.length; index += 1) {
    if (gamepad.buttons[index]?.pressed) pressed.add(index);
  }
  return pressed;
}

function justPressed(current: ReadonlySet<number>, previous: ReadonlySet<number>, button: number): boolean {
  return current.has(button) && !previous.has(button);
}

function axis(gamepad: Gamepad, index: number): number {
  const raw = gamepad.axes[index] ?? 0;
  if (Math.abs(raw) < AXIS_DEADZONE) return 0;
  return raw;
}

function buttonIndex(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 31
    ? value
    : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
