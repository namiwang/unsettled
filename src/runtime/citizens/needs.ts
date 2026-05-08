import type { Entity } from "@esengine/ecs-framework";
import { Component, ECSComponent, EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { BuildingRegistry } from "../buildings";
import type { HappinessDriverSnapshot } from "../happiness";
import { clampSpiritualSatisfaction, winterClothingColdPenalty } from "../happiness";
import type { HealthDriverSnapshot } from "../health/health";
import { temperatureAtTick } from "../world";
import { Home } from "./components";
import { Identity } from "./identity";
import type { NotificationCenter } from "./notifications";
import { Position } from "./position";

export const HUNGER_MAX = 25;
export const HUNGRY_THRESHOLD = 18;
export const STARVING_THRESHOLD = 22;
export const HUNGER_DECAY_TICKS = 900;
export const COLD_MAX = 20;
export const COLD_SHIVER_THRESHOLD = 12;
export const FREEZING_THRESHOLD = 18;
export const COLD_UPDATE_TICKS = 30;

@ECSComponent("Needs")
export class Needs extends Component {
  hunger: number;
  cold: number;
  hungerAccumulator: number;
  starvationQuarters: number;
  coldQuarters: number;
  health: number;
  healthDrivers: HealthDriverSnapshot[];
  sick: boolean;
  sickStart: number | null;
  sickDurationTicks: number;
  treatedAt: number | null;
  treatmentsReceived: number;
  happiness: number;
  happinessDrivers: HappinessDriverSnapshot[];
  spiritualSatisfaction: number;

  constructor(
    hunger = 17,
    cold = 0,
    hungerAccumulator = 0,
    starvationQuarters = 0,
    coldQuarters = 0,
    health = 8,
    healthDrivers: readonly HealthDriverSnapshot[] = [],
    sick = false,
    sickStart: number | null = null,
    sickDurationTicks = 0,
    treatedAt: number | null = null,
    treatmentsReceived = 0,
    happiness = 7,
    happinessDrivers: readonly HappinessDriverSnapshot[] = [],
    spiritualSatisfaction = 0,
  ) {
    super();
    this.hunger = clampHunger(hunger);
    this.cold = clampCold(cold);
    this.hungerAccumulator = Math.max(0, Math.trunc(hungerAccumulator));
    this.starvationQuarters = Math.max(0, Math.trunc(starvationQuarters));
    this.coldQuarters = Math.max(0, Math.trunc(coldQuarters));
    this.health = clampNeed(health, 10);
    this.healthDrivers = healthDrivers.map((driver) => ({ ...driver }));
    this.sick = sick;
    this.sickStart = sickStart === null ? null : Math.max(0, Math.trunc(sickStart));
    this.sickDurationTicks = Math.max(0, Math.trunc(sickDurationTicks));
    this.treatedAt = treatedAt === null ? null : Math.max(0, Math.trunc(treatedAt));
    this.treatmentsReceived = clampNeed(treatmentsReceived, 0xff);
    this.happiness = clampNeed(happiness, 10);
    this.happinessDrivers = happinessDrivers.map((driver) => ({ ...driver }));
    this.spiritualSatisfaction = clampSpiritualSatisfaction(spiritualSatisfaction);
  }

  addHunger(amount: number): void {
    this.hunger = clampHunger(this.hunger + amount);
  }

  eat(amount: number): void {
    this.hunger = clampHunger(this.hunger - amount);
  }

  addCold(amount: number): void {
    this.cold = clampCold(this.cold + amount);
  }

  recoverCold(amount: number): void {
    this.cold = clampCold(this.cold - amount);
  }
}

export interface NeedsSystemOptions {
  readonly getTick: () => number;
  readonly notifications: NotificationCenter;
  readonly buildings: BuildingRegistry;
  readonly getTemperatureC?: (tick: number) => number;
}

export class NeedsSystem extends EntitySystem {
  private readonly getTick: () => number;
  private readonly notifications: NotificationCenter;
  private readonly buildings: BuildingRegistry;
  private readonly getTemperatureC: (tick: number) => number;

  constructor(options: NeedsSystemOptions) {
    super(Matcher.all(Identity, Needs, Position, Home));
    this.getTick = options.getTick;
    this.notifications = options.notifications;
    this.buildings = options.buildings;
    this.getTemperatureC = options.getTemperatureC ?? temperatureAtTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    const shouldUpdateHunger = nextTick !== 0 && nextTick % HUNGER_DECAY_TICKS === 0;
    const shouldUpdateCold = nextTick !== 0 && nextTick % COLD_UPDATE_TICKS === 0;
    if (!shouldUpdateHunger && !shouldUpdateCold) return;

    const sorted = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });

    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      if (!identity || !needs || identity.lifeStage === "dead") continue;
      if (shouldUpdateCold) this.updateCold(entity, needs, nextTick);
      if (!shouldUpdateHunger) continue;
      const previous = needs.hunger;
      addHungerForLifeStage(identity, needs);
      if (previous < HUNGRY_THRESHOLD && needs.hunger >= HUNGRY_THRESHOLD) {
        this.notifications.emit({
          kind: "hungry",
          citizenId: identity.citizenId,
          tick: nextTick,
          message: "citizen #" + identity.citizenId + " is hungry",
        });
      }
      if (previous < STARVING_THRESHOLD && needs.hunger >= STARVING_THRESHOLD) {
        this.notifications.emit({
          kind: "starving",
          citizenId: identity.citizenId,
          tick: nextTick,
          message: "citizen #" + identity.citizenId + " is starving",
        });
      }
    }
  }

  private updateCold(entity: Entity, needs: Needs, tick: number): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const home = entity.getComponent(Home);
    if (!identity || !position || !home) return;
    const temperatureC = this.getTemperatureC(tick);
    const season = temperatureC < 0 ? "Winter" : "Mild";
    const clothingPenalty = winterClothingColdPenalty(identity, season);
    const hasHeatedHome = home.homeId !== null && this.buildings.homeHasHeat(home.homeId);
    if (temperatureC < 0 && hasHeatedHome) {
      needs.recoverCold(2);
      return;
    }
    if (this.isIndoors(position, home)) {
      if (temperatureC >= 0 || home.homeId === null || this.buildings.homeHasHeat(home.homeId)) {
        needs.recoverCold(2);
      } else {
        needs.addCold(2 + clothingPenalty);
      }
      return;
    }
    if (temperatureC < 0) needs.addCold(1 + clothingPenalty);
  }
  private isIndoors(position: Position, home: Home): boolean {
    if (home.atHome) return true;
    const building = this.buildings.getAtTile(position.tileX, position.tileY);
    return building?.state === "built";
  }
}

function clampHunger(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(HUNGER_MAX, Math.max(0, Math.trunc(value)));
}

function clampCold(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(COLD_MAX, Math.max(0, Math.trunc(value)));
}

function clampNeed(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(value)));
}

function addHungerForLifeStage(identity: Identity, needs: Needs): void {
  if (identity.lifeStage === "child") {
    needs.hungerAccumulator += 1;
    if (needs.hungerAccumulator < 2) return;
    needs.hungerAccumulator -= 2;
  }
  needs.addHunger(1);
}
