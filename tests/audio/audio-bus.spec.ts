import { describe, expect, it } from "vitest";

import { ambientLoopForBiome, AmbientMixer } from "../../src/audio/ambient";
import { AudioBus } from "../../src/audio/AudioBus";
import { musicBedForSeason, SeasonalMusicScheduler } from "../../src/audio/music";
import { SFX_BANK, sfxNameForEvent } from "../../src/audio/sfx";

describe("AudioBus", () => {
  it("tracks channel volume, global mute, and stopped state without Web Audio", () => {
    const bus = new AudioBus({ enableWebAudio: false });

    bus.setVolume("sfx", 0.25);
    bus.play(sfxNameForEvent("chop"), "sfx");
    expect(bus.getDebugState().settings.volumes.sfx).toBe(0.25);
    expect(bus.getDebugState().active).toHaveLength(1);

    bus.setMuted(true);
    expect(bus.getDebugState().effectiveVolumes.sfx).toBe(0);
    bus.stop();
    expect(bus.getDebugState().active).toHaveLength(0);
  });

  it("cross-fades ambient loops on biome changes", () => {
    const bus = new AudioBus({ enableWebAudio: false });
    const ambient = new AmbientMixer(500);

    ambient.updateBiome("forest", bus);
    ambient.updateBiome("water", bus);

    const active = bus.getDebugState().active;
    expect(active).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: ambientLoopForBiome("forest").name, state: "fading-out" }),
        expect.objectContaining({ name: ambientLoopForBiome("water").name, channel: "ambient" }),
      ]),
    );
  });

  it("cross-fades four seasonal music beds and keeps mute global", () => {
    const bus = new AudioBus({ enableWebAudio: false });
    const music = new SeasonalMusicScheduler(1_000);

    music.updateSeason("Spring", bus);
    music.updateSeason("Winter", bus);
    bus.setMuted(true);

    expect(Object.keys(SFX_BANK).sort()).toEqual([
      "alert",
      "build",
      "chop",
      "eat",
      "season-change",
    ]);
    expect(bus.getDebugState().active).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: musicBedForSeason("Spring").name, state: "fading-out" }),
        expect.objectContaining({ name: musicBedForSeason("Winter").name, channel: "music" }),
      ]),
    );
    expect(bus.getDebugState().effectiveVolumes.music).toBe(0);
    expect(bus.getDebugState().effectiveVolumes.sfx).toBe(0);
  });
});
