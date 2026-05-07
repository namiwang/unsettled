import type { Entity, Scene } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { Rng } from "../../engine/rng";
import type { BuildingRegistry } from "../buildings";
import type { HouseholdRegistry } from "../households";
import { GESTATION_TICKS } from "../households";
import type { PopulationStatsRegistry } from "../stats";
import { rollLifespanYears } from "./aging";
import { Home } from "./components";
import { Identity } from "./identity";
import { Movement } from "./movement";
import type { NotificationCenter } from "./notifications";
import { Position } from "./position";
import type { CitizenRegistry } from "./registry";
import { spawnCitizen } from "./spawn";

export interface BirthSystemOptions {
  readonly scene: Scene;
  readonly citizens: CitizenRegistry;
  readonly buildings: BuildingRegistry;
  readonly households: HouseholdRegistry;
  readonly notifications: NotificationCenter;
  readonly populationStats: PopulationStatsRegistry;
  readonly rng: Rng;
  readonly getTick: () => number;
}

export class BirthSystem extends EntitySystem {
  private readonly ecsScene: Scene;
  private readonly citizens: CitizenRegistry;
  private readonly buildings: BuildingRegistry;
  private readonly households: HouseholdRegistry;
  private readonly notifications: NotificationCenter;
  private readonly populationStats: PopulationStatsRegistry;
  private readonly rng: Rng;
  private readonly getTick: () => number;

  constructor(options: BirthSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Home));
    this.ecsScene = options.scene;
    this.citizens = options.citizens;
    this.buildings = options.buildings;
    this.households = options.households;
    this.notifications = options.notifications;
    this.populationStats = options.populationStats;
    this.rng = options.rng;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    const byCitizenId = new Map<number, Entity>();
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      if (identity) byCitizenId.set(identity.citizenId, entity);
    }

    this.syncFollowingChildren(entities, byCitizenId);

    const due = [...entities]
      .map((entity) => ({
        entity,
        identity: entity.getComponent(Identity),
        position: entity.getComponent(Position),
        home: entity.getComponent(Home),
      }))
      .filter((entry): entry is { entity: Entity; identity: Identity; position: Position; home: Home } => {
        if (!entry.identity || !entry.position || !entry.home) return false;
        if (!entry.identity.pregnant || entry.identity.gestationStart === null) return false;
        return nextTick - entry.identity.gestationStart >= GESTATION_TICKS;
      })
      .sort((left, right) => left.identity.citizenId - right.identity.citizenId);

    for (const mother of due) this.birthChild(mother, byCitizenId, nextTick);
  }

  private birthChild(
    mother: { readonly identity: Identity; readonly position: Position; readonly home: Home },
    byCitizenId: ReadonlyMap<number, Entity>,
    tick: number,
  ): void {
    const partnerId = mother.identity.partnerId;
    if (partnerId === null) return;

    const child = spawnCitizen(this.ecsScene, this.citizens, {
      tileX: mother.position.tileX,
      tileY: mother.position.tileY,
      name: "Child " + (this.citizens.ids().length + 1),
      ageYears: 0,
      lifeStage: "child",
      bornAt: tick,
      lifespanYears: rollLifespanYears(this.rng),
    });
    child.identity.parentIds = [mother.identity.citizenId, partnerId];
    child.identity.followCitizenId = mother.identity.citizenId;
    child.needs.hunger = 17;
    child.needs.cold = 0;

    if (mother.home.homeId !== null && mother.home.householdId !== null) {
      child.home.homeId = mother.home.homeId;
      child.home.householdId = mother.home.householdId;
      child.identity.householdId = mother.home.householdId;
      this.households.addMember(mother.home.householdId, child.identity.citizenId);
      this.buildings.assignOccupant(mother.home.homeId, child.identity.citizenId, true);
      this.updateOvercrowding(mother.home.homeId, mother.home.householdId);
    }

    mother.identity.pregnant = false;
    mother.identity.gestationStart = null;
    mother.identity.lastBirth = tick;
    const partner = byCitizenId.get(partnerId)?.getComponent(Identity);
    if (partner) partner.lastBirth = tick;
    this.populationStats.recordBirth();

    this.notifications.emit({
      kind: "birth",
      eventKind: "birth",
      severity: "info",
      citizenId: child.identity.citizenId,
      buildingId: mother.home.homeId,
      tileX: mother.position.tileX,
      tileY: mother.position.tileY,
      tick,
      message: mother.identity.name + " has given birth to " + child.identity.name,
    });
  }

  private updateOvercrowding(buildingId: number, householdId: number): void {
    const building = this.buildings.get(buildingId);
    const household = this.households.get(householdId);
    if (!building || !household) return;
    this.buildings.setOvercrowded(buildingId, household.memberIds.length > building.capacity);
  }

  private syncFollowingChildren(
    entities: readonly Entity[],
    byCitizenId: ReadonlyMap<number, Entity>,
  ): void {
    const children = [...entities]
      .map((entity) => ({
        identity: entity.getComponent(Identity),
        position: entity.getComponent(Position),
        movement: entity.getComponent(Movement),
      }))
      .filter((entry): entry is { identity: Identity; position: Position; movement: Movement } => {
        return Boolean(entry.identity && entry.position && entry.movement && entry.identity.followCitizenId !== null);
      })
      .sort((left, right) => left.identity.citizenId - right.identity.citizenId);

    for (const child of children) {
      const mother = byCitizenId.get(child.identity.followCitizenId ?? 0);
      const motherPosition = mother?.getComponent(Position);
      if (!motherPosition) continue;
      if (child.position.tileX === motherPosition.tileX && child.position.tileY === motherPosition.tileY) continue;
      child.movement.prevTileX = child.position.tileX;
      child.movement.prevTileY = child.position.tileY;
      child.position.tileX = motherPosition.tileX;
      child.position.tileY = motherPosition.tileY;
      child.movement.targetTileX = motherPosition.tileX;
      child.movement.targetTileY = motherPosition.tileY;
      child.movement.clearPath();
      child.movement.state = "idle";
    }
  }
}