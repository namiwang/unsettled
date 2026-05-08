import { TICKS_PER_MONTH } from "./calendar";
import type { CitizenRenderSnapshot } from "./citizens";
import { DEATH_CAUSES, type DeathCause } from "./citizens/identity";
import { NUTRITION_GROUPS, type NutritionGroup } from "./happiness/diet";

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
const MAX_GRAPH_SAMPLES = 60;

export type FoodByCategory = Readonly<Record<NutritionGroup, number>>;
export type DeathsByCause = Readonly<Record<DeathCause, number>>;
export type ResourceAmountMap = Readonly<Record<string, number>>;

export interface GraphStatsSample {
  readonly monthIndex: number;
  readonly tick: number;
  readonly population: number;
  readonly food: number;
  readonly foodByCategory: FoodByCategory;
  readonly fuel: number;
  readonly health: number;
  readonly happiness: number;
  readonly production: number;
  readonly productionByResource: ResourceAmountMap;
  readonly deaths: number;
  readonly deathsByCause: DeathsByCause;
}

export interface GraphStatsSnapshot {
  readonly samples: readonly GraphStatsSample[];
  readonly lastSampleMonth: number;
  readonly lastGoodsByResource: ResourceAmountMap | null;
  readonly lastDeathsByCause: DeathsByCause | null;
}

export interface GraphStatsSampleInput {
  readonly citizens: readonly CitizenRenderSnapshot[];
  readonly foodByCategory: FoodByCategory;
  readonly fuel: number;
  readonly goodsByResource: ResourceAmountMap;
  readonly deathsByCause: DeathsByCause;
}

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

export class GraphStatsRegistry {
  private readonly samples: GraphStatsSample[] = [];
  private lastSampleMonth = -1;
  private lastGoodsByResource: Record<string, number> | null = null;
  private lastDeathsByCause: Record<DeathCause, number> | null = null;

  sample(tick: number, input: GraphStatsSampleInput): void {
    const monthIndex = Math.trunc(Math.max(0, tick) / TICKS_PER_MONTH);
    if (monthIndex === this.lastSampleMonth) return;
    const living = input.citizens.filter((citizen) => citizen.lifeStage !== "dead");
    const foodByCategory = normalizeFoodByCategory(input.foodByCategory);
    const goodsByResource = normalizeResourceAmountMap(input.goodsByResource);
    const deathsTotalByCause = normalizeDeathsByCause(input.deathsByCause);
    const productionByResource =
      this.lastGoodsByResource === null
        ? {}
        : positiveRecordDiff(goodsByResource, this.lastGoodsByResource);
    const deathsByCause = positiveDeathDiff(
      deathsTotalByCause,
      this.lastDeathsByCause ?? zeroDeathsByCause(),
    );
    this.samples.push({
      monthIndex,
      tick,
      population: living.length,
      food: sumRecord(foodByCategory),
      foodByCategory,
      fuel: Math.max(0, Math.trunc(input.fuel)),
      health: average(living.map((citizen) => citizen.health)),
      happiness: average(living.map((citizen) => citizen.happiness)),
      production: sumRecord(productionByResource),
      productionByResource,
      deaths: sumRecord(deathsByCause),
      deathsByCause,
    });
    if (this.samples.length > MAX_GRAPH_SAMPLES) this.samples.shift();
    this.lastGoodsByResource = goodsByResource;
    this.lastDeathsByCause = deathsTotalByCause;
    this.lastSampleMonth = monthIndex;
  }

  snapshot(): GraphStatsSnapshot {
    return {
      samples: this.samples.map((sample) => normalizeGraphSample(sample)),
      lastSampleMonth: this.lastSampleMonth,
      lastGoodsByResource: this.lastGoodsByResource === null ? null : { ...this.lastGoodsByResource },
      lastDeathsByCause: this.lastDeathsByCause === null ? null : { ...this.lastDeathsByCause },
    };
  }

  restore(snapshot: GraphStatsSnapshot | null | undefined): void {
    this.samples.length = 0;
    this.lastSampleMonth = Math.trunc(snapshot?.lastSampleMonth ?? -1);
    this.lastGoodsByResource = normalizeOptionalResourceAmountMap(snapshot?.lastGoodsByResource);
    this.lastDeathsByCause = normalizeOptionalDeathsByCause(snapshot?.lastDeathsByCause);
    for (const sample of (snapshot?.samples ?? []).slice(-MAX_GRAPH_SAMPLES)) {
      this.samples.push(normalizeGraphSample(sample));
    }
  }
}

