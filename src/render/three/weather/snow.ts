import { WeatherParticleSystem, type WeatherParticleUpdateInput } from "./common";

export const SNOW_PARTICLE_CAP = 220;

export class SnowParticleSystem extends WeatherParticleSystem {
  constructor() {
    super("snow", SNOW_PARTICLE_CAP, "#eef5ff", 0.085, 0.86);
  }

  protected writeParticle(
    index: number,
    input: WeatherParticleUpdateInput,
    offset: number,
  ): void {
    const width = Math.max(1, input.width);
    const height = Math.max(1, input.height);
    const drift = Math.sin((input.tick + index * 13) * 0.04) * 0.35;
    const fall = ((input.tick * 0.05 + index * 0.11) % 1) * 3.2;
    this.writePosition(
      offset,
      this.unit(index, 43) * width + drift,
      0.35 + fall,
      this.unit(index, 71) * height,
    );
  }
}
