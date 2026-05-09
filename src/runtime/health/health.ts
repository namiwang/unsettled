import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { Rng } from "../../engine/rng";
import { TICKS_PER_MONTH } from "../calendar";
import { Identity, type LifeStage } from "../citizens/identity";
import {
  COLD_SHIVER_THRESHOLD,
  FREEZING_THRESHOLD,
  HUNGER_MAX,
  HUNGRY_THRESHOLD,
  Needs,
  STARVING_THRESHOLD,
} from "../citizens/needs";
import type { NotificationCenter } from "../citizens/notifications";
import { Position } from "../citizens/position";
import {
  CONTAGION_PROBABILITY,
  CONTAGION_RADIUS_TILES,
  recoverExpiredSickness,
  shouldBecomeSick,
  startSickness,
} from "./sickness";

export const HEALTH_MAX = 10;
export const HEALTH_BASELINE = 8;
export const HEALTH_UPDATE_TICKS = TICKS_PER_MONTH * 3;

export const HEALTH_DRIVER_KINDS = [
  "food",
  "warmth",
  "age",
  "sickness",
  "treatment",
  "clamp",
] as const;
export type HealthDriverKind = (typeof HEALTH_DRIVER_KINDS)[number];

export interface HealthDriverSnapshot {
  readonly kind: HealthDriverKind;
  readonly label: string;
  readonly value: number;
}

export interface HealthInputs {
  readonly hunger: number;
  readonly cold: number;
  readonly lifeStage: LifeStage;
  readonly sick: boolean;
  readonly treated: boolean;
}

export interface HealthBreakdown {
  readonly health: number;
  readonly unclamped: number;
  readonly drivers: readonly HealthDriverSnapshot[];
}

export interface HealthSystemOptions {
  readonly rng: Rng;
  readonly getTick: () => number;
  readonly notifications?: NotificationCenter;
  readonly getContagionRadiusTiles?: () => number;
  readonly getContagionProbability?: () => number;
  readonly shouldRunContagionPulse?: (tick: number) => boolean;
  readonly onNewSickness?: (event: SicknessStartedEvent) => void;
}

export interface SicknessStartedEvent {
  readonly citizenId: number;
  readonly tick: number;
  readonly tileX: number;
  readonly tileY: number;
}

export class HealthSystem extends EntitySystem {
  private readonly rng: Rng;
  private readonly getTick: () => number;
  private readonly notifications: NotificationCenter | null;
  private readonly getContagionRadiusTiles: () => number;
  private readonly getContagionProbability: () => number;
  private readonly shouldRunContagionPulse: (tick: number) => boolean;
  private readonly onNewSickness: ((event: SicknessStartedEvent) => void) | null;

  constructor(options: HealthSystemOptions) {
    super(Matcher.all(Identity, Needs, Position));
    this.rng = options.rng;
    this.getTick = options.getTick;
    this.notifications = options.notifications ?? null;
    this.getContagionRadiusTiles = options.getContagionRadiusTiles ?? (() => CONTAGION_RADIUS_TILES);
    this.getContagionProbability = options.getContagionProbability ?? (() => CONTAGION_PROBABILITY);
    this.shouldRunContagionPulse = options.shouldRunContagionPulse ?? (() => false);
    this.onNewSickness = options.onNewSickness ?? null;
  }

  protected override process(entities: readonly Entity[]): void {
    const nextTick = (this.getTick() + 1) >>> 0;
    const sorted = sortHealthEntities(entities);

    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      if (!identity || !needs || identity.lifeStage === "dead") continue;
      if (recoverExpiredSickness(needs, nextTick)) {
        recomputeHealthForCitizen(identity, needs);
      }
    }

    const shouldRunQuarterlyHealth = shouldUpdateHealth(nextTick);
    const shouldRunContagionPulse = this.shouldRunContagionPulse(nextTick);
    if (!shouldRunQuarterlyHealth && !shouldRunContagionPulse) return;

    const sickPositions = sickCitizenPositions(sorted);
    const contagionRadiusTiles = this.getContagionRadiusTiles();
    const contagionProbability = this.getContagionProbability();
    const newlySick: { readonly identity: Identity; readonly needs: Needs }[] = [];
    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      const position = entity.getComponent(Position);
      if (!identity || !needs || !position || identity.lifeStage === "dead" || needs.sick) continue;
      const nearSick = hasSickNeighbor(
        position,
        sickPositions,
        identity.citizenId,
        contagionRadiusTiles,
      );
      if (!shouldRunQuarterlyHealth && !nearSick) continue;
      if (
        !shouldBecomeSick(
          {
            hunger: shouldRunQuarterlyHealth ? needs.hunger : 0,
            cold: shouldRunQuarterlyHealth ? needs.cold : 0,
            nearSick,
            contagionProbability,
          },
          this.rng,
        )
      )
        continue;
      startSickness(needs, nextTick);
      newlySick.push({ identity, needs });
      this.notifications?.emit({
        kind: "sick",
        eventKind: "system",
        severity: "orange",
        citizenId: identity.citizenId,
        tileX: position.tileX,
        tileY: position.tileY,
        tick: nextTick,
        message: identity.name + " is sick",
      });
      this.onNewSickness?.({
        citizenId: identity.citizenId,
        tick: nextTick,
        tileX: position.tileX,
        tileY: position.tileY,
      });
    }

    if (!shouldRunQuarterlyHealth) {
      for (const sick of newlySick) recomputeHealthForCitizen(sick.identity, sick.needs);
      return;
    }

    for (const entity of sorted) {
      const identity = entity.getComponent(Identity);
      const needs = entity.getComponent(Needs);
      if (!identity || !needs || identity.lifeStage === "dead") continue;
      recomputeHealthForCitizen(identity, needs);
    }
  }
}

