import { WeatherParticleSystem, type WeatherParticleUpdateInput } from "./common";

export const RAIN_PARTICLE_CAP = 320;

export class RainParticleSystem extends WeatherParticleSystem {
  constructor() {
    super("rain", RAIN_PARTICLE_CAP, "#8db6d8", 0.055, 0.72);
  }

  protected writeParticle(
    index: number,
    input: WeatherParticleUpdateInput,
    offset: number,
  ): void {
    const width = Math.max(1, input.width);
    const height = Math.max(1, input.height);
    const fall = ((input.tick * 0.17 + index * 0.07) % 1) * 4;
    this.writePosition(
      offset,
      this.unit(index, 11) * width,
      0.45 + fall,
      this.unit(index, 29) * height,
    );
  }
}
