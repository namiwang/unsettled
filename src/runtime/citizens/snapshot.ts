import type { Entity } from "@esengine/ecs-framework";

import type { SnapshotCitizen } from "../../engine/snapshot";
import { Identity } from "./identity";
import { Movement } from "./movement";
import { Position } from "./position";

export interface CitizenRenderSnapshot extends SnapshotCitizen {
  readonly name: string;
  readonly ageYears: number;
}

export function citizenSnapshotFromEntity(entity: Entity): CitizenRenderSnapshot | null {
  const identity = entity.getComponent(Identity);
  const position = entity.getComponent(Position);
  const movement = entity.getComponent(Movement);
  if (!identity || !position || !movement) return null;
  return {
    id: identity.citizenId,
    name: identity.name,
    ageYears: identity.ageYears,
    tileX: position.tileX,
    tileY: position.tileY,
    prevTileX: movement.prevTileX,
    prevTileY: movement.prevTileY,
    state: movementStateToByte(movement.state),
    facing: movement.facing,
    pathStep: movement.step,
    targetTileX: movement.targetTileX,
    targetTileY: movement.targetTileY,
    stuckCount: movement.stuckCount,
    ticksAtLastTile: movement.ticksAtLastTile,
    path: movement.path,
  };
}

export function movementStateToByte(state: Movement["state"]): number {
  switch (state) {
    case "idle":
      return 0;
    case "moving":
      return 1;
    case "stuck":
      return 2;
    default:
      return 0;
  }
}

export function movementStateFromByte(state: number): Movement["state"] {
  switch (state) {
    case 1:
      return "moving";
    case 2:
      return "stuck";
    default:
      return "idle";
  }
}
