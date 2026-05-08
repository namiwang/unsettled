import type { AudioBus } from "./AudioBus";

export const MUSIC_SEASONS = ["Spring", "Summer", "Autumn", "Winter"] as const;
export type MusicSeason = (typeof MUSIC_SEASONS)[number];

export interface SeasonalMusicBed {
  readonly season: MusicSeason;
  readonly name: string;
  readonly label: string;
}

export const SEASONAL_MUSIC_BEDS: Record<MusicSeason, SeasonalMusicBed> = {
  Spring: { season: "Spring", name: "music.spring", label: "Spring bed" },
  Summer: { season: "Summer", name: "music.summer", label: "Summer bed" },
  Autumn: { season: "Autumn", name: "music.autumn", label: "Autumn bed" },
  Winter: { season: "Winter", name: "music.winter", label: "Winter bed" },
};

export class SeasonalMusicScheduler {
  private currentSeason: MusicSeason | null = null;

  constructor(private readonly fadeMs = 4_000) {}

  updateSeason(season: MusicSeason, bus: AudioBus): void {
    if (season === this.currentSeason) return;
    this.currentSeason = season;
    bus.play(SEASONAL_MUSIC_BEDS[season].name, "music", {
      loop: true,
      crossFade: true,
      fadeMs: this.fadeMs,
    });
  }

  reset(): void {
    this.currentSeason = null;
  }
}

export function musicBedForSeason(season: MusicSeason): SeasonalMusicBed {
  return SEASONAL_MUSIC_BEDS[season];
}

export function normalizeMusicSeason(value: unknown): MusicSeason {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (lower === "spring") return "Spring";
    if (lower === "summer") return "Summer";
    if (lower === "autumn" || lower === "fall") return "Autumn";
    if (lower === "winter") return "Winter";
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    switch (((Math.trunc(value) % 4) + 4) % 4) {
      case 1:
        return "Summer";
      case 2:
        return "Autumn";
      case 3:
        return "Winter";
      default:
        return "Spring";
    }
  }
  return "Spring";
}
