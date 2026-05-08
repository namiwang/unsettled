import { Component, ECSComponent } from "@esengine/ecs-framework";

import { MAX_CLOTHING_DURABILITY } from "../happiness";
import { MAX_TOOL_DURABILITY } from "./tools";

export const LIFE_STAGES = ["child", "adult", "elder", "dead"] as const;
export type LifeStage = (typeof LIFE_STAGES)[number];

export const DEATH_CAUSES = ["oldAge", "cold", "starvation", "sickness", "accident"] as const;
export type DeathCause = (typeof DEATH_CAUSES)[number];

@ECSComponent("Identity")
export class Identity extends Component {
  citizenId: number;
  name: string;
  ageYears: number;
  lifeStage: LifeStage;
  professionId: string | null = null;
  partnerId: number | null = null;
  householdId: number | null = null;
  parentIds: [number, number] | null = null;
  bornAt: number | null = null;
  lifespanYears: number | null = null;
  deceasedAt: number | null = null;
  deathCause: DeathCause | null = null;
  corpseUntil: number | null = null;
  pregnant = false;
  gestationStart: number | null = null;
  lastBirth: number | null = null;
  followCitizenId: number | null = null;
  toolDurability = MAX_TOOL_DURABILITY;
  clothingDurability = MAX_CLOTHING_DURABILITY;
  schoolAttendanceDays = 0;
  schoolEligibleDays = 0;
  educated = false;

  constructor(id = 0, name = "Citizen", ageYears = 2, lifeStage: LifeStage = "adult") {
    super();
    this.citizenId = id >>> 0;
    this.name = name;
    this.ageYears = ageYears;
    this.lifeStage = lifeStage;
  }
}
