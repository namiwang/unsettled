# Phase 6.2 performance decisions

The `pnpm bench` gate is the source of local evidence for these decisions. It
runs 200 / 500 / 1000 agent deterministic seeds for 240 ticks (60 seconds of
sim time at 4 tps), compares the result with `bench/baselines/v0.23.0.json`,
and prints a diff report to stdout.

`bench/baselines/v0.23.0.json` is a measured baseline, not a budget ceiling:
the committed calibration evidence lives in `bench/results/v0.23.0.json`,
including GitHub Actions ci runs 25564822238, 25565644770, and 25566226795 for
CI-portable numbers. The baseline uses the max observed metric across those
passes with a 10% regression tolerance. Tick p95 is aggregated as the median of
per-run p95 values and remains reported with p95 deltas. A p95-only wall-clock
spike does not fail the gate unless the corresponding average wall-clock metric
also exceeds the measured baseline by more than 10%; averages, memory, and
pathfinding share still fail independently on measured-baseline + 10% drift.

## v0.23.1 — SoA conversion

Decision rule: convert citizen hot fields to SoA only if the 1000-agent bench
exceeds the 60 ms tick budget.

Current implementation keeps the POJO/ESEngine component shape. The release
gate records tick avg/p95 for the 1000-agent scenario; when that exceeds the
budget, the first candidate is a typed-array citizen movement/needs store.
Phase 6.2 CI-portable evidence after measured-baseline rework: max-observed
1000-agent tick avg 12.78 ms, p95 15.97 ms, still below the SoA trigger.

## v0.23.2 — HPA*

Decision rule: add HPA* only if the 1000-agent bench shows pathfinding above
25% of the tick proxy or tick time exceeds budget during the pathing workload.

Current implementation keeps the deterministic A* wrapper with budget queue and
cache. HPA* remains a phase-6.5 scale escape hatch unless the phase-6.2 bench
gate trips earlier. Phase 6.2 CI-portable evidence: 1000-agent pathfinding proxy
share 22%, below the 25% decision threshold.

## v0.23.3 — renderer

The primitive renderer was retired in phase 5.5, so this phase hardens the
three.js path instead of evaluating Canvas/Pixi first. The shipped renderer uses
instanced citizens/resources/buildings, CPU tile-bounds culling on entity
layers, blob shadows by default, and debug draw-call ceilings. PixiJS is
documented as an escape hatch only if the three.js proxy or browser matrix
misses frame budget after these cheaper tunings.