export function createGraphStatsRegistry(): GraphStatsRegistry {
  return new GraphStatsRegistry();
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

function normalizeGraphSample(sample: GraphStatsSample): GraphStatsSample {
  const foodByCategory = normalizeFoodByCategory(sample.foodByCategory);
  const productionByResource = normalizeResourceAmountMap(sample.productionByResource);
  const deathsByCause = normalizeDeathsByCause(sample.deathsByCause);
  return {
    monthIndex: Math.max(0, Math.trunc(sample.monthIndex)),
    tick: Math.max(0, Math.trunc(sample.tick)),
    population: Math.max(0, Math.trunc(sample.population)),
    food: Math.max(0, Math.trunc(sample.food ?? sumRecord(foodByCategory))),
    foodByCategory,
    fuel: Math.max(0, Math.trunc(sample.fuel)),
    health: Math.max(0, Math.min(10, Math.round(sample.health))),
    happiness: Math.max(0, Math.min(10, Math.round(sample.happiness))),
    production: Math.max(0, Math.trunc(sample.production ?? sumRecord(productionByResource))),
    productionByResource,
    deaths: Math.max(0, Math.trunc(sample.deaths ?? sumRecord(deathsByCause))),
    deathsByCause,
  };
}

function normalizeFoodByCategory(value: FoodByCategory | null | undefined): Record<NutritionGroup, number> {
  const input = value as Partial<Record<NutritionGroup, number>> | null | undefined;
  const output = {} as Record<NutritionGroup, number>;
  for (const group of NUTRITION_GROUPS) output[group] = clampCount(input?.[group] ?? 0);
  return output;
}

function zeroDeathsByCause(): Record<DeathCause, number> {
  const output = {} as Record<DeathCause, number>;
  for (const cause of DEATH_CAUSES) output[cause] = 0;
  return output;
}

function normalizeDeathsByCause(value: DeathsByCause | null | undefined): Record<DeathCause, number> {
  const input = value as Partial<Record<DeathCause, number>> | null | undefined;
  const output = {} as Record<DeathCause, number>;
  for (const cause of DEATH_CAUSES) output[cause] = clampCount(input?.[cause] ?? 0);
  return output;
}

function normalizeOptionalDeathsByCause(
  value: DeathsByCause | null | undefined,
): Record<DeathCause, number> | null {
  return value === null || value === undefined ? null : normalizeDeathsByCause(value);
}

function normalizeResourceAmountMap(value: ResourceAmountMap | null | undefined): Record<string, number> {
  const input = value as Partial<Record<string, number>> | null | undefined;
  const output: Record<string, number> = {};
  for (const key of Object.keys(input ?? {}).sort()) {
    const count = clampCount(input?.[key] ?? 0);
    if (count > 0) output[key] = count;
  }
  return output;
}

function normalizeOptionalResourceAmountMap(
  value: ResourceAmountMap | null | undefined,
): Record<string, number> | null {
  return value === null || value === undefined ? null : normalizeResourceAmountMap(value);
}

function positiveRecordDiff(
  current: Readonly<Record<string, number>>,
  previous: Readonly<Record<string, number>>,
): Record<string, number> {
  const output: Record<string, number> = {};
  const keys = Array.from(new Set([...Object.keys(current), ...Object.keys(previous)])).sort();
  for (const key of keys) {
    const diff = clampCount((current[key] ?? 0) - (previous[key] ?? 0));
    if (diff > 0) output[key] = diff;
  }
  return output;
}

function positiveDeathDiff(
  current: Readonly<Record<DeathCause, number>>,
  previous: Readonly<Record<DeathCause, number>>,
): Record<DeathCause, number> {
  const output = {} as Record<DeathCause, number>;
  for (const cause of DEATH_CAUSES) output[cause] = clampCount(current[cause] - previous[cause]);
  return output;
}

function sumRecord(record: Readonly<Record<string, number>>): number {
  return Object.values(record).reduce((sum, value) => sum + clampCount(value), 0);
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}