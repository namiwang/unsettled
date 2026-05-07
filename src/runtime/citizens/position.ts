import { Component, ECSComponent } from "@esengine/ecs-framework";

@ECSComponent("Position")
export class Position extends Component {
  tileX: number;
  tileY: number;

  constructor(tileX = 0, tileY = 0) {
    super();
    this.tileX = tileX;
    this.tileY = tileY;
  }
}
