import { Component, ECSComponent } from "@esengine/ecs-framework";

@ECSComponent("Home")
export class Home extends Component {
  homeId: number | null = null;
  householdId: number | null = null;
  atHome = false;
  homelessWarningDay = -1;
}
