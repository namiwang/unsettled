import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { fileURLToPath, URL } from "node:url";

import { bootContent } from "../src/engine/content/loader";
import type { ContentBundle } from "../src/engine/content/schema";
import { createSim, type Sim } from "../src/engine/ecs";

interface BenchScenario {
  readonly id: string;
  readonly label: string;
  readonly seed: string;
  readonly width: number;
  readonly height: number;
  readonly agents: number;
  readonly ticks: number;
  readonly runs: number;
  readonly enabled?: boolean;
  readonly skipReason?: string;
  readonly scaleTarget?: BenchMetricSet;
  readonly pathing?: {
    readonly everyTicks: number;
    readonly agents?: number;
    readonly target: "opposite-corner" | "center";
  };
}

export interface BenchMetricSet {
  readonly tickAvgMs: number;
  readonly tickP95Ms: number;
  readonly renderAvgMs: number;
  readonly renderP95Ms: number;
  readonly memoryPeakMb: number;
  readonly pathfindingShare: number;
}

export interface BenchBaseline {
  readonly version: string;
  readonly tolerance: number;
  readonly scenarios: Record<string, BenchMetricSet>;
}

export interface BenchScenarioResult extends BenchMetricSet {
  readonly id: string;
  readonly label: string;
  readonly agents: number;
  readonly ticks: number;
  readonly runs: number;
  readonly servicedPaths: number;
  readonly nodesSearchedAvg: number;
  readonly cacheHitRate: number;
}

export interface BenchResultFile {
  readonly version: string;
  readonly baselineVersion: string;
  readonly generatedAt: string;
  readonly results: readonly BenchScenarioResult[];
  readonly failures: readonly string[];
}

interface RunSample {
  readonly tickDurations: readonly number[];
  readonly memoryPeakMb: number;
  readonly servicedPaths: number;
  readonly nodesSearchedAvg: number;
  readonly cacheHitRate: number;
  readonly renderMs: number;
  readonly pathfindingShare: number;
}

const DEFAULT_SCENARIO_FILES = [
  new URL("./scenarios/200-agents.json", import.meta.url),
  new URL("./scenarios/500-agents.json", import.meta.url),
  new URL("./scenarios/1000-agents.json", import.meta.url),
] as const;
const SCALE_SCENARIO_FILES = [
  new URL("./scenarios/large-384.json", import.meta.url),
  new URL("./scenarios/large-512.json", import.meta.url),
] as const;
const BASELINE_FILE = new URL("./baselines/v0.23.0.json", import.meta.url);

async function main(): Promise<void> {
  const scaleMode = process.argv.includes("--scale");
  const [baseline, scenarios, contentBundle] = await Promise.all([
    readBaseline(),
    readScenarios(scaleMode),
    loadContentBundle(),
  ]);
  const results: BenchScenarioResult[] = [];
  const failures: string[] = [];

  for (const scenario of scenarios) {
    if (scenario.enabled === false) {
      console.info(`skipping ${scenario.id}: ${scenario.skipReason ?? "disabled"}`);
      continue;
    }
    const result = runScenario(scenario, contentBundle);
    results.push(result);
    failures.push(
      ...(scaleMode ? compareScaleScenario(result, scenario) : compareScenario(result, baseline)),
    );
    console.info(formatConsoleLine(result));
  }

  const resultFile: BenchResultFile = {
    version: "v0.26.6",
    baselineVersion: baseline.version,
    generatedAt: new Date().toISOString(),
    results,
    failures,
  };
  console.info(renderReport(resultFile, baseline));

  if (failures.length > 0) {
    for (const failure of failures) console.error(failure);
    process.exitCode = 1;
    return;
  }
  console.info(`${scaleMode ? "scale " : ""}bench gate passed (${results.length} scenarios)`);
}

async function readBaseline(): Promise<BenchBaseline> {
  return JSON.parse(await readFile(BASELINE_FILE, "utf8")) as BenchBaseline;
}

async function readScenarios(scaleMode: boolean): Promise<BenchScenario[]> {
  const files = scaleMode ? SCALE_SCENARIO_FILES : DEFAULT_SCENARIO_FILES;
  return Promise.all(
    files.map(async (file) => JSON.parse(await readFile(file, "utf8")) as BenchScenario),
  );
}

