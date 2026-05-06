# Stack

The runtime, tooling, and conventions for the `unsettled` app. This doc is the source of truth for "what do we use to build this and why" — keep it terse and update when something changes.

## Package manager — **pnpm**

We use **pnpm 10** (pinned via `package.json#packageManager` so Corepack picks the right version). Do not use `npm` or `yarn` in this repo.

### Common commands

```sh
pnpm install              # install (uses pnpm-lock.yaml)
pnpm dev                  # vite dev server on :5173
pnpm build                # tsc -b && vite build → dist/
pnpm preview              # serve the production build
pnpm lint                 # eslint .
pnpm lint:fix             # eslint . --fix
pnpm typecheck            # tsc -b --noEmit
pnpm test                 # vitest run (CI mode)
pnpm test:watch           # vitest in watch mode
pnpm test:ui              # vitest UI on a local port
pnpm format               # prettier --write .
pnpm add <pkg>            # add a dependency
pnpm add -D <pkg>         # add a dev dependency
pnpm remove <pkg>         # remove
pnpm up [--latest]        # update (respect/ignore semver ranges)
```

### Adding scripts

When adding a script to `package.json`, prefer to invoke it as `pnpm <script>` everywhere (CI, husky, READMEs). The `run` keyword is optional with pnpm and we omit it for brevity.

## Toolchain

| Layer | Tool | Notes |
|---|---|---|
| Runtime | **Node ≥ 20.10** | Pinned in `package.json#engines`. CI uses Node 20. |
| Bundler / dev server | **Vite 5** | `vite.config.ts` lives at the package root. Index entry is `index.html` beside it. |
| UI framework | **React 19** | StrictMode at the root. `react-dom/client` `createRoot` only — no legacy ReactDOM. |
| Language | **TypeScript 5.7** | `strict` + `noUncheckedIndexedAccess` + `experimentalDecorators` (for ESEngine). `tsc -b --noEmit` for typecheck. |
| Test runner | **Vitest 3** | `happy-dom` env. JUnit reporter under `CI=1`. |
| Linter | **ESLint 9** (flat config) | typescript-eslint, react, react-hooks, simple-import-sort, prettier. |
| Formatter | **Prettier 3** | Config in `.prettierrc`. Run via `pnpm format`. |
| Git hooks | **Husky 9** | Pre-commit runs `pnpm lint` + `pnpm typecheck`. The `prepare` script is `husky \|\| true` so install doesn't fail when `.git/` lives outside the package dir. |
| CI | **GitHub Actions** | `.github/workflows/ci.yml` runs lint / typecheck / test / build jobs in parallel using `pnpm/action-setup@v4` + `actions/setup-node@v4` (`cache: pnpm`). |

## App-specific dependencies

| Purpose | Package | Phase first used |
|---|---|---|
| ECS core | `@esengine/ecs-framework` | Phase 2 |
| ECS math | `@esengine/ecs-framework-math` | Phase 4 |
| Procedural gen | `@esengine/procgen` | TBD |
| Spatial queries | `@esengine/spatial` | Phase 4 |
| FSM | `@esengine/fsm` | Phase 4+ |
| Pathfinding | `@esengine/pathfinding` | Phase 4 |
| Content schemas | `effect` / Effect Schema | Phase 1 |
| Persistence | `idb` | Phase 9 |
| Save compression | `lz-string` | Phase 9 |
| Hashing | `xxhashjs` (pure JS) | Phase 9 |

ESEngine packages are installed but **not imported at runtime** until phase 2 (sim skeleton). Type-only imports are tolerated until then.

## Path aliases

Mirrored in both `tsconfig.json` (TypeScript resolution) and `vite.config.ts` (bundler resolution). Tests use the same aliases via `vitest.config.ts`.

| Alias | Resolves to |
|---|---|
| `@engine/*` | `src/engine/*` |
| `@runtime/*` | `src/runtime/*` |
| `@render/*` | `src/render/*` |
| `@ui/*` | `src/ui/*` |
| `@audio/*` | `src/audio/*` |
| `@content/*` | `src/content/*` |
| `@common/*` | `src/common/*` |

When you add a new top-level source dir, register the alias in **all three** configs and in `tsconfig.json#compilerOptions.paths`.

## Build-time globals

Defined in `vite.config.ts` and `vitest.config.ts` via `define`, declared in `src/common/env.d.ts`:

| Global | Source |
|---|---|
| `__ENGINE_VERSION__` | `package.json#version` |
| `__ECS_FRAMEWORK_VERSION__` | `package.json#dependencies["@esengine/ecs-framework"]` |

These are inlined at build/test time — do **not** import `package.json` at runtime.
