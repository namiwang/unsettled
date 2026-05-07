import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { Rng } from "../../engine/rng";
import { TICKS_PER_MONTH } from "../calendar";
import { Home } from "../citizens/components";
import { Identity } from "../citizens/identity";
import type { NotificationCenter } from "../citizens/notifications";
import type { HouseholdRegistry } from "./household";

export const GESTATION_TICKS = 900;
export const POST_BIRTH_SPACING_TICKS = 1800;
export const PREGNANCY_CHECK_TICKS = TICKS_PER_MONTH * 3;

export interface GestationSystemOptions {
  readonly households: HouseholdRegistry;
  readonly notifications: NotificationCenter;
  readonly rng: Rng;
  readonly getTick: () => number;
}

export class GestationSystem extends EntitySystem {
  private readonly households: HouseholdRegistry;
  private readonly notifications: NotificationCenter;
  private readonly rng: Rng;
  private readonly getTick: () => number;

  constructor(options: GestationSystemOptions) {
    super(Matcher.all(Identity, Home));
    this.households = options.households;
    this.notifications = options.notifications;
    this.rng = options.rng;
    this.getTick = options.getTick;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    if (nextTick === 0 || nextTick % PREGNANCY_CHECK_TICKS !== 0) return;

    const byCitizenId = new Map<number, Entity>();
    for (const entity of entities) {
      const identity = entity.getComponent(Identity);
      if (identity) byCitizenId.set(identity.citizenId, entity);
    }

    const pregnancyOwners = [...entities]
      .map((entity) => entity.getComponent(Identity))
      .filter((identity): identity is Identity => identity !== undefined)
      .filter((identity) => isPregnancyOwner(identity, byCitizenId, nextTick))
      .sort((left, right) => left.citizenId - right.citizenId);

    for (const identity of pregnancyOwners) {
      const chance = pregnancyChance(identity, byCitizenId, this.households);
      if (!this.rng.chance(chance)) continue;
      identity.pregnant = true;
      identity.gestationStart = nextTick;
      this.notifications.emit({
        kind: "pregnancy",
        eventKind: "pregnancy",
        severity: "info",
        citizenId: identity.citizenId,
        tick: nextTick,
        message: identity.name + " is expecting",
      });
    }
  }
}

function isPregnancyOwner(
  identity: Identity,
  byCitizenId: ReadonlyMap<number, Entity>,
  tick: number,
): boolean {
  if (identity.lifeStage !== "adult" || identity.partnerId === null) return false;
  if (identity.pregnant || identity.gestationStart !== null) return false;
  if (identity.lastBirth !== null && tick - identity.lastBirth < POST_BIRTH_SPACING_TICKS) return false;
  const partner = byCitizenId.get(identity.partnerId)?.getComponent(Identity);
  if (!partner || partner.lifeStage !== "adult" || partner.partnerId !== identity.citizenId) return false;
  return identity.citizenId < partner.citizenId;
}

function pregnancyChance(
  identity: Identity,
  byCitizenId: ReadonlyMap<number, Entity>,
  households: HouseholdRegistry,
): number {
  const home = byCitizenId.get(identity.citizenId)?.getComponent(Home);
  const household = home?.householdId === null || home?.householdId === undefined ? null : households.get(home.householdId);
  return household && household.happiness < 6 ? 0.1 : 0.25;
}