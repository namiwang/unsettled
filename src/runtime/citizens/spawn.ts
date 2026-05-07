import type { Entity, Scene } from "@esengine/ecs-framework";

import { TICKS_PER_YEAR } from "../calendar";
import { Work } from "../jobs/work";
import type { World } from "../world";
import { bornAtForAge, rollLifespanYears } from "./aging";
import { Carry, Home } from "./components";
import { Identity, type LifeStage } from "./identity";
import { Movement } from "./movement";
import { Needs } from "./needs";
import { Position } from "./position";
import type { CitizenRegistry } from "./registry";

export interface SpawnCitizenOptions {
  readonly tileX: number;
  readonly tileY: number;
  readonly preferredCitizenId?: number;
  readonly name?: string;
  readonly ageYears?: number;
  readonly lifeStage?: LifeStage;
  readonly bornAt?: number | null;
  readonly lifespanYears?: number | null;
}

export interface SpawnedCitizen {
  readonly entity: Entity;
  readonly identity: Identity;
  readonly position: Position;
  readonly movement: Movement;
  readonly needs: Needs;
  readonly carry: Carry;
  readonly work: Work;
  readonly home: Home;
}

const CITIZEN_NAMES = ["Ada", "Bran", "Cora", "Dain", "Elin", "Fenn", "Gale", "Hale"] as const;

export function spawnCitizen(
  scene: Scene,
  registry: CitizenRegistry,
  options: SpawnCitizenOptions,
): SpawnedCitizen {
  const entity = scene.createEntity("Citizen");
  const citizenId = registry.allocate(entity, options.preferredCitizenId);
  const ageYears = options.ageYears ?? 2;
  const identity = entity.addComponent(
    new Identity(citizenId, options.name ?? "Citizen " + citizenId, ageYears, options.lifeStage ?? "adult"),
  );
  identity.bornAt = options.bornAt ?? bornAtForAge(ageYears, 0);
  identity.lifespanYears = options.lifespanYears ?? null;
  const position = entity.addComponent(new Position(options.tileX, options.tileY));
  const movement = entity.addComponent(new Movement(options.tileX, options.tileY));
  const needs = entity.addComponent(new Needs());
  const carry = entity.addComponent(new Carry());
  const work = entity.addComponent(new Work());
  const home = entity.addComponent(new Home());
  return { entity, identity, position, movement, needs, carry, work, home };
}

export function respawnCitizen(
  scene: Scene,
  registry: CitizenRegistry,
  previousCitizenId: number,
  tileX: number,
  tileY: number,
): SpawnedCitizen {
  return spawnCitizen(scene, registry, {
    tileX,
    tileY,
    preferredCitizenId: previousCitizenId,
    name: "Citizen " + previousCitizenId,
  });
}

export function spawnInitialCitizens(
  scene: Scene,
  registry: CitizenRegistry,
  world: World,
  count = 5,
): SpawnedCitizen[] {
  const spawned: SpawnedCitizen[] = [];
  const centerX = Math.trunc(world.terrain.width / 2);
  const centerY = Math.trunc(world.terrain.height / 2);
  const occupied = new Set<string>();

  for (let citizenIndex = 0; citizenIndex < count; citizenIndex++) {
    const offsetX = world.rng.range(-3, 3);
    const offsetY = world.rng.range(-3, 3);
    const tile = findWalkableSpawnTile(world, centerX + offsetX, centerY + offsetY, occupied);
    occupied.add(tile.x + ":" + tile.y);
    spawned.push(
      spawnCitizen(scene, registry, {
        tileX: tile.x,
        tileY: tile.y,
        name: CITIZEN_NAMES[citizenIndex % CITIZEN_NAMES.length] ?? "Citizen " + (citizenIndex + 1),
        ageYears: 2,
        lifeStage: "adult",
        bornAt: -2 * TICKS_PER_YEAR,
        lifespanYears: rollLifespanYears(world.rng),
      }),
    );
  }

  return spawned;
}

function findWalkableSpawnTile(
  world: World,
  preferredX: number,
  preferredY: number,
  occupied: ReadonlySet<string>,
): { x: number; y: number } {
  const clampedX = clamp(preferredX, 0, world.terrain.width - 1);
  const clampedY = clamp(preferredY, 0, world.terrain.height - 1);
  for (let radius = 0; radius < Math.max(world.terrain.width, world.terrain.height); radius++) {
    for (let offsetY = -radius; offsetY <= radius; offsetY++) {
      for (let offsetX = -radius; offsetX <= radius; offsetX++) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const tileX = clampedX + offsetX;
        const tileY = clampedY + offsetY;
        const key = tileX + ":" + tileY;
        if (occupied.has(key)) continue;
        if (world.costGrid.isWalkable(tileX, tileY)) return { x: tileX, y: tileY };
      }
    }
  }
  return { x: clampedX, y: clampedY };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
