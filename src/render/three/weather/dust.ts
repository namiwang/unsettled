import { WeatherParticleSystem, type WeatherParticleUpdateInput } from "./common";

export const DUST_PARTICLE_CAP = 160;

export class DustParticleSystem extends WeatherParticleSystem {
  constructor() {
    super("dust", DUST_PARTICLE_CAP, "#d0ad70", 0.075, 0.5);
  }

  protected writeParticle(
    index: number,
    input: WeatherParticleUpdateInput,
    offset: number,
  ): void {
    const width = Math.max(1, input.width);
    const height = Math.max(1, input.height);
    const gust = ((input.tick * 0.09 + index * 0.03) % 1) * 1.4;
    this.writePosition(
      offset,
      this.unit(index, 97) * width + gust,
      0.08 + this.unit(index, 131) * 0.6,
      this.unit(index, 151) * height,
    );
  }
}
