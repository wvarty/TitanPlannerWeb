# Engineering guide

How this repository is put together, for anyone adding to it. The rules in `AGENTS.md` come first; the spec is in `spec/`.

## Commands

pnpm is not assumed to be on the PATH; `corepack pnpm …` uses the version pinned in `package.json`.

| Command | Does |
|---|---|
| `corepack pnpm install` | Install |
| `corepack pnpm dev` | Build and start the app, rebuilding on change |
| `corepack pnpm build` | Build `apps/desktop/dist` |
| `corepack pnpm typecheck` / `lint` / `test` | Checks; `check` runs all three |
| `corepack pnpm test:sitl` | Integration tests against ArduPilot SITL (`TGCS_SITL_DIR`, see `packages/transports/test/sitl.ts`) |
| `corepack pnpm test:e2e` | Playwright driving the built Electron app |
| `corepack pnpm web` / `web:build` / `web:start` | The app for a browser: from source, built, or the build served |
| `corepack pnpm test:web` | Playwright driving it in this computer's Chrome, hidden |
| `corepack pnpm gen:mavlink` | Regenerate the MAVLink dialect |

## Processes and packages

```
renderer (packages/ui)  ──MessagePort──  link host (apps/desktop/src/linkhost): links, vehicles, commands
        │  └────────────MessagePort──  services (apps/desktop/src/services): tiles, elevation, SITL, logs, firmware
        └──────────────MessagePort──  main (apps/desktop/src/main): windows, dialogs, settings, files
```

In a browser (`apps/web`) the link host and the services are web workers, and the page does what main does: `docs/adr/0015-browser.md`.

- `packages/core` has no Node, Electron or DOM imports (lint enforces it). Everything about MAVLink and vehicles is here, as plain classes and functions with tests.
- `packages/transports` implements core's `Transport` on Node. `packages/services` is the Node-side services. `packages/ui` is React, and knows only `core`.
- All calls between processes go through `core/src/rpc`: a method map with a zod schema for each method's parameters (`core/src/api/*.ts`), `serve()` on one side and `createClient()` on the other. A method may report progress and may be cancelled. There is no generic channel.

## Where a new part goes

Each of these is found or joined with one line, so that parts can be built side by side.

| Adding | How |
|---|---|
| A page of SETUP or CONFIG | `packages/ui/src/{setup,config}/pages/<name>.page.ts` exporting `pages: Page[]` (`shell/PagedScreen.tsx`), its View lazy |
| A window or a tool | `<anywhere in ui/src>/<name>.windows.ts` exporting `windows: AppWindow[]` (`windows/registry.ts`); open it with `showWindow('<id>')` from `windows/WindowHost.tsx` |
| A FLY tab's content | `packages/ui/src/fly/<folder>/index.tsx`, default export; the folders are in `fly/tabs.tsx` |
| Parameter controls | `packages/ui/src/params`: `ParamNumber`, `ParamSelect`, `ParamCheck`, `ParamBits`, `ParamControl`, `useParamValue`, `writeParam`. They write on change and never on showing |
| A keyboard shortcut | `useShortcut('Ctrl+L', 'Open the LRH Dashboard', …)` (`shell/shortcuts.ts`); Search and HELP list it by itself |
| Methods of the link host | their map in `core/src/api/<area>.ts`, spread into `linkMethods`; a `FeatureFactory` (`core/src/host/feature.ts`) in `core/src/host/<area>.ts`, named in `host/features.ts` |
| The same, needing Node (sockets, files) | the factory in `packages/outputs/src/<area>.ts`, named in `packages/outputs/src/index.ts` |
| Methods of the services process | their map in `core/src/api/services-<area>.ts`, spread into `servicesMethods`; the handlers from a factory in `packages/services/src/<area>/`, spread in `services/src/index.ts` |
| A pop-out | a line in `ui/src/shell/views.tsx`; windows and FLY tabs have theirs already (`window:<id>`, `fly:<tab>`) |

## State

- The link host is authoritative. `Vehicle.state` is a `CurrentState` with TP's field names, in **SI units** (TP multiplies into display units inside `CurrentState`; we convert where a value is shown, with `core/src/util/units.ts`).
- It publishes `fast` (attitude, position, speeds: latest wins, display rate), `state` (diffs of everything else, 5 Hz) and events. `packages/ui/src/stores` mirrors them. The HUD and the map read the fast channel from a ref inside `requestAnimationFrame`; they do not re-render React per packet.
- Commands name their vehicle explicitly (`vehicle: VehicleKey`) and resolve once, with a `CommandResult`. Nothing is retried beyond what TP's `MAVLinkInterface.cs` retries. Opening a page sends nothing.

## Code

- TypeScript strict, `erasableSyntaxOnly` (no `enum`, no parameter properties, no namespaces), imports with their `.ts` extension. No `any` without a comment saying why.
- A ported function names its TP source once in a comment (`TP CurrentState.cs UpdateCurrentSettings`). Other comments say why, not what. American spelling, TP's words for features.
- Behavior comes from the TP snapshot at commit `8beccac`, and what was brought over since from `development` at `43e057b72` (decision F-39). Something TP does that can't be ported goes in `spec/docs/11-decisions-needed.md`; nothing is dropped quietly.
- Floats from the wire are 32-bit: compare parameter values through `Math.fround`.
- UI: use the components in `packages/ui/src/components` and the theme's tokens (`docs/themes.md`). No color outside the tokens: `packages/ui/test/theme-names.test.ts`. Every control has an accessible name.

## Tests

- `packages/<name>/test/**/*.test.ts` run with `test`; `*.sitl.test.ts` with `test:sitl`. Tests ported from `MissionPlannerTests` keep TP's test names.
- A parity row is `done` only when its named proof passes. `docs/parity/status.md` has the state of every row; `docs/parity/<area>.md` the behavior found in TP's source and what proves each line.
