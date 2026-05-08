import type { AudioBus } from "./AudioBus";

export const AMBIENT_BIOMES = ["grass", "forest", "water", "snow", "settlement"] as const;
export type AmbientBiome = (typeof AMBIENT_BIOMES)[number];

export interface AmbientLoop {
  readonly biome: AmbientBiome;
  readonly name: string;
  readonly label: string;
}

export const AMBIENT_LOOPS: Record<AmbientBiome, AmbientLoop> = {
  grass: { biome: "grass", name: "ambient.meadow", label: "Meadow air" },
  forest: { biome: "forest", name: "ambient.forest", label: "Forest canopy" },
  water: { biome: "water", name: "ambient.water", label: "Shore water" },
  snow: { biome: "snow", name: "ambient.snow", label: "Winter hush" },
  settlement: { biome: "settlement", name: "ambient.settlement", label: "Settlement murmur" },
};

export class AmbientMixer {
  private currentBiome: AmbientBiome | null = null;

  constructor(private readonly fadeMs = 1_600) {}

  updateBiome(biome: AmbientBiome, bus: AudioBus): void {
    if (biome === this.currentBiome) return;
    this.currentBiome = biome;
    bus.play(AMBIENT_LOOPS[biome].name, "ambient", {
      loop: true,
      crossFade: true,
      fadeMs: this.fadeMs,
    });
  }

  reset(): void {
    this.currentBiome = null;
  }
}

export function ambientLoopForBiome(biome: AmbientBiome): AmbientLoop {
  return AMBIENT_LOOPS[biome];
}
