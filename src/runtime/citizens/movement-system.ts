import type { Entity } from "@esengine/ecs-framework";
import { EntitySystem, Matcher } from "@esengine/ecs-framework";

import type { PathfindingService } from "../pathfinding";
import { applyDirection, type DirectionCode } from "../pathfinding";
import { Identity } from "./identity";
import { Movement } from "./movement";
import type { NotificationCenter } from "./notifications";
import { Position } from "./position";
import { DEFAULT_STUCK_CONFIG, type StuckConfig } from "./stuck";

export interface MovementSystemOptions {
  readonly pathfinding: PathfindingService;
  readonly notifications: NotificationCenter;
  readonly getTick: () => number;
  readonly stuckConfig?: StuckConfig;
}

export class MovementSystem extends EntitySystem {
  private readonly pathfinding: PathfindingService;
  private readonly notifications: NotificationCenter;
  private readonly getTick: () => number;
  private readonly stuckConfig: StuckConfig;

  constructor(options: MovementSystemOptions) {
    super(Matcher.all(Identity, Position, Movement));
    this.pathfinding = options.pathfinding;
    this.notifications = options.notifications;
    this.getTick = options.getTick;
    this.stuckConfig = options.stuckConfig ?? DEFAULT_STUCK_CONFIG;
  }

  protected override process(entities: readonly Entity[]): void {
    const sorted = [...entities].sort((leftEntity, rightEntity) => {
      const leftIdentity = leftEntity.getComponent(Identity);
      const rightIdentity = rightEntity.getComponent(Identity);
      return (leftIdentity?.citizenId ?? 0) - (rightIdentity?.citizenId ?? 0);
    });

    for (const entity of sorted) {
      this.attachCompletedPath(entity);
      this.advanceCitizen(entity);
    }
  }

  private attachCompletedPath(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    const movement = entity.getComponent(Movement);
    if (!identity || !movement || identity.lifeStage === "dead") return;

    const completed = this.pathfinding.takeCompleted(identity.citizenId);
    if (!completed) return;

    movement.targetTileX = completed.target.x;
    movement.targetTileY = completed.target.y;

    if (completed.result.found) {
      movement.path = completed.result.path;
      movement.step = 0;
      movement.state = movement.path.length > 0 ? "moving" : "idle";
      if (completed.reason === "command") movement.stuckCount = 0;
      return;
    }

    movement.clearPath();
    if (completed.reason === "stuck-repath") {
      movement.stuckCount += 1;
      if (movement.stuckCount < this.stuckConfig.maxRepaths) {
        this.requestRepath(entity, movement);
        return;
      }
      movement.state = "idle";
      this.emitWarning(identity.citizenId, movement, "agent-stuck");
      return;
    }

    movement.state = "idle";
    this.emitWarning(identity.citizenId, movement, "path-failed");
  }

  private advanceCitizen(entity: Entity): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    const movement = entity.getComponent(Movement);
    if (!identity || !position || !movement || identity.lifeStage === "dead") return;
    if (movement.state !== "moving") return;

    movement.prevTileX = position.tileX;
    movement.prevTileY = position.tileY;

    if (movement.step >= movement.path.length) {
      movement.state = "idle";
      movement.clearPath();
      this.resetStuck(position, movement);
      return;
    }

    const directionCode = movement.path[movement.step];
    if (directionCode === undefined) return;
    const next = applyDirection(
      { x: position.tileX, y: position.tileY },
      directionCode as DirectionCode,
    );
    if (!this.pathfinding.costGrid.isWalkable(next.x, next.y)) {
      this.noteNoProgress(entity, position, movement);
      return;
    }

    position.tileX = next.x;
    position.tileY = next.y;
    movement.facing = directionCode as DirectionCode;
    movement.step += 1;
    this.resetStuck(position, movement);

    if (movement.step >= movement.path.length) {
      movement.state = "idle";
      movement.clearPath();
    }
  }

  private noteNoProgress(entity: Entity, position: Position, movement: Movement): void {
    const identity = entity.getComponent(Identity);
    if (!identity) return;

    if (position.tileX === movement.lastTileX && position.tileY === movement.lastTileY) {
      movement.ticksAtLastTile += 1;
    } else {
      movement.lastTileX = position.tileX;
      movement.lastTileY = position.tileY;
      movement.ticksAtLastTile = 0;
    }

    if (movement.ticksAtLastTile < this.stuckConfig.thresholdTicks) return;
    movement.stuckCount += 1;
    movement.ticksAtLastTile = 0;
    movement.clearPath();

    if (movement.stuckCount >= this.stuckConfig.maxRepaths) {
      movement.state = "idle";
      this.emitWarning(identity.citizenId, movement, "agent-stuck");
      return;
    }

    movement.state = "stuck";
    this.requestRepath(entity, movement);
  }

  private requestRepath(entity: Entity, movement: Movement): void {
    const identity = entity.getComponent(Identity);
    const position = entity.getComponent(Position);
    if (!identity || !position) return;
    this.pathfinding.requestPath(
      identity.citizenId,
      { x: position.tileX, y: position.tileY },
      { x: movement.targetTileX, y: movement.targetTileY },
      "stuck-repath",
    );
  }

  private resetStuck(position: Position, movement: Movement): void {
    movement.lastTileX = position.tileX;
    movement.lastTileY = position.tileY;
    movement.ticksAtLastTile = 0;
  }

  private emitWarning(
    citizenId: number,
    movement: Movement,
    kind: "agent-stuck" | "path-failed",
  ): void {
    const tick = this.getTick();
    if (
      movement.warningTick !== 0 &&
      tick - movement.warningTick < this.stuckConfig.notificationDebounceTicks
    )
      return;
    movement.warningTick = tick;
    this.notifications.emit({
      kind,
      citizenId,
      tick,
      message:
        kind === "agent-stuck"
          ? "citizen #" + citizenId + " cannot reach target"
          : "citizen #" + citizenId + " has no path",
    });
  }
}
