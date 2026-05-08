import { describe, expect, it } from "vitest";

import {
  type BenchBaseline,
  type BenchResultFile,
  type BenchScenarioResult,
  compareScenario,
  renderReport,
} from "../../bench/runner";

const BASELINE: BenchBaseline = {
  version: "test-baseline",
  tolerance: 0.1,
  scenarios: {
    "agents-test": {
      tickAvgMs: 10,
      tickP95Ms: 20,
      renderAvgMs: 5,
      renderP95Ms: 8,
      memoryPeakMb: 100,
      pathfindingShare: 0.2,
    },
  },
};

function result(overrides: Partial<BenchScenarioResult> = {}): BenchScenarioResult {
  return {
    id: "agents-test",
    label: "test agents",
    agents: 500,
    ticks: 240,
    runs: 3,
    tickAvgMs: 10,
    tickP95Ms: 20,
    renderAvgMs: 5,
    renderP95Ms: 8,
    memoryPeakMb: 100,
    pathfindingShare: 0.2,
    servicedPaths: 100,
    nodesSearchedAvg: 10,
    cacheHitRate: 0.5,
    ...overrides,
  };
}

describe("bench regression gate", () => {
  it("ignores tick p95-only wall-clock spikes", () => {
    const failures = compareScenario(result({ tickAvgMs: 10.5, tickP95Ms: 23 }), BASELINE);

    expect(failures).toEqual([]);
  });

  it("fails tick p95 spikes when tick average also regresses", () => {
    const failures = compareScenario(result({ tickAvgMs: 11.5, tickP95Ms: 23 }), BASELINE);

    expect(failures).toContainEqual(expect.stringContaining("tickAvgMs"));
    expect(failures).toContainEqual(expect.stringContaining("tickP95Ms"));
  });

  it("ignores render p95-only wall-clock spikes", () => {
    const failures = compareScenario(result({ renderAvgMs: 5.25, renderP95Ms: 9 }), BASELINE);

    expect(failures).toEqual([]);
  });

  it("keeps direct gates for averages, memory, and pathfinding share", () => {
    const failures = compareScenario(
      result({ tickAvgMs: 11.5, memoryPeakMb: 111, pathfindingShare: 0.23 }),
      BASELINE,
    );

    expect(failures).toContainEqual(expect.stringContaining("tickAvgMs"));
    expect(failures).toContainEqual(expect.stringContaining("memoryPeakMb"));
    expect(failures).toContainEqual(expect.stringContaining("pathfindingShare"));
  });

  it("reports p95 values and p95 deltas", () => {
    const reportFile: BenchResultFile = {
      version: "test",
      baselineVersion: BASELINE.version,
      generatedAt: "2026-05-08T00:00:00.000Z",
      results: [result({ tickP95Ms: 22, renderP95Ms: 10 })],
      failures: [],
    };

    const report = renderReport(reportFile, BASELINE);

    expect(report).toContain("Tick p95 delta");
    expect(report).toContain("Render p95 delta");
    expect(report).toContain("| agents-test | 500 | 10.00 | 22.00 | 5.00 | 10.00 |");
    expect(report).toContain("| +0.0% | +10.0% | +0.0% | +25.0% |");
  });
});
