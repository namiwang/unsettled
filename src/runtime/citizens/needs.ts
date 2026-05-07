import type { Entity } from "@esengine/ecs-framework";
import { Component, ECSComponent, EntitySystem, Matcher } from "@esengine/ecs-framework";

import { Identity } from "./identity";
import type { NotificationCenter } from "./notifications";

export const HUNGER_MAX = 25;
export const HUNGRY_THRESHOLD = 18;
export const STARVING_THRESHOLD = 22;
export const HUNGER_DECAY_TICKS = 900;

@ECSComponent("Needs")
export class Needs extends Component {
  hunger: number;

  constructor(hunger = 17) {
    super();
    this.hunger = clampHunger(hunger);
  }

  addHunger(amount: number): void {
    this.hunger = clampHunger(this.hunger + amount);
  }

  eat(amount: number): void {
    this.hunger = clampHunger(this.hunger - amount);
  }
}

export interface NeedsSystemOptions {
  readonly getTick: () => number;
  readonly notifications: NotificationCenter;
}

export class NeedsSystem extends EntitySystem {
  private readonly getTick: () => number;
  private readonly notifications: NotificationCenter;

  constructor(options: NeedsSystemOptions) {
    super(Matcher.all(Identity, Needs));
    this.getTick = options.getTick;
    this.notifications = options.notifications;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    if (nextTick === 0 || nextTick % HUNGER_DECAY_TICKS !== 0) return;

    const sorted = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });

    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      if (!identity || !needs) continue;
      const previous = needs.hunger;
      needs.addHunger(1);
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
}

function clampHunger(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(HUNGER_MAX, Math.max(0, Math.trunc(value)));
}
