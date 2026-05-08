import { useEffect, useState } from "react";

import { t } from "../i18n";
import type { SimRuntime } from "../runtime/sim";
import { countPopulation, type PopulationStatsSnapshot } from "../runtime/stats";
import { Icon } from "./shell/Icon";

interface PopulationPanelProps {
  readonly runtime: SimRuntime | null;
}

const REFRESH_MS = 500;

export function PopulationPanel({ runtime }: PopulationPanelProps) {
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<PopulationStatsSnapshot>(() => readStats(runtime));

  useEffect(() => {
    setStats(readStats(runtime));
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setStats(readStats(runtime)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  const counts = countPopulation(runtime?.sim.getCitizens() ?? []);
  const recentSamples = stats.samples.slice(-12);

  if (!runtime) return null;

  return (
    <section className="population-panel" aria-label="population">
      <button
        className="population-panel__trigger"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Icon name="population" />Population
      </button>
      {open && (
        <div className="population-panel__body">
          <header className="population-panel__head">
            <h2>Population</h2>
            <span>{counts.total}</span>
          </header>
          <dl className="population-panel__summary">
            <dt>Children</dt>
            <dd>{counts.children}</dd>
            <dt>Adults</dt>
            <dd>{counts.adults}</dd>
            <dt>Elders</dt>
            <dd>{counts.elders}</dd>
            <dt>Births</dt>
            <dd>{stats.totalBirths}</dd>
            <dt>Deaths</dt>
            <dd>{stats.totalDeaths}</dd>
          </dl>
          <AgeBars children={counts.children} adults={counts.adults} elders={counts.elders} />
          <PopulationChart stats={stats} />
          <table className="population-panel__table">
            <caption>{t("population.tableCaption")}</caption>
            <thead>
              <tr>
                <th>Month</th>
                <th>Total</th>
                <th>Births</th>
                <th>Deaths</th>
              </tr>
            </thead>
            <tbody>
              {recentSamples.length === 0 ? (
                <tr>
                  <td colSpan={4}>{t("population.empty")}</td>
                </tr>
              ) : (
                recentSamples.map((sample) => (
                  <tr key={sample.monthIndex}>
                    <td>{sample.monthIndex + 1}</td>
                    <td>{sample.total}</td>
                    <td>{sample.births}</td>
                    <td>{sample.deaths}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AgeBars(counts: { readonly children: number; readonly adults: number; readonly elders: number }) {
  const max = Math.max(1, counts.children, counts.adults, counts.elders);
  return (
    <div className="population-panel__bars" aria-label="age pyramid">
      <AgeBar label="Children" count={counts.children} max={max} />
      <AgeBar label="Adults" count={counts.adults} max={max} />
      <AgeBar label="Elders" count={counts.elders} max={max} />
    </div>
  );
}

function AgeBar(props: { readonly label: string; readonly count: number; readonly max: number }) {
  return (
    <div className="population-panel__bar-row">
      <span>{props.label}</span>
      <span className="population-panel__bar-track">
        <span style={{ width: `${Math.max(4, (props.count / props.max) * 100)}%` }} />
      </span>
      <b>{props.count}</b>
    </div>
  );
}

function PopulationChart({ stats }: { readonly stats: PopulationStatsSnapshot }) {
  const samples = stats.samples.slice(-60);
  const width = 260;
  const height = 96;
  const totalPoints = pointsFor(samples, "total", width, height);
  const birthPoints = pointsFor(samples, "births", width, height);
  const deathPoints = pointsFor(samples, "deaths", width, height);
  return (
    <svg className="population-panel__chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="monthly population births and deaths">
      <line x1="0" y1={height - 12} x2={width} y2={height - 12} />
      <polyline className="population-panel__line--total" points={totalPoints} />
      <polyline className="population-panel__line--births" points={birthPoints} />
      <polyline className="population-panel__line--deaths" points={deathPoints} />
    </svg>
  );
}

function pointsFor(
  samples: readonly PopulationStatsSnapshot["samples"][number][],
  key: "total" | "births" | "deaths",
  width: number,
  height: number,
): string {
  if (samples.length === 0) return "";
  const max = Math.max(1, ...samples.map((sample) => sample[key]));
  return samples
    .map((sample, index) => {
      const x = samples.length === 1 ? width : (index / (samples.length - 1)) * width;
      const y = height - 12 - (sample[key] / max) * (height - 22);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

function readStats(runtime: SimRuntime | null): PopulationStatsSnapshot {
  return runtime?.sim.getPopulationStats() ?? {
    samples: [],
    currentMonthBirths: 0,
    currentMonthDeaths: 0,
    totalBirths: 0,
    totalDeaths: 0,
    deathsByCause: { oldAge: 0, cold: 0, starvation: 0, sickness: 0, accident: 0 },
    lastSampleMonth: -1,
  };
}
