export const DEBUG_OVERLAYS = {
  grid: 1 << 0,
  hoverLabel: 1 << 1,
  spatialBuckets: 1 << 2,
} as const;

export type DebugOverlayId = (typeof DEBUG_OVERLAYS)[keyof typeof DEBUG_OVERLAYS];
export type OverlayMask = number;

export const EMPTY_OVERLAYS: OverlayMask = 0;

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
    default:
      return mask;
  }
}
