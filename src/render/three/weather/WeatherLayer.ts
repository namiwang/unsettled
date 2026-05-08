import { Group } from "three";

import type { RenderSnapshotView } from "../../snapshot-decoder";
import type { RendererFrameInput } from "../../types";
import type { SeasonIndex } from "../terrain/season";
import {
  estimateWeatherParticleFrameMs,
  type WeatherKind,
  type WeatherParticleDebugInfo,
} from "./common";
import { DUST_PARTICLE_CAP, DustParticleSystem } from "./dust";
import { RAIN_PARTICLE_CAP, RainParticleSystem } from "./rain";
import { SNOW_PARTICLE_CAP, SnowParticleSystem } from "./snow";

export interface WeatherLayerDebugInfo {
  readonly activeKind: WeatherKind | null;
  readonly systems: readonly WeatherParticleDebugInfo[];
  readonly totalParticles: number;
  readonly drawCalls: number;
  readonly estimatedFrameMs: number;
}

export class WeatherParticleLayer {
  readonly object = new Group();

  private readonly rain = new RainParticleSystem();
  private readonly snow = new SnowParticleSystem();
  private readonly dust = new DustParticleSystem();
  private debugInfo: WeatherLayerDebugInfo = {
    activeKind: null,
    systems: [],
    totalParticles: 0,
    drawCalls: 0,
    estimatedFrameMs: 0,
  };

  constructor() {
    this.object.name = "weather-particles";
    this.object.add(this.rain.points);
    this.object.add(this.snow.points);
    this.object.add(this.dust.points);
  }

  update(
    snapshot: RenderSnapshotView,
    input: RendererFrameInput | null,
    season: SeasonIndex,
  ): void {
    const kind = weatherKindForSeason(season);
    const updateInput = {
      width: Math.max(1, snapshot.width),
      height: Math.max(1, snapshot.height),
      tick: snapshot.tick,
      reducedMotion: input?.reducedMotion ?? false,
    };
    this.rain.update(kind === "rain", updateInput);
    this.snow.update(kind === "snow", updateInput);
    this.dust.update(kind === "dust", updateInput);
    const systems = [this.rain.getDebugInfo(), this.snow.getDebugInfo(), this.dust.getDebugInfo()];
    const totalParticles = systems.reduce((sum, info) => sum + info.particleCount, 0);
    const drawCalls = systems.reduce((sum, info) => sum + info.drawCalls, 0);
    this.debugInfo = {
      activeKind: systems.find((info) => info.active)?.kind ?? null,
      systems,
      totalParticles,
      drawCalls,
      estimatedFrameMs: systems.reduce((sum, info) => sum + info.estimatedFrameMs, 0),
    };
  }

  getDebugInfo(): WeatherLayerDebugInfo {
    return {
      activeKind: this.debugInfo.activeKind,
      systems: this.debugInfo.systems.map((system) => ({ ...system })),
      totalParticles: this.debugInfo.totalParticles,
      drawCalls: this.debugInfo.drawCalls,
      estimatedFrameMs: this.debugInfo.estimatedFrameMs,
    };
  }

  dispose(): void {
    this.rain.dispose();
    this.snow.dispose();
    this.dust.dispose();
    this.object.clear();
  }
}

export function weatherKindForSeason(season: SeasonIndex): WeatherKind | null {
  switch (season) {
    case 0:
      return "rain";
    case 2:
      return "dust";
    case 3:
      return "snow";
    case 1:
      return null;
  }
}

export function weatherParticleBudgetProxyMs(): number {
  return (
    estimateWeatherParticleFrameMs(RAIN_PARTICLE_CAP) +
    estimateWeatherParticleFrameMs(SNOW_PARTICLE_CAP) +
    estimateWeatherParticleFrameMs(DUST_PARTICLE_CAP)
  );
}
