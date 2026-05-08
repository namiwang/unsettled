import { AmbientLight, DirectionalLight, type Scene } from "three";

import type { DayCycleSample } from "./day-cycle";
import { blendHexColors, type SeasonMood } from "./season-mood";

export const SUN_LIGHT_NAME = "sun-directional";
export const SUN_TARGET_NAME = "sun-target";
export const AMBIENT_LIGHT_NAME = "seasonal-ambient";
export const SUN_DISTANCE = 96;

export interface SunLightingRig {
  readonly ambientLight: AmbientLight;
  readonly sunLight: DirectionalLight;
}

export function createSunLightingRig(scene: Scene): SunLightingRig {
  const ambientLight = new AmbientLight("#edf0ff", 0.72);
  ambientLight.name = AMBIENT_LIGHT_NAME;

  const sunLight = new DirectionalLight("#fff0c8", 1.05);
  sunLight.name = SUN_LIGHT_NAME;
  sunLight.position.set(32, 52, 24);
  sunLight.target.name = SUN_TARGET_NAME;
  sunLight.castShadow = false;

  scene.add(ambientLight);
  scene.add(sunLight);
  scene.add(sunLight.target);
  return { ambientLight, sunLight };
}

export function applySunLighting(rig: SunLightingRig, day: DayCycleSample, mood: SeasonMood): void {
  rig.ambientLight.color.set(blendHexColors(day.ambientColor, mood.ambientColor, 0.42));
  rig.ambientLight.intensity = clamp(day.ambientIntensity * mood.ambientIntensity, 0.2, 1.2);

  rig.sunLight.color.set(blendHexColors(day.sunColor, mood.sunColor, 0.35));
  rig.sunLight.intensity = clamp(day.intensity * mood.sunIntensity, 0.08, 1.6);
  rig.sunLight.position.set(
    day.direction.x * SUN_DISTANCE,
    Math.max(4, day.direction.y * SUN_DISTANCE),
    day.direction.z * SUN_DISTANCE,
  );
  rig.sunLight.target.position.set(0, 0, 0);
  rig.sunLight.target.updateMatrixWorld();
  rig.sunLight.updateMatrixWorld();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
