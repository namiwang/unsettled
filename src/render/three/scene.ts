import { Color, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from "three";

import { createSunLightingRig, type SunLightingRig } from "./lighting/sun";

export const THREE_BACKGROUND = "#121821";
export const THREE_CAMERA_FOV = 50;

export interface ThreeSceneGraph {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly lighting: SunLightingRig;
}

export function createThreeScene(canvas: HTMLCanvasElement): ThreeSceneGraph {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(THREE_BACKGROUND, 1);

  const scene = new Scene();
  scene.background = new Color(THREE_BACKGROUND);

  const camera = new PerspectiveCamera(THREE_CAMERA_FOV, 1, 0.1, 4096);
  camera.up.set(0, 0, -1);

  const lighting = createSunLightingRig(scene);

  return { renderer, scene, camera, lighting };
}
