import { Component, ECSComponent } from "@esengine/ecs-framework";

import { DIRECTION_N, type DirectionCode, EMPTY_PATH } from "../pathfinding/output";

export const MOVEMENT_STATES = ["idle", "moving", "stuck"] as const;
export type MovementState = (typeof MOVEMENT_STATES)[number];

@ECSComponent("Movement")
export class Movement extends Component {
  state: MovementState = "idle";
  path: Uint8Array = EMPTY_PATH;
  step = 0;
  prevTileX = 0;
  prevTileY = 0;
  targetTileX = 0;
  targetTileY = 0;
  facing: DirectionCode = DIRECTION_N;
  ticksAtLastTile = 0;
  lastTileX = 0;
  lastTileY = 0;
  stuckCount = 0;
  warningTick = 0;

  constructor(tileX = 0, tileY = 0) {
    super();
    this.prevTileX = tileX;
    this.prevTileY = tileY;
    this.targetTileX = tileX;
    this.targetTileY = tileY;
    this.lastTileX = tileX;
    this.lastTileY = tileY;
  }

  clearPath(): void {
    this.path = EMPTY_PATH;
    this.step = 0;
  }
}
