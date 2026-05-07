import { Component, ECSComponent } from "@esengine/ecs-framework";

export const WORK_STAGES = [
  "idle",
  "toNode",
  "working",
  "toSource",
  "toDest",
  "toFood",
] as const;

export type WorkStage = (typeof WORK_STAGES)[number];

@ECSComponent("Work")
export class Work extends Component {
  currentJobId: number | null = null;
  stage: WorkStage = "idle";
  workTicksRemaining = 0;
  pathTargetX = -1;
  pathTargetY = -1;
  pathRequestedTick = 0;

  assign(jobId: number, stage: WorkStage): void {
    this.currentJobId = jobId;
    this.stage = stage;
    this.workTicksRemaining = 0;
    this.clearPathRequest();
  }

  clear(): void {
    this.currentJobId = null;
    this.stage = "idle";
    this.workTicksRemaining = 0;
    this.clearPathRequest();
  }

  rememberPathRequest(tileX: number, tileY: number, tick: number): void {
    this.pathTargetX = tileX;
    this.pathTargetY = tileY;
    this.pathRequestedTick = tick;
  }

  clearPathRequest(): void {
    this.pathTargetX = -1;
    this.pathTargetY = -1;
    this.pathRequestedTick = 0;
  }
}
