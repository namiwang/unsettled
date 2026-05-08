import { type AmbientBiome, AmbientMixer } from "../../audio/ambient";
import { type MusicSeason, normalizeMusicSeason, SeasonalMusicScheduler } from "../../audio/music";
import { type SfxEventKind, sfxNameForEvent } from "../../audio/sfx";
import type { CitizenNotification } from "../../runtime/citizens";
import type { BuildingSnapshot } from "../../runtime/sim";
import type { ResourceNodeSnapshot } from "../../runtime/world";
import { TILE_FOREST, TILE_SNOW, TILE_WATER } from "../../runtime/world";
import type { RenderSnapshotView } from "../snapshot-decoder";
import type { RendererFrameInput } from "../types";

interface CitizenAudioSnapshot {
  readonly id: number;
  readonly hunger: number;
}

interface BuildingAudioSnapshot {
  readonly id: number;
  readonly state: string;
  readonly progress: number;
}

interface ResourceAudioSnapshot {
  readonly id: number;
  readonly kind: string;
  readonly hits: number;
}

export interface AudioDeltaState {
  readonly resources: ReadonlyMap<number, ResourceAudioSnapshot>;
  readonly buildings: ReadonlyMap<number, BuildingAudioSnapshot>;
  readonly citizens: ReadonlyMap<number, CitizenAudioSnapshot>;
  readonly season: MusicSeason;
  readonly latestNotificationId: number;
}

const SFX_FRAME_CAP = 5;

export class ThreeAudioEventMapper {
  private readonly ambient = new AmbientMixer();
  private readonly music = new SeasonalMusicScheduler();
  private previous: AudioDeltaState | null = null;

  update(snapshot: RenderSnapshotView, input: RendererFrameInput): void {
    const bus = input.audioBus;
    if (!bus) {
      this.previous = captureState(snapshot, input);
      return;
    }

    const biome = dominantBiome(snapshot);
    this.ambient.updateBiome(biome, bus);
    const season = seasonFromInput(input);
    this.music.updateSeason(season, bus);

    const next = captureState(snapshot, input, season);
    const previous = this.previous;
    this.previous = next;
    if (!previous) return;

    const events = audioEventsFromDelta(previous, next, notificationsFromInput(input));
    let played = 0;
    for (const event of events) {
      if (played >= SFX_FRAME_CAP) break;
      bus.play(sfxNameForEvent(event), "sfx", { durationMs: event === "alert" ? 320 : 180 });
      played += 1;
    }
  }

  reset(): void {
    this.previous = null;
    this.ambient.reset();
    this.music.reset();
  }
}

export function audioEventsFromDelta(
  previous: AudioDeltaState,
  next: AudioDeltaState,
  notifications: readonly CitizenNotification[],
): SfxEventKind[] {
  const events = new Set<SfxEventKind>();

  for (const [id, resource] of next.resources) {
    const before = previous.resources.get(id);
    if (!before) continue;
    if (resource.hits < before.hits && (resource.kind === "tree" || before.kind === "tree")) {
      events.add("chop");
    }
  }
  for (const [id, before] of previous.resources) {
    if (next.resources.has(id)) continue;
    if (before.kind === "tree") events.add("chop");
  }

  for (const [id, building] of next.buildings) {
    const before = previous.buildings.get(id);
    if (!before) continue;
    if (building.progress > before.progress || (before.state !== "built" && building.state === "built")) {
      events.add("build");
    }
  }

  for (const [id, citizen] of next.citizens) {
    const before = previous.citizens.get(id);
    if (!before) continue;
    if (citizen.hunger < before.hunger) events.add("eat");
  }

  if (next.season !== previous.season) events.add("season-change");

  for (const notification of notifications) {
    if (notification.id <= previous.latestNotificationId) continue;
    if (notification.severity !== "info" || notification.warningKind !== null) events.add("alert");
    if (notification.kind === "building-complete") events.add("build");
    if (notification.kind === "season-change") events.add("season-change");
  }

  return [...events];
}

function captureState(
  snapshot: RenderSnapshotView,
  input: RendererFrameInput,
  season: MusicSeason = seasonFromInput(input),
): AudioDeltaState {
  const notifications = notificationsFromInput(input);
  return {
    resources: new Map(
      (snapshot.resourceNodes as readonly ResourceNodeSnapshot[]).map((node) => [
        node.id,
        { id: node.id, kind: node.kind, hits: node.hits },
      ]),
    ),
    buildings: new Map(
      (snapshot.buildings as readonly BuildingSnapshot[]).map((building) => [
        building.id,
        { id: building.id, state: building.state, progress: building.progress },
      ]),
    ),
    citizens: new Map(
      (snapshot.citizens as readonly Partial<CitizenAudioSnapshot>[]).flatMap((citizen) =>
        typeof citizen.id === "number" && typeof citizen.hunger === "number"
          ? [[citizen.id, { id: citizen.id, hunger: citizen.hunger }] as const]
          : [],
      ),
    ),
    season,
    latestNotificationId: notifications.reduce(
      (maxId, notification) => Math.max(maxId, notification.id),
      0,
    ),
  };
}

function notificationsFromInput(input: RendererFrameInput): readonly CitizenNotification[] {
  const sim = input.runtime?.sim as unknown as {
    getNotifications?: () => readonly CitizenNotification[];
  };
  return sim?.getNotifications?.() ?? [];
}

function seasonFromInput(input: RendererFrameInput): MusicSeason {
  const sim = input.runtime?.sim as unknown as {
    getCalendar?: () => { readonly season?: unknown; readonly seasonIndex?: unknown };
    readonly season?: unknown;
  };
  const calendar = sim?.getCalendar?.();
  return normalizeMusicSeason(calendar?.season ?? calendar?.seasonIndex ?? sim?.season);
}

function dominantBiome(snapshot: RenderSnapshotView): AmbientBiome {
  if ((snapshot.buildings as readonly unknown[]).length > 0) return "settlement";
  const terrain = snapshot.terrain;
  if (!terrain || terrain.length === 0) return "grass";
  let forest = 0;
  let water = 0;
  let snow = 0;
  const step = Math.max(1, Math.floor(terrain.length / 512));
  for (let index = 0; index < terrain.length; index += step) {
    const tile = terrain[index];
    if (tile === TILE_FOREST) forest += 1;
    else if (tile === TILE_WATER) water += 1;
    else if (tile === TILE_SNOW) snow += 1;
  }
  if (snow > forest && snow > water) return "snow";
  if (water > forest) return "water";
  if (forest > 0) return "forest";
  return "grass";
}