export function shouldUpdateHealth(tick: number): boolean {
  return tick !== 0 && tick % HEALTH_UPDATE_TICKS === 0;
}

export function recomputeHealthForCitizen(identity: Identity, needs: Needs): HealthBreakdown {
  const breakdown = computeHealthBreakdown({
    hunger: needs.hunger,
    cold: needs.cold,
    lifeStage: identity.lifeStage,
    sick: needs.sick,
    treated: needs.treatedAt !== null,
  });
  needs.health = breakdown.health;
  needs.healthDrivers = [...breakdown.drivers];
  return breakdown;
}

export function computeHealthBreakdown(input: HealthInputs): HealthBreakdown {
  const drivers: HealthDriverSnapshot[] = [];
  addDriver(drivers, foodDriver(input.hunger));
  addDriver(drivers, warmthDriver(input.cold));
  if (input.lifeStage === "elder") {
    drivers.push({ kind: "age", label: "elder", value: -1 });
  }
  if (input.sick) {
    drivers.push({ kind: "sickness", label: "sick", value: -3 });
    if (input.treated) drivers.push({ kind: "treatment", label: "treated", value: 1 });
  }

  const unclamped = drivers.reduce((sum, driver) => sum + driver.value, HEALTH_BASELINE);
  const health = clampHealth(unclamped);
  if (health !== unclamped) {
    drivers.push({ kind: "clamp", label: "clamped", value: health - unclamped });
  }
  return { health, unclamped, drivers };
}

export function clampHealth(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(HEALTH_MAX, Math.max(0, Math.trunc(value)));
}

export function normalizeHealthDrivers(
  drivers: readonly HealthDriverSnapshot[] | null | undefined,
): readonly HealthDriverSnapshot[] {
  return (drivers ?? [])
    .filter((driver) => HEALTH_DRIVER_KINDS.includes(driver.kind))
    .map((driver) => ({
      kind: driver.kind,
      label: driver.label,
      value: Math.max(-HEALTH_MAX, Math.min(HEALTH_MAX, Math.trunc(driver.value))),
    }));
}

function foodDriver(hunger: number): HealthDriverSnapshot {
  const normalized = Math.min(HUNGER_MAX, Math.max(0, Math.trunc(hunger)));
  if (normalized >= STARVING_THRESHOLD) return { kind: "food", label: "starving", value: -2 };
  if (normalized >= HUNGRY_THRESHOLD) return { kind: "food", label: "hungry", value: -1 };
  if (normalized <= 5) return { kind: "food", label: "well-fed", value: 2 };
  return { kind: "food", label: "fed", value: 1 };
}

function warmthDriver(cold: number): HealthDriverSnapshot {
  const normalized = Math.max(0, Math.trunc(cold));
  if (normalized >= FREEZING_THRESHOLD) return { kind: "warmth", label: "freezing", value: -2 };
  if (normalized >= COLD_SHIVER_THRESHOLD) return { kind: "warmth", label: "cold", value: -1 };
  if (normalized === 0) return { kind: "warmth", label: "warm", value: 2 };
  return { kind: "warmth", label: "comfortable", value: 1 };
}

function addDriver(drivers: HealthDriverSnapshot[], driver: HealthDriverSnapshot): void {
  if (driver.value !== 0) drivers.push(driver);
}

function sortHealthEntities(entities: readonly Entity[]): Entity[] {
  return [...entities].sort((leftEntity, rightEntity) => {
    const leftIdentity = leftEntity.getComponent(Identity);
    const rightIdentity = rightEntity.getComponent(Identity);
    return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
  });
}

function sickCitizenPositions(
  entities: readonly Entity[],
): readonly { readonly citizenId: number; readonly tileX: number; readonly tileY: number }[] {
  const positions: { citizenId: number; tileX: number; tileY: number }[] = [];
  for (const entity of entities) {
    const identity = entity.getComponent(Identity);
    const needs = entity.getComponent(Needs);
    const position = entity.getComponent(Position);
    if (!identity || !needs?.sick || !position || identity.lifeStage === "dead") continue;
    positions.push({ citizenId: identity.citizenId, tileX: position.tileX, tileY: position.tileY });
  }
  return positions;
}

function hasSickNeighbor(
  position: Position,
  sickPositions: readonly { readonly citizenId: number; readonly tileX: number; readonly tileY: number }[],
  citizenId: number,
  radiusTiles = CONTAGION_RADIUS_TILES,
): boolean {
  const radius = Math.max(0, Math.trunc(radiusTiles));
  for (const sickPosition of sickPositions) {
    if (sickPosition.citizenId === citizenId) continue;
    const distance =
      Math.abs(sickPosition.tileX - position.tileX) + Math.abs(sickPosition.tileY - position.tileY);
    if (distance <= radius) return true;
  }
  return false;
}