async function loadContentBundle(): Promise<ContentBundle> {
  const boot = await bootContent();
  if (!boot.ok) {
    throw new Error(
      "content boot failed: " +
        boot.errors.map((error) => error.path + ": " + error.message).join("; "),
    );
  }
  return boot.bundle;
}

function runScenario(scenario: BenchScenario, contentBundle: ContentBundle): BenchScenarioResult {
  const samples: RunSample[] = [];
  for (let run = 0; run < scenario.runs; run += 1) {
    samples.push(runScenarioOnce(scenario, contentBundle, run));
  }
  const tickAverages = samples.map((sample) => average(sample.tickDurations));
  const tickP95s = samples.map((sample) => percentile(sample.tickDurations, 95));
  return {
    id: scenario.id,
    label: scenario.label,
    agents: scenario.agents,
    ticks: scenario.ticks,
    runs: scenario.runs,
    tickAvgMs: average(tickAverages),
    tickP95Ms: median(tickP95s),
    renderAvgMs: average(samples.map((sample) => sample.renderMs)),
    renderP95Ms: percentile(
      samples.map((sample) => sample.renderMs),
      95,
    ),
    memoryPeakMb: Math.max(...samples.map((sample) => sample.memoryPeakMb)),
    pathfindingShare: average(samples.map((sample) => sample.pathfindingShare)),
    servicedPaths: Math.round(average(samples.map((sample) => sample.servicedPaths))),
    nodesSearchedAvg: average(samples.map((sample) => sample.nodesSearchedAvg)),
    cacheHitRate: average(samples.map((sample) => sample.cacheHitRate)),
  };
}

function runScenarioOnce(
  scenario: BenchScenario,
  contentBundle: ContentBundle,
  runIndex: number,
): RunSample {
  const sim = createSim({
    seed: BigInt(scenario.seed) + BigInt(runIndex),
    contentVersion: `base@${contentBundle.contentVersion}`,
    contentBundle,
    width: scenario.width,
    height: scenario.height,
    citizenCount: scenario.agents,
    autonomousJobs: false,
    defaultStockpile: false,
  });
  try {
    const tickDurations: number[] = [];
    const nodeSamples: number[] = [];
    const cacheHitSamples: number[] = [];
    let memoryPeakMb = readHeapMb();
    let servicedPaths = 0;

    for (let tick = 0; tick < scenario.ticks; tick += 1) {
      maybeIssuePathingWorkload(sim, scenario, tick);
      const started = performance.now();
      sim.tickOnce();
      tickDurations.push(performance.now() - started);
      memoryPeakMb = Math.max(memoryPeakMb, readHeapMb());
      const diagnostics = sim.getPathfindingDiagnostics();
      servicedPaths += diagnostics.servicedThisTick;
      nodeSamples.push(diagnostics.nodesSearchedLastTick);
      cacheHitSamples.push(diagnostics.cacheHitRate);
    }

    const nodesSearchedAvg = average(nodeSamples);
    return {
      tickDurations,
      memoryPeakMb,
      servicedPaths,
      nodesSearchedAvg,
      cacheHitRate: average(cacheHitSamples),
      renderMs: estimateRenderFrameMs(sim),
      pathfindingShare: estimatePathfindingShare(nodesSearchedAvg, scenario.agents),
    };
  } finally {
    sim.dispose();
  }
}

function maybeIssuePathingWorkload(sim: Sim, scenario: BenchScenario, tick: number): void {
  const pathing = scenario.pathing;
  if (!pathing || pathing.everyTicks <= 0 || tick % pathing.everyTicks !== 0) return;
  const citizens = sim.getCitizens();
  if (citizens.length === 0) return;
  const target = resolvePathingTarget(sim, scenario, pathing.target);
  const selectedCitizens = citizens.slice(0, pathing.agents ?? citizens.length);
  sim.commandGotoMany(
    selectedCitizens.map((citizen) => citizen.id),
    target,
  );
}

