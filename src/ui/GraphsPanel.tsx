import { useEffect, useState } from "react";

import type { SimRuntime } from "../runtime/sim";
import type { GraphStatsSnapshot } from "../runtime/stats";
import { Icon } from "./shell/Icon";

interface GraphsPanelProps {
  readonly runtime: SimRuntime | null;
}

type ScalarGraphKey = "population" | "fuel" | "health" | "happiness";
type BreakdownGraphKey = "foodByCategory" | "productionByResource" | "deathsByCause";
type GraphTone = "teal" | "green" | "amber" | "red" | "blue" | "violet" | "gray";

const REFRESH_MS = 500;
const SCALAR_SERIES: readonly {
  readonly key: ScalarGraphKey;
  readonly label: string;
  readonly tone: GraphTone;
}[] = [
  { key: "population", label: "Population", tone: "teal" },
  { key: "fuel", label: "Fuel", tone: "amber" },
  { key: "health", label: "Health", tone: "red" },
  { key: "happiness", label: "Happiness", tone: "blue" },
];
const BREAKDOWN_SERIES: readonly {
  readonly key: BreakdownGraphKey;
  readonly totalKey: "food" | "production" | "deaths";
  readonly label: string;
  readonly tones: readonly GraphTone[];
  readonly orderedKeys?: readonly string[];
}[] = [
  {
    key: "foodByCategory",
    totalKey: "food",
    label: "Food",
    tones: ["green", "red", "amber", "blue"],
    orderedKeys: ["Protein", "Fruit", "Vegetable", "Grain"],
  },
  { key: "productionByResource", totalKey: "production", label: "Production", tones: ["violet", "green", "amber", "blue", "teal"] },
  {
    key: "deathsByCause",
    totalKey: "deaths",
    label: "Deaths",
    tones: ["gray", "blue", "amber", "red", "violet"],
    orderedKeys: ["oldAge", "cold", "starvation", "sickness", "accident"],
  },
];

export function GraphsPanel({ runtime }: GraphsPanelProps) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<GraphStatsSnapshot>(() => readStats(runtime));
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    setStats(readStats(runtime));
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setStats(readStats(runtime)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return undefined;
    setReducedMotion(query.matches);
    const onChange = () => setReducedMotion(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  if (!runtime) return null;
  const latest = stats.samples[stats.samples.length - 1] ?? null;

  return (
    <section className="graphs-panel" aria-label="graphs" data-reduced-motion={reducedMotion ? "true" : "false"}>
      <button
        className="graphs-panel__trigger"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="graphs" />Graphs
      </button>
      {open && (
        <div className="graphs-panel__body">
          <header className="graphs-panel__head">
            <h2>Graphs</h2>
            <span>{latest ? "M" + String(latest.monthIndex + 1) : "M0"}</span>
          </header>
          <div className="graphs-panel__grid">
            {SCALAR_SERIES.map((series) => (
              <ScalarMiniGraph key={series.key} stats={stats} series={series} />
            ))}
            {BREAKDOWN_SERIES.map((series) => (
              <BreakdownMiniGraph key={series.key} stats={stats} series={series} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function ScalarMiniGraph({
  stats,
  series,
}: {
  readonly stats: GraphStatsSnapshot;
  readonly series: (typeof SCALAR_SERIES)[number];
}) {
  const samples = stats.samples.slice(-60);
  const width = 118;
  const height = 58;
  const points = pointsFor(samples, (sample) => sample[series.key], width, height);
  const latest = samples[samples.length - 1]?.[series.key] ?? 0;
  return (
    <article className="graphs-panel__card graphs-panel__card--compact">
      <header>
        <span>{series.label}</span>
        <b>{latest}</b>
      </header>
      <svg className="graphs-panel__chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={series.label}>
        <line x1="0" y1={height - 8} x2={width} y2={height - 8} />
        <polyline className={`graphs-panel__line graphs-panel__line--${series.tone}`} points={points} />
      </svg>
    </article>
  );
}

function BreakdownMiniGraph({
  stats,
  series,
}: {
  readonly stats: GraphStatsSnapshot;
  readonly series: (typeof BREAKDOWN_SERIES)[number];
}) {
  const samples = stats.samples.slice(-60);
  const width = 118;
  const height = 58;
  const keys = breakdownKeys(samples, series.key, series.orderedKeys).slice(0, series.tones.length);
  const latest = samples[samples.length - 1]?.[series.totalKey] ?? 0;
  const max = Math.max(
    1,
    ...samples.flatMap((sample) => keys.map((key) => breakdownValue(sample, series.key, key))),
  );
  return (
    <article className="graphs-panel__card graphs-panel__card--compact">
      <header>
        <span>{series.label}</span>
        <b>{latest}</b>
      </header>
      <svg className="graphs-panel__chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={series.label}>
        <line x1="0" y1={height - 8} x2={width} y2={height - 8} />
        {keys.map((key, index) => (
          <polyline
            key={key}
            className={`graphs-panel__line--${series.tones[index] ?? "gray"}`}
            points={pointsFor(
              samples,
              (sample) => breakdownValue(sample, series.key, key),
              width,
              height,
              max,
            )}
          />
        ))}
      </svg>
      <div className="graphs-panel__legend" aria-label={`${series.label} breakdown`}>
        {keys.map((key, index) => (
          <span key={key} className={`graphs-panel__legend-item graphs-panel__legend-item--${series.tones[index] ?? "gray"}`}>
            {formatBreakdownLabel(key)}
          </span>
        ))}
      </div>
    </article>
  );
}

function pointsFor(
  samples: readonly GraphStatsSnapshot["samples"][number][],
  value: (sample: GraphStatsSnapshot["samples"][number]) => number,
  width: number,
  height: number,
  fixedMax?: number,
): string {
  if (samples.length === 0) return "";
  const max = fixedMax ?? Math.max(1, ...samples.map(value));
  return samples
    .map((sample, index) => {
      const x = samples.length === 1 ? width : (index / (samples.length - 1)) * width;
      const y = height - 8 - (value(sample) / max) * (height - 16);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function readStats(runtime: SimRuntime | null): GraphStatsSnapshot {
  return (
    runtime?.sim.getGraphStats() ?? {
      samples: [],
      lastSampleMonth: -1,
      lastGoodsByResource: null,
      lastDeathsByCause: null,
    }
  );
}

function breakdownKeys(
  samples: readonly GraphStatsSnapshot["samples"][number][],
  key: BreakdownGraphKey,
  orderedKeys: readonly string[] | undefined,
): readonly string[] {
  const seen = new Set<string>();
  for (const sample of samples) {
    const record = sample[key] as Readonly<Record<string, number>>;
    for (const entryKey of Object.keys(record)) {
      if ((record[entryKey] ?? 0) > 0) seen.add(entryKey);
    }
  }
  if (orderedKeys) return orderedKeys.filter((entryKey) => seen.has(entryKey) || key !== "productionByResource");
  return Array.from(seen).sort();
}

function formatBreakdownLabel(key: string): string {
  return key.replace(/^resource\./, "").replace(/_/g, " ");
}

function breakdownValue(
  sample: GraphStatsSnapshot["samples"][number],
  key: BreakdownGraphKey,
  entryKey: string,
): number {
  const record = sample[key] as Readonly<Record<string, number>>;
  return record[entryKey] ?? 0;
}
