# Phase 1.4 Pathfinding Audit

Date: 2026-05-08

## Scope

- Phase 1.4 audit items from notes/tech/runtime/pathfinding.md: tie-break determinism and RNG use.
- Package checked: @esengine/pathfinding as installed in app/node_modules.
- Local wrapper checked: src/runtime/pathfinding/*.

## Findings

- RNG: `rg "Math\.random|random\(" app/node_modules/@esengine/pathfinding` returned no matches. The local wrapper also does not use `Math.random`; spawn placement uses the existing seeded world RNG.
- Tie-breaks: the local A* fallback in `finder.ts` orders the heap by lower estimated cost, then lower flat tile index. Equal-score parent updates prefer lower parent index. Neighbor expansion is sorted by flat tile index.
- Queue determinism: `PathRequestQueue` sorts by stable citizen id and then sequence number. Budget drain is therefore independent of ESEngine matcher or Map iteration order.
- IDs: ESEngine component ids are not used as citizen ids; `Identity.citizenId` is assigned by `CitizenRegistry` and sorted at every projection boundary.

## Decision

Use the deterministic local A* wrapper for Phase 1.4 and keep `CostGridPathMap` typed against @esengine/pathfinding interfaces as the integration seam. This follows the phase escape hatch for deterministic tie-break control while preserving the package boundary for future HPA*/planner experiments.

## Evidence

- `pnpm test` passes `agent-walks-line`, which produces byte-equal snapshots across three runs in one test.
- `tests/runtime/pathfinding/wrapper.spec.ts` covers packed path determinism, blocked targets, and diagonal corner-cut prevention.
- `tests/runtime/pathfinding/budget.spec.ts` covers the 16-path/tick budget.
- `tests/runtime/pathfinding/cache.spec.ts` covers cache reuse and hit accounting.
