import { describe, expect, it } from "vitest";

import { AudioBus } from "../../../src/audio/AudioBus";
import { sfxNameForEvent } from "../../../src/audio/sfx";
import type { RenderSnapshotView } from "../../../src/render/snapshot-decoder";
import {
  audioEventsFromDelta,
  ThreeAudioEventMapper,
} from "../../../src/render/three/audio-events";
import type { RendererFrameInput } from "../../../src/render/types";
import type { CitizenNotification } from "../../../src/runtime/citizens";
import type { BuildingSnapshot } from "../../../src/runtime/sim";
import { TILE_FOREST, TILE_GRASS } from "../../../src/runtime/world";

describe("three audio event mapper", () => {
  it("maps snapshot deltas to all major SFX without mutating sim state", () => {
    const previous = {
      resources: new Map([[1, { id: 1, kind: "tree", hits: 6 }]]),
      buildings: new Map([[2, { id: 2, state: "blueprint", progress: 0 }]]),
      citizens: new Map([[3, { id: 3, hunger: 14 }]]),
      season: "Spring" as const,
      latestNotificationId: 4,
    };
    const next = {
      resources: new Map([[1, { id: 1, kind: "tree", hits: 5 }]]),
      buildings: new Map([[2, { id: 2, state: "under-construction-25", progress: 25 }]]),
      citizens: new Map([[3, { id: 3, hunger: 6 }]]),
      season: "Summer" as const,
      latestNotificationId: 5,
    };
    const events = audioEventsFromDelta(previous, next, [notification(5, "low-food", "red")]);

    expect(events.sort()).toEqual(["alert", "build", "chop", "eat", "season-change"]);
  });

  it("primes loops on first frame, then plays SFX from renderer-side deltas", () => {
    const bus = new AudioBus({ enableWebAudio: false });
    const mapper = new ThreeAudioEventMapper();
    const first = snapshot({
      terrain: new Uint8Array([TILE_FOREST, TILE_FOREST, TILE_GRASS, TILE_GRASS]),
      resources: [{ id: 1, kind: "tree", hits: 6 }],
      buildings: [building({ progress: 0, state: "blueprint" })],
      citizens: [{ id: 3, hunger: 14 }],
    });
    mapper.update(first, frameInput(bus, "Spring", []));
    bus.clearDebugEvents();

    const second = snapshot({
      terrain: first.terrain ?? new Uint8Array([TILE_GRASS, TILE_GRASS, TILE_GRASS, TILE_GRASS]),
      resources: [{ id: 1, kind: "tree", hits: 4 }],
      buildings: [building({ progress: 30, state: "under-construction-25" })],
      citizens: [{ id: 3, hunger: 8 }],
    });
    mapper.update(second, frameInput(bus, "Autumn", [notification(1, "low-food", "red")]));

    const played = bus
      .getDebugState()
      .events.filter((event) => event.type === "play")
      .map((event) => event.name);
    expect(played).toEqual(
      expect.arrayContaining([
        sfxNameForEvent("chop"),
        sfxNameForEvent("build"),
        sfxNameForEvent("eat"),
        sfxNameForEvent("season-change"),
        sfxNameForEvent("alert"),
      ]),
    );
  });
});

function frameInput(
  bus: AudioBus,
  season: string,
  notifications: readonly CitizenNotification[],
): RendererFrameInput {
  return {
    runtime: {
      sim: {
        getCalendar: () => ({ season }),
        getNotifications: () => notifications,
      },
      getTick: () => 0,
      paused: () => false,
    } as never,
    camera: { x: 0, y: 0, zoom: 1 },
    surface: { width: 320, height: 240, dpr: 1, bufferWidth: 320, bufferHeight: 240 },
    overlays: 0,
    hover: null,
    picked: null,
    selectedCitizenIds: [],
    selectedBuildingId: null,
    tickAlpha: 1,
    pathOverlayHeld: false,
    placementGhost: null,
    audioBus: bus,
  };
}

function snapshot(input: {
  readonly terrain?: Uint8Array;
  readonly resources: readonly Partial<RenderSnapshotView["resourceNodes"][number]>[];
  readonly buildings: readonly BuildingSnapshot[];
  readonly citizens: readonly Partial<RenderSnapshotView["citizens"][number]>[];
}): RenderSnapshotView {
  return {
    tick: 1,
    width: 2,
    height: 2,
    terrain: input.terrain ?? new Uint8Array([TILE_GRASS, TILE_GRASS, TILE_GRASS, TILE_GRASS]),
    citizens: input.citizens,
    resourceNodes: input.resources,
    looseItems: [],
    stockpiles: [],
    buildings: input.buildings,
    selectedCitizenIds: [],
    selectedBuildingId: null,
  };
}

function notification(
  id: number,
  kind: CitizenNotification["kind"],
  severity: CitizenNotification["severity"],
): CitizenNotification {
  return {
    id,
    kind,
    eventKind: "warning",
    warningKind: "low-food",
    severity,
    citizenId: null,
    buildingId: null,
    tileX: null,
    tileY: null,
    tick: 1,
    message: kind,
  };
}

function building(overrides: Partial<BuildingSnapshot>): BuildingSnapshot {
  return {
    id: 2,
    defId: "building.timber_cottage",
    name: "Timber Cottage",
    x: 0,
    y: 0,
    rotation: 0,
    w: 2,
    h: 2,
    state: "blueprint",
    progress: 0,
    laborDone: 0,
    laborRequired: 10,
    capacity: 0,
    occupants: 0,
    occupantIds: [],
    householdId: null,
    overcrowded: false,
    workerCapacity: 0,
    assignedWorkers: 0,
    internalInventory: [],
    internalCapacity: 0,
    recipe: null,
    stockBreakdown: [],
    fuelOnHand: 0,
    fuelCapacity: 0,
    productionProgress: 0,
    cropPhase: null,
    radius: 0,
    cutWithinRadius: false,
    status: null,
    deliveryTileX: 0,
    deliveryTileY: 0,
    footprintTiles: [],
    buildCost: [],
    reservations: [],
    ...overrides,
  };
}
