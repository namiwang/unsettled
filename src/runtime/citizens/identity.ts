import { Component, ECSComponent } from "@esengine/ecs-framework";

export const LIFE_STAGES = ["child", "adult", "elder", "dead"] as const;
export type LifeStage = (typeof LIFE_STAGES)[number];

@ECSComponent("Identity")
export class Identity extends Component {
  citizenId: number;
  name: string;
  ageYears: number;
  lifeStage: LifeStage;

  constructor(id = 0, name = "Citizen", ageYears = 2, lifeStage: LifeStage = "adult") {
    super();
    this.citizenId = id >>> 0;
    this.name = name;
    this.ageYears = ageYears;
    this.lifeStage = lifeStage;
  }
}
