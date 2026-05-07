import { describe, expect, it } from "vitest";

import {
  DEBUG_OVERLAYS,
  EMPTY_OVERLAYS,
  isOverlayEnabled,
  overlayMaskFromDigit,
} from "../../src/ui/debug/overlays";

describe("debug overlay mask", () => {
  it("toggles grid, hover, and spatial bucket overlays from digits", () => {
    let mask = EMPTY_OVERLAYS;
    mask = overlayMaskFromDigit(mask, 1);
    expect(isOverlayEnabled(mask, DEBUG_OVERLAYS.grid)).toBe(true);
    mask = overlayMaskFromDigit(mask, 2);
    expect(isOverlayEnabled(mask, DEBUG_OVERLAYS.hoverLabel)).toBe(true);
    mask = overlayMaskFromDigit(mask, 3);
    expect(isOverlayEnabled(mask, DEBUG_OVERLAYS.spatialBuckets)).toBe(true);
    mask = overlayMaskFromDigit(mask, 1);
    expect(isOverlayEnabled(mask, DEBUG_OVERLAYS.grid)).toBe(false);
  });

  it("clears all overlays with digit 0", () => {
    const mask = DEBUG_OVERLAYS.grid | DEBUG_OVERLAYS.hoverLabel | DEBUG_OVERLAYS.spatialBuckets;
    expect(overlayMaskFromDigit(mask, 0)).toBe(EMPTY_OVERLAYS);
  });
});