function resolvePathingTarget(
  sim: Sim,
  scenario: BenchScenario,
  target: NonNullable<BenchScenario["pathing"]>["target"],
): { readonly x: number; readonly y: number } {
  const base =
    target === "center"
      ? { x: Math.trunc(scenario.width / 2), y: Math.trunc(scenario.height / 2) }
      : { x: scenario.width - 4, y: scenario.height - 4 };
  const grid = sim.getWorld().costGrid;
  for (let radius = 0; radius < Math.max(scenario.width, scenario.height); radius += 1) {
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) continue;
        const x = base.x + offsetX;
        const y = base.y + offsetY;
        if (grid.isWalkable(x, y)) return { x, y };
      }
    }
  }
  return { x: 0, y: 0 };
}

function estimateRenderFrameMs(sim: Sim): number {
  const citizens = Math.min(220, sim.getCitizens().filter((citizen) => !citizen.atHome).length);
  const buildings = Math.min(120, sim.getBuildings().length);
  const resources = Math.min(360, sim.getResourceNodes().length + sim.getLooseItems().length);
  const stockpileBoxes = sim
    .getStockpiles()
    .reduce((total, stockpile) => total + stockpile.slots.filter((slot) => slot?.count).length, 0);
  const visibleStockpileBoxes = Math.min(120, stockpileBoxes);
  const drawCalls =
    1 +
    (citizens > 0 ? 1 : 0) +
    Math.min(18, buildings) +
    Math.min(8, resources > 0 || stockpileBoxes > 0 ? 8 : 0) +
    (citizens + buildings > 0 ? 2 : 0);
  return (
    1.5 +
    citizens * 0.004 +
    buildings * 0.012 +
    resources * 0.004 +
    visibleStockpileBoxes * 0.002 +
    drawCalls * 0.05
  );
}

function estimatePathfindingShare(nodesSearchedAvg: number, agents: number): number {
  const nonPathWork = Math.max(1, agents * 18);
  return nodesSearchedAvg / (nodesSearchedAvg + nonPathWork);
}

export function compareScenario(result: BenchScenarioResult, baseline: BenchBaseline): string[] {
  const measured = baseline.scenarios[result.id];
  if (!measured) return [`${result.id}: no measured baseline found`];
  const tolerance = baseline.tolerance;
  const failures: string[] = [];

  const sustainedChecks = [
    { p95Key: "tickP95Ms", avgKey: "tickAvgMs" },
    { p95Key: "renderP95Ms", avgKey: "renderAvgMs" },
  ] as const;
  const directChecks: readonly (keyof BenchMetricSet)[] = [
    "tickAvgMs",
    "renderAvgMs",
    "memoryPeakMb",
    "pathfindingShare",
  ];

  for (const key of directChecks) {
    if (exceedsTolerance(result, measured, key, tolerance)) {
      failures.push(formatMetricFailure(result, measured, key, tolerance));
    }
  }

  for (const check of sustainedChecks) {
    if (
      exceedsTolerance(result, measured, check.p95Key, tolerance) &&
      exceedsTolerance(result, measured, check.avgKey, tolerance)
    ) {
      failures.push(formatSustainedP95Failure(result, measured, check, tolerance));
    }
  }
  return failures;
}

export function compareScaleScenario(
  result: BenchScenarioResult,
  scenario: BenchScenario,
): string[] {
  const target = scenario.scaleTarget;
  if (!target) return [];
  const failures: string[] = [];
  const checks: readonly (keyof BenchMetricSet)[] = [
    "tickAvgMs",
    "tickP95Ms",
    "renderAvgMs",
    "renderP95Ms",
    "memoryPeakMb",
    "pathfindingShare",
  ];
  for (const key of checks) {
    if (result[key] > target[key]) {
      failures.push(
        `${result.id}: ${key} ${result[key].toFixed(2)} exceeded scale target ${target[key]}`,
      );
    }
  }
  return failures;
}

function exceedsTolerance(
  result: BenchMetricSet,
  measured: BenchMetricSet,
  key: keyof BenchMetricSet,
  tolerance: number,
): boolean {
  return result[key] > measured[key] * (1 + tolerance);
}

