import { describe, expect, it } from "vitest";

import { type Camera } from "../../src/render/camera";
import { TILE_SIZE, ZOOM_STEPS } from "../../src/render/constants";
import { pickTile, screenToTile, tileToScreen } from "../../src/render/picking";
import { Terrain, TILE_GRASS, TILE_WATER } from "../../src/runtime/world";

describe("picking", () => {
  it("round-trips tile coordinates across zoom steps", () => {
    for (const zoom of ZOOM_STEPS) {
      const camera: Camera = { x: 84, y: 36, zoom };
      const screen = tileToScreen(10, 7, camera);
      const picked = screenToTile(
        screen.x + (TILE_SIZE * zoom) / 2,
        screen.y + (TILE_SIZE * zoom) / 2,
        camera,
        2,
        { width: 64, height: 64 },
      );
      expect(picked).toEqual({ x: 10, y: 7 });
    }
  });

  it("returns null outside the map", () => {
    const camera: Camera = { x: 0, y: 0, zoom: 1 };
    expect(screenToTile(-1, 10, camera, 1, { width: 64, height: 64 })).toBeNull();
    expect(screenToTile(64 * TILE_SIZE + 1, 10, camera, 1, { width: 64, height: 64 })).toBeNull();
  });

  it("returns terrain type details", () => {
    const terrain = new Terrain({ width: 2, height: 2 });
    terrain.set(0, 0, TILE_GRASS);
    terrain.set(1, 0, TILE_WATER);
    expect(pickTile(TILE_SIZE + 1, 1, { x: 0, y: 0, zoom: 1 }, 1, terrain)).toEqual({
      x: 1,
      y: 0,
      tileId: 1,
      terrainId: TILE_WATER,
      terrainName: "water",
    });
  });
});
