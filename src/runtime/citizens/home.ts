import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry } from "../buildings";
import type { HouseholdRegistry } from "../households";
import { Work } from "../jobs/work";
import type { PathfindingService } from "../pathfinding";
import { Home } from "./components";
import { Identity } from "./identity";
import { Movement } from "./movement";
import type { NotificationCenter } from "./notifications";
import { Position } from "./position";

export const NIGHT_CYCLE_TICKS = 1000;
export const NIGHT_TICKS = 200;

export interface HomeSystemOptions {
  readonly buildings: BuildingRegistry;
  readonly households: HouseholdRegistry;
  readonly pathfinding: PathfindingService;
  readonly notifications: NotificationCenter;
  readonly getTick: () => number;
}

export class HomeSystem extends EntitySystem {
  private readonly buildings: BuildingRegistry;
  private readonly households: HouseholdRegistry;
  private readonly pathfinding: PathfindingService;
  private readonly notifications: NotificationCenter;
  private readonly getTick: () => number;

  constructor(options: HomeSystemOptions) {
    super(Matcher.all(Identity, Position, Movement, Work, Home));
    this.buildings = options.buildings;
    this.households = options.households;
    this.pathfinding = options.pathfinding;
    this.notifications = options.notifications;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const sorted = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });
    for (const entity of sorted) this.processCitizen(entity);
  }

  private processCitizen(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const movement = entity.getComponent(Movement);
    const work = entity.getComponent(Work);
    const home = entity.getComponent(Home);
    if (!identity || !position || !movement || !work || !home || identity.lifeStage === "dead") return;

    if (home.homeId !== null && !this.buildings.get(home.homeId)) {
      this.clearHome(identity, home);
    }
    if (home.homeId === null) {
      const available = this.buildings.firstAvailableHome();
      if (available && this.buildings.assignOccupant(available.id, identity.citizenId)) {
        home.homeId = available.id;
        const household = this.households.ensureForBuilding(available.id, available.householdId);
        if (available.householdId !== household.id) this.buildings.setHouseholdId(available.id, household.id);
        this.households.addMember(household.id, identity.citizenId);
        home.householdId = household.id;
        identity.householdId = household.id;
      }
    }

    if (home.homeId === null) {
      home.atHome = false;
      this.emitHomelessWarning(identity, home);
      return;
    }

    const homeTile = this.buildings.homeTile(home.homeId);
    if (!homeTile) {
      this.clearHome(identity, home);
      home.atHome = false;
      return;
    }

    if (!isNightTick(this.getTick())) {
      home.atHome = false;
      return;
    }

    if (work.currentJobId !== null) return;
    if (position.tileX === homeTile.x && position.tileY === homeTile.y) {
      home.atHome = true;
      return;
    }
    home.atHome = false;
    if (movement.state === "moving") return;
    this.pathfinding.clearCitizen(identity.citizenId);
    movement.clearPath();
    movement.state = "idle";
    movement.targetTileX = homeTile.x;
    movement.targetTileY = homeTile.y;
    this.pathfinding.requestPath(
      identity.citizenId,
      { x: position.tileX, y: position.tileY },
      homeTile,
      "command",
    );
  }

  private emitHomelessWarning(identity: Identity, home: Home): void {
    const tick = this.getTick();
    const day = Math.trunc(tick / NIGHT_CYCLE_TICKS);
    if (home.homelessWarningDay === day) return;
    home.homelessWarningDay = day;
    this.notifications.emit({
      kind: "homeless",
      citizenId: identity.citizenId,
      tick,
      message: "citizen #" + identity.citizenId + " has no home",
    });
  }

  private clearHome(identity: Identity, home: Home): void {
    if (home.homeId !== null) this.buildings.unassignOccupant(home.homeId, identity.citizenId);
    if (home.householdId !== null) this.households.removeMember(home.householdId, identity.citizenId);
    home.homeId = null;
    home.householdId = null;
    identity.householdId = null;
  }
}

export function isNightTick(tick: number): boolean {
  return tick % NIGHT_CYCLE_TICKS < NIGHT_TICKS;
}
