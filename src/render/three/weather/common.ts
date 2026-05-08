import { BufferAttribute, BufferGeometry, Points, PointsMaterial } from "three";

export type WeatherKind = "rain" | "snow" | "dust";

export interface WeatherParticleUpdateInput {
  readonly width: number;
  readonly height: number;
  readonly tick: number;
  readonly reducedMotion: boolean;
}

export interface WeatherParticleDebugInfo {
  readonly kind: WeatherKind;
  readonly active: boolean;
  readonly particleCount: number;
  readonly capacity: number;
  readonly skippedReducedMotion: boolean;
  readonly drawCalls: number;
  readonly bufferBytes: number;
  readonly estimatedFrameMs: number;
}

export abstract class WeatherParticleSystem {
  readonly points: Points<BufferGeometry, PointsMaterial>;

  private readonly positions: Float32Array;
  private readonly geometry: BufferGeometry;
  private readonly material: PointsMaterial;
  private debugInfo: WeatherParticleDebugInfo;

  protected constructor(
    private readonly kind: WeatherKind,
    private readonly capacity: number,
    color: string,
    size: number,
    opacity: number,
  ) {
    this.positions = new Float32Array(capacity * 3);
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute("position", new BufferAttribute(this.positions, 3));
    this.material = new PointsMaterial({
      color,
      depthWrite: false,
      opacity,
      size,
      transparent: true,
    });
    this.points = new Points(this.geometry, this.material);
    this.points.name = `${kind}-particles`;
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.debugInfo = this.createDebug(false, 0, false);
  }

  update(active: boolean, input: WeatherParticleUpdateInput): void {
    const disabled = active && input.reducedMotion;
    const count = active && !input.reducedMotion ? this.capacity : 0;
    for (let index = 0; index < count; index += 1) {
      this.writeParticle(index, input, index * 3);
    }
    const attribute = this.geometry.getAttribute("position");
    attribute.needsUpdate = count > 0;
    this.geometry.setDrawRange(0, count);
    if (count > 0) this.geometry.computeBoundingSphere();
    this.points.visible = count > 0;
    this.debugInfo = this.createDebug(active, count, disabled);
  }

  getDebugInfo(): WeatherParticleDebugInfo {
    return { ...this.debugInfo };
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }

  protected abstract writeParticle(
    index: number,
    input: WeatherParticleUpdateInput,
    offset: number,
  ): void;

  protected writePosition(offset: number, x: number, y: number, z: number): void {
    this.positions[offset] = x;
    this.positions[offset + 1] = y;
    this.positions[offset + 2] = z;
  }

  protected unit(index: number, salt: number): number {
    let value = Math.imul(index + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35);
    value ^= value >>> 16;
    value = Math.imul(value, 0x7feb352d);
    value ^= value >>> 15;
    return ((value >>> 0) % 10_000) / 10_000;
  }

  private createDebug(
    active: boolean,
    particleCount: number,
    skippedReducedMotion: boolean,
  ): WeatherParticleDebugInfo {
    return {
      kind: this.kind,
      active: active && particleCount > 0,
      particleCount,
      capacity: this.capacity,
      skippedReducedMotion,
      drawCalls: particleCount > 0 ? 1 : 0,
      bufferBytes: this.positions.byteLength,
      estimatedFrameMs: estimateWeatherParticleFrameMs(particleCount),
    };
  }
}

export function estimateWeatherParticleFrameMs(particleCount: number): number {
  return particleCount > 0 ? 0.18 + particleCount * 0.006 : 0;
}
