export const DEBUG_OVERLAYS = {
  grid: 1 << 0,
  hoverLabel: 1 << 1,
  spatialBuckets: 1 << 2,
  pathLines: 1 << 3,
  costGrid: 1 << 4,
  stuckIndicators: 1 << 5,
} as const;

export type DebugOverlayId = (typeof DEBUG_OVERLAYS)[keyof typeof DEBUG_OVERLAYS];
export type OverlayMask = number;

export const EMPTY_OVERLAYS: OverlayMask = 0;
export const OVERLAY_STORAGE_KEY = "unsettled.debug.overlays";

export function isOverlayEnabled(mask: OverlayMask, overlay: DebugOverlayId): boolean {
  return (mask & overlay) !== 0;
}

export function toggleOverlay(mask: OverlayMask, overlay: DebugOverlayId): OverlayMask {
  return mask ^ overlay;
}

export function overlayMaskFromDigit(mask: OverlayMask, digit: number): OverlayMask {
  switch (digit) {
    case 0:
      return EMPTY_OVERLAYS;
    case 1:
      return toggleOverlay(mask, DEBUG_OVERLAYS.grid);
    case 2:
      return toggleOverlay(mask, DEBUG_OVERLAYS.hoverLabel);
    case 3:
      return toggleOverlay(mask, DEBUG_OVERLAYS.spatialBuckets);
    case 4:
      return toggleOverlay(mask, DEBUG_OVERLAYS.pathLines);
    case 5:
      return toggleOverlay(mask, DEBUG_OVERLAYS.costGrid);
    case 6:
      return toggleOverlay(mask, DEBUG_OVERLAYS.stuckIndicators);
    default:
      return mask;
  }
}

interface OverlayStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readStoredOverlayMask(storage: OverlayStorage | null): OverlayMask {
  if (!storage) return EMPTY_OVERLAYS;
  const raw = storage.getItem(OVERLAY_STORAGE_KEY);
  if (raw === null) return EMPTY_OVERLAYS;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : EMPTY_OVERLAYS;
}

export function writeStoredOverlayMask(storage: OverlayStorage | null, mask: OverlayMask): void {
  if (!storage) return;
  storage.setItem(OVERLAY_STORAGE_KEY, String(mask));
}
