import { TICKS_PER_MONTH } from "./calendar";
import type { CitizenRenderSnapshot } from "./citizens";
import type { DeathCause } from "./citizens/identity";

export interface PopulationCounts {
  readonly total: number;
  readonly children: number;
  readonly adults: number;
  readonly elders: number;
}

export interface PopulationSample extends PopulationCounts {
  readonly monthIndex: number;
  readonly tick: number;
  readonly births: number;
  readonly deaths: number;
}

export interface PopulationStatsSnapshot {
  readonly samples: readonly PopulationSample[];
  readonly currentMonthBirths: number;
  readonly currentMonthDeaths: number;
  readonly totalBirths: number;
  readonly totalDeaths: number;
  readonly deathsByCause: Readonly<Record<DeathCause, number>>;
  readonly lastSampleMonth: number;
}

const MAX_POPULATION_SAMPLES = 60;

export class PopulationStatsRegistry {
  private readonly samples: PopulationSample[] = [];
  private currentMonthBirths = 0;
  private currentMonthDeaths = 0;
  private totalBirths = 0;
  private totalDeaths = 0;
  private readonly deathsByCause: Record<DeathCause, number> = {
    oldAge: 0,
    cold: 0,
    starvation: 0,
    sickness: 0,
    accident: 0,
  };
  private lastSampleMonth = -1;

  recordBirth(): void {
    this.currentMonthBirths += 1;
    this.totalBirths += 1;
  }

  recordDeath(cause: DeathCause): void {
    this.currentMonthDeaths += 1;
    this.totalDeaths += 1;
    this.deathsByCause[cause] = (this.deathsByCause[cause] ?? 0) + 1;
  }

  sample(tick: number, citizens: readonly CitizenRenderSnapshot[]): void {
    const monthIndex = Math.trunc(Math.max(0, tick) / TICKS_PER_MONTH);
    if (monthIndex === this.lastSampleMonth) return;
    const counts = countPopulation(citizens);
    this.samples.push({
      monthIndex,
      tick,
      births: this.currentMonthBirths,
      deaths: this.currentMonthDeaths,
      ...counts,
    });
    if (this.samples.length > MAX_POPULATION_SAMPLES) this.samples.shift();
    this.currentMonthBirths = 0;
    this.currentMonthDeaths = 0;
    this.lastSampleMonth = monthIndex;
  }

  snapshot(): PopulationStatsSnapshot {
    return {
      samples: this.samples.map((sample) => ({ ...sample })),
      currentMonthBirths: this.currentMonthBirths,
      currentMonthDeaths: this.currentMonthDeaths,
      totalBirths: this.totalBirths,
      totalDeaths: this.totalDeaths,
      deathsByCause: { ...this.deathsByCause },
      lastSampleMonth: this.lastSampleMonth,
    };
  }

  restore(snapshot: PopulationStatsSnapshot | null | undefined): void {
    this.samples.length = 0;
    this.currentMonthBirths = Math.max(0, Math.trunc(snapshot?.currentMonthBirths ?? 0));
    this.currentMonthDeaths = Math.max(0, Math.trunc(snapshot?.currentMonthDeaths ?? 0));
    this.totalBirths = Math.max(0, Math.trunc(snapshot?.totalBirths ?? 0));
    this.totalDeaths = Math.max(0, Math.trunc(snapshot?.totalDeaths ?? 0));
    this.lastSampleMonth = Math.trunc(snapshot?.lastSampleMonth ?? -1);
    this.deathsByCause.oldAge = Math.max(0, Math.trunc(snapshot?.deathsByCause?.oldAge ?? 0));
    this.deathsByCause.cold = Math.max(0, Math.trunc(snapshot?.deathsByCause?.cold ?? 0));
    this.deathsByCause.starvation = Math.max(0, Math.trunc(snapshot?.deathsByCause?.starvation ?? 0));
    this.deathsByCause.sickness = Math.max(0, Math.trunc(snapshot?.deathsByCause?.sickness ?? 0));
    this.deathsByCause.accident = Math.max(0, Math.trunc(snapshot?.deathsByCause?.accident ?? 0));
    for (const sample of (snapshot?.samples ?? []).slice(-MAX_POPULATION_SAMPLES)) {
      this.samples.push(normalizeSample(sample));
    }
  }
}

export function createPopulationStatsRegistry(): PopulationStatsRegistry {
  return new PopulationStatsRegistry();
}

export function countPopulation(citizens: readonly CitizenRenderSnapshot[]): PopulationCounts {
  let children = 0;
  let adults = 0;
  let elders = 0;
  for (const citizen of citizens) {
    if (citizen.lifeStage === "dead") continue;
    if (citizen.lifeStage === "child") children += 1;
    else if (citizen.lifeStage === "elder") elders += 1;
    else adults += 1;
  }
  return { total: children + adults + elders, children, adults, elders };
}

function normalizeSample(sample: PopulationSample): PopulationSample {
  return {
    monthIndex: Math.max(0, Math.trunc(sample.monthIndex)),
    tick: Math.max(0, Math.trunc(sample.tick)),
    births: Math.max(0, Math.trunc(sample.births)),
    deaths: Math.max(0, Math.trunc(sample.deaths)),
    total: Math.max(0, Math.trunc(sample.total)),
    children: Math.max(0, Math.trunc(sample.children)),
    adults: Math.max(0, Math.trunc(sample.adults)),
    elders: Math.max(0, Math.trunc(sample.elders)),
  };
}