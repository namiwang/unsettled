import { type PerspectiveCamera, Vector3 } from "three";

import type { Camera } from "../camera";
import { TILE_SIZE } from "../constants";
import type { RenderSurface } from "../types";

const MIN_CAMERA_HEIGHT = 4;
const FAR_PADDING_TILES = 32;
const CAMERA_TILT_RATIO = 0.02;
const MAX_CAMERA_TILT_TILES = 0.5;

export class ThreeCameraController {
  private readonly target = new Vector3();

  sync(camera: PerspectiveCamera, source: Camera, surface: RenderSurface): void {
    const aspect = surface.height > 0 ? surface.width / surface.height : 1;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }

    const centerX = (source.x + surface.width / (2 * source.zoom)) / TILE_SIZE;
    const centerZ = (source.y + surface.height / (2 * source.zoom)) / TILE_SIZE;
    const verticalTiles = surface.height / (source.zoom * TILE_SIZE);
    const fovRadians = (camera.fov * Math.PI) / 180;
    const height = Math.max(MIN_CAMERA_HEIGHT, verticalTiles / (2 * Math.tan(fovRadians / 2)));

    const tiltTiles = Math.min(MAX_CAMERA_TILT_TILES, verticalTiles * CAMERA_TILT_RATIO);
    camera.position.set(centerX, height, centerZ - tiltTiles);
    camera.near = Math.max(0.05, height / 1024);
    camera.far = Math.max(camera.far, height + FAR_PADDING_TILES);
    camera.up.set(0, 0, -1);
    this.target.set(centerX, 0, centerZ);
    camera.lookAt(this.target);
    camera.updateProjectionMatrix();
  }
}
