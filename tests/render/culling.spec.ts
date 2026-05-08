import { describe, expect, it } from "vitest";

import {
  pointInCullBounds,
  rectIntersectsCullBounds,
  tileCullBounds,
} from "../../src/render/culling";

describe("tile culling", () => {
  it("converts camera viewport pixels into deterministic tile bounds", () => {
    const bounds = tileCullBounds({
      camera: { x: 24 * 10, y: 24 * 20, zoom: 1 },
      surface: { width: 240, height: 120 },
      mapWidth: 64,
      mapHeight: 64,
      marginTiles: 2,
    });

    expect(bounds).toEqual({ minX: 8, minY: 18, maxX: 22, maxY: 27 });
  });

  it("tests points and rectangles against half-open bounds", () => {
    const bounds = { minX: 4, minY: 5, maxX: 12, maxY: 13 };

    expect(pointInCullBounds(bounds, 4, 5)).toBe(true);
    expect(pointInCullBounds(bounds, 11, 12)).toBe(true);
    expect(pointInCullBounds(bounds, 12, 12)).toBe(false);
    expect(rectIntersectsCullBounds(bounds, 10, 11, 3, 3)).toBe(true);
    expect(rectIntersectsCullBounds(bounds, 12, 13, 2, 2)).toBe(false);
  });
});
