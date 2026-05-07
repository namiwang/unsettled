import { describe, expect, it } from "vitest";

import {
  centerCameraOnTile,
  clampCamera,
  createCamera,
  defaultWorldBounds,
  panByArrowKey,
  screenToWorld,
  zoomCameraAt,
} from "../../src/render/camera";

describe("camera", () => {
  it("keeps the cursor world point invariant when zooming", () => {
    const camera = { x: 120, y: 80, zoom: 1 as const };
    const cursor = { x: 240, y: 160 };
    const before = screenToWorld(cursor, camera);
    zoomCameraAt(camera, cursor, 2, defaultWorldBounds(), { width: 800, height: 600 });
    const after = screenToWorld(cursor, camera);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("clamps the viewport center inside map bounds", () => {
    const camera = { x: 9999, y: -9999, zoom: 1 as const };
    const bounds = defaultWorldBounds();
    const viewport = { width: 800, height: 600 };
    clampCamera(camera, bounds, viewport);
    const center = screenToWorld({ x: viewport.width / 2, y: viewport.height / 2 }, camera);
    expect(center.x).toBeGreaterThanOrEqual(0);
    expect(center.x).toBeLessThanOrEqual(bounds.width);
    expect(center.y).toBeGreaterThanOrEqual(0);
    expect(center.y).toBeLessThanOrEqual(bounds.height);
  });

  it("centers the viewport on a source tile", () => {
    const camera = createCamera();
    const viewport = { width: 240, height: 120 };
    centerCameraOnTile(camera, 12, 8, defaultWorldBounds(), viewport);
    const center = screenToWorld({ x: viewport.width / 2, y: viewport.height / 2 }, camera);
    expect(center.x).toBeCloseTo(300);
    expect(center.y).toBeCloseTo(204);
  });

  it("pans by arrow key in world units", () => {
    const camera = createCamera();
    expect(panByArrowKey("ArrowRight", camera)).toBe(true);
    expect(camera.x).toBe(50);
    expect(panByArrowKey("Escape", camera)).toBe(false);
  });
});