function formatMetricFailure(
  result: BenchScenarioResult,
  measured: BenchMetricSet,
  key: keyof BenchMetricSet,
  tolerance: number,
): string {
  const limit = measured[key] * (1 + tolerance);
  return `${result.id}: ${key} ${result[key].toFixed(2)} exceeded ${limit.toFixed(2)} (${Math.round(
    tolerance * 100,
  )}% tolerance over measured baseline ${measured[key]})`;
}

function formatSustainedP95Failure(
  result: BenchScenarioResult,
  measured: BenchMetricSet,
  check: { readonly p95Key: keyof BenchMetricSet; readonly avgKey: keyof BenchMetricSet },
  tolerance: number,
): string {
  const p95Limit = measured[check.p95Key] * (1 + tolerance);
  const avgLimit = measured[check.avgKey] * (1 + tolerance);
  return `${result.id}: ${check.p95Key} ${result[check.p95Key].toFixed(
    2,
  )} exceeded ${p95Limit.toFixed(2)} with sustained ${check.avgKey} regression (${result[
    check.avgKey
  ].toFixed(2)} > ${avgLimit.toFixed(2)})`;
}

export function renderReport(resultFile: BenchResultFile, baseline: BenchBaseline): string {
  const rows = resultFile.results.map((result) => {
    const measured = baseline.scenarios[result.id];
    const tickAvgDelta = measured ? percentDelta(result.tickAvgMs, measured.tickAvgMs) : "n/a";
    const tickP95Delta = measured ? percentDelta(result.tickP95Ms, measured.tickP95Ms) : "n/a";
    const renderAvgDelta = measured
      ? percentDelta(result.renderAvgMs, measured.renderAvgMs)
      : "n/a";
    const renderP95Delta = measured
      ? percentDelta(result.renderP95Ms, measured.renderP95Ms)
      : "n/a";
    return `| ${result.id} | ${result.agents} | ${result.tickAvgMs.toFixed(2)} | ${result.tickP95Ms.toFixed(
      2,
    )} | ${result.renderAvgMs.toFixed(2)} | ${result.renderP95Ms.toFixed(
      2,
    )} | ${result.memoryPeakMb.toFixed(1)} | ${(result.pathfindingShare * 100).toFixed(
      1,
    )}% | ${tickAvgDelta} | ${tickP95Delta} | ${renderAvgDelta} | ${renderP95Delta} |`;
  });
  return [
    "# Bench report",
    "",
    `Generated: ${resultFile.generatedAt}`,
    `Baseline: ${baseline.version}`,
    "",
    "| Scenario | Agents | Tick avg ms | Tick p95 ms | Render avg ms | Render p95 ms | Peak MB | Path share | Tick avg delta | Tick p95 delta | Render avg delta | Render p95 delta |",
    "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...rows,
    "",
    resultFile.failures.length > 0
      ? ["## Failures", "", ...resultFile.failures.map((failure) => `- ${failure}`)].join("\n")
      : "No gate failures.",
    "",
  ].join("\n");
}

function formatConsoleLine(result: BenchScenarioResult): string {
  return `${result.agents} agents: tick avg ${result.tickAvgMs.toFixed(2)}ms, p95 ${result.tickP95Ms.toFixed(
    2,
  )}ms, render proxy avg ${result.renderAvgMs.toFixed(2)}ms, p95 ${result.renderP95Ms.toFixed(
    2,
  )}ms, peak ${result.memoryPeakMb.toFixed(1)}MB, path ${Math.round(
    result.pathfindingShare * 100,
  )}%`;
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[index] ?? 0;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.trunc(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function percentDelta(value: number, baseline: number): string {
  if (baseline === 0) return "n/a";
  const delta = ((value - baseline) / baseline) * 100;
  return `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;
}

function readHeapMb(): number {
  return process.memoryUsage().heapUsed / (1024 * 1024);
}

if (isMainModule()) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exitCode = 1;
  });
}

function isMainModule(): boolean {
  const entryPath = process.argv[1];
  return entryPath !== undefined && fileURLToPath(import.meta.url) === entryPath;
}
