# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex, Copilot and others) working with code in this repository.

## What this is

TitanGCS is a port of Titan Planner (Titan Dynamics' fork of Mission Planner, C# WinForms) to Electron, React
and TypeScript: a ground control station for ArduPilot vehicles over MAVLink, on Windows, macOS and Linux. The
reference implementation is the Titan Planner clone at `../TitanPlanner` (branch `ui-overhaul`, commit `8beccac`). The
spec is in `spec/`; read `spec/README.md` next.

## Build & run

Node 22.12 or later (not 25 or later, which no longer ship corepack), and pnpm through corepack: `pnpm` is not assumed
to be on the PATH, and `corepack pnpm …` uses the version pinned in `package.json`.

```bash
corepack pnpm install   # once; Electron and the native parts (serial, USB) come prebuilt, no compiler needed
corepack pnpm dev       # the app from source, reloading the interface as it changes
```

| Command | What it does |
|---|---|
| `corepack pnpm dev` | The app from source; main, link host and services restart the app when they change |
| `corepack pnpm build` | Builds main, preload, link process and renderer into `apps/desktop/dist` |
| `corepack pnpm package` | Installers for this machine's system in `apps/desktop/release`; or name the systems: `package mac win linux` |
| `corepack pnpm web` / `web:build` / `web:start` | The app for a browser at http://localhost:5180: from source, built, or the build served |
| `corepack pnpm test:web` | The browser app in this computer's Chrome, hidden; `TGCS_CHROME=<Chrome's program>` where it isn't in the usual place |
| `corepack pnpm check` | Types, lint and unit tests |
| `corepack pnpm test` | Unit tests |
| `corepack pnpm test:sitl` | The link host and services against ArduPilot's simulator |
| `corepack pnpm test:e2e [tests/<file>]` | The real app, driven by Playwright; `*.sitl.spec.ts` fly a simulated vehicle |
| `corepack pnpm gen:mavlink` / `gen:i18n` | Regenerate the MAVLink dialect / the strings from Titan Planner's `.resx` |

- `package` builds the installers (dmg and zip on macOS, setup.exe and zip on Windows, AppImage and deb on Linux), with
  `version.txt`, `checksums.txt` and `ChangeLog.txt`, then starts the packaged app hidden and runs its tests. It can
  make all three systems' packages on a Mac; the native parts for each are kept by `pnpm-workspace.yaml`
  (`supportedArchitectures`).
- The updater's address is fixed at build time from `TGCS_UPDATE_URL` (CI sets it to this repository's releases), and
  can be changed with the `update_url` setting.

### CI

GitHub Actions, `.github/workflows/ci.yml`, as Titan Planner's `main.yml`:

- **CI builds only: it runs no checks and no tests.** Types, lint, unit tests, the app's tests and SITL are run locally
  (`corepack pnpm check`, `corepack pnpm test:e2e`, `corepack pnpm test:sitl`) before a push and before a release.
- **package**, on every push and pull request, on macOS, Windows and Linux: the installers for each system
  (`pnpm package <system> --no-tests`, with `TGCS_UPDATE_URL` set), kept as the run's artifacts. Without `--no-tests`,
  as locally, the package for this computer is also started and tested. Each job has a time limit that fails it rather
  than let it hang.
- **publish**, after package, on pushes to `development` and `main` only: a push to `development` replaces the `development-build` prerelease, and a
  push to `main` creates the `TitanGCS-<version>` release, marked latest. The in-app updater reads both
  (`<releases>/latest/download/version.txt`, and `<releases>/download/development-build/version.txt` for Dev
  updates), as the app is opened; every build's version ends in CI's run number (`0.5.0.123`), so nobody has to raise
  it for an update to be seen. An update is the app's own code (`*-code-*.br`, 9 MB); one of Electron, `resources/`, `start.ts` or
  `electron-builder.yml` is a whole package. `version` in `apps/desktop/package.json` is raised for a new 0.x alone.
- Release notes (the body, and the `ChangeLog.txt` asset the updater shows) come from
  `.github/scripts/release-notes.sh`: every commit since the last `TitanGCS-*` release (for the development
  build, what it has that the newest release doesn't). `bash .github/scripts/release-notes.sh dev` previews them.

## Tests

Vitest for unit and SITL tests (`vitest.config.ts`: projects `unit` and `sitl`), Playwright for the app.

```bash
corepack pnpm exec vitest run --project unit packages/core/test/state/update.test.ts   # one file
corepack pnpm exec vitest run --project sitl apps/desktop/test/terrain.sitl.test.ts     # against ArduPilot SITL
corepack pnpm --filter @tgcs/desktop test:e2e tests/plan.spec.ts                         # the app, one spec
TGCS_APP=<the packaged program> corepack pnpm --filter @tgcs/desktop exec playwright test tests/packaged.spec.ts
```

- Unit tests are in `packages/*/test` and `apps/desktop/test`; `*.sitl.test.ts` are SITL tests, which need an
  ArduPilot tree with SITL built (`TGCS_SITL_DIR`, see `packages/transports/test/sitl.ts`) and skip without one.
- App tests are in `apps/desktop/tests`. They start the built app with its own settings folder and no visible window;
  `?fake=1` in the query gives it a made-up vehicle (`packages/ui/src/stores/fake.ts`). Screenshots go to
  `apps/desktop/test-results/shots`.
- Titan Planner's tests in `../TitanPlanner/MissionPlannerTests` are ported where they cover a feature.
- A test must not open a visible window, nor leave a process behind.

## Architecture (the big picture)

```
renderer (packages/ui)  ──MessagePort──  link host (apps/desktop/src/linkhost): links, vehicles, commands
        │  └────────────MessagePort──  services (apps/desktop/src/services): tiles, elevation, SITL, logs, firmware
        └──────────────MessagePort──  main (apps/desktop/src/main): windows, dialogs, settings, files, updates
```

```
apps/desktop/          Electron main, preload, link host and services processes, packaging, the app's tests
apps/web/              The app as a page in Chrome: workers, shims for Node's modules, its server (docs/adr/0015-browser.md)
apps/mobile/           The Android app: apps/web in Capacitor, with USB serial, UDP and TCP of its own (docs/adr/0016-android.md)
packages/core/         MAVLink codec, links and vehicles, state, params, missions, logs. No Electron, Node or DOM imports.
packages/transports/   Node transports: serial, TCP, UDP, WebSocket, BLE, WinUSB, file
packages/services/     Services: video, SITL, firmware, tile cache, elevation, HTTP server, updater
packages/outputs/      What the link host sends on: mirrors, NMEA, ADS-B, CoT, Follow Me, terrain, web server
packages/plugins/      Titan Planner's sample plugins, ported
packages/ui/           React components, screens, design tokens
packages/i18n/         Strings converted from Titan Planner's .resx files
tools/                 Code generators (MAVLink, parameter metadata, resx to JSON) and the parity status tool
spec/                  The plan and spec this was built from
docs/                  docs/adr (decisions), docs/parity (proof of each parity area), docs/engineering.md
```

- `packages/core` must run in Node, in a browser and in a web worker (lint enforces no `node:*`, `electron` or DOM
  imports). That is what keeps a later tablet build possible.
- What needs TCP, UDP or a program of the computer is hidden in a browser: `inBrowser` in `packages/ui/src/stores/browser.ts`,
  `desktopOnly` on a window. A new `node:*` import in `packages/services`, `outputs` or `transports` needs a shim in
  `apps/web/src/shims`, or `web:build` fails.
- Every call between processes goes through `core/src/rpc`: a method map with a zod schema for each method's parameters
  (`core/src/api/*.ts`), `serve()` on one side and `createClient()` on the other. There is no generic channel.
- On a phone and a tablet the frame, FLY and PLAN are others: `shell/touch`, `fly/touch`, `plan/TouchPlan.tsx`; which it is, is in `stores/form.ts`. The
  `Interface_Form` setting chooses it. A phone joined to a laptop (docs/adr/0017-joined-devices.md) may call only what `core/src/share/access.ts` lists.
- Link, parsing, logging and file work run outside the renderer. The renderer receives state; it does not poll sockets.
- A link host feature is a `FeatureFactory` (`core/src/host/feature.ts`): it gets each link with `ctx.onLink`, its
  frames with `link.onFrame`, and sends with `link.send`, which refuses on read-only links and during playback.

`docs/engineering.md` has more.

## Conventions & gotchas

- **Read the C# before writing the TypeScript.** For every feature, open the Titan Planner files the parity matrix
  names and port the behaviour, including edge cases, retries, timeouts, unit handling and message ordering. Cite them
  in a comment (`TP FlightData.cs`, with lines where it helps). Never invent protocol behaviour, parameter names,
  message fields or file formats: where Titan Planner does not settle it, cite the ArduPilot or MAVLink documentation.
- **Names follow Titan Planner.** Interface wording (FLY, PLAN, SETUP, CONFIG, Parameters, Write Params, ...)
  and setting keys are Titan Planner's, so its settings and files read here.
- **Strict TypeScript.** No `any` without a comment saying why.
- **Strings.** `packages/i18n/src/generated` is made from Titan Planner's `.resx` by `gen:i18n`; do not edit it by
  hand. Components look texts up by their English.
- **Colors and measures** are theme tokens (`packages/core/data/themes`, `docs/themes.md`): none is written into the interface, and no
  code asks which theme it is. A test holds both.
- **Icons** are drawn in `packages/ui/src/theme/icon-shapes.ts` on a 24 × 24 grid, stroked in the text's color. The app's own icon is
  `apps/desktop/resources/icon.svg`; `node apps/desktop/scripts/icon.ts` makes every picture of it, for each system, the README and Android.
- **Third-party libraries** are checked (current documentation, licence, maintenance) before they are adopted, and the
  choice is recorded in `docs/adr/`. Every dependency must be compatible with GPL v3.
- **No git commits, pushes or pull requests by agents.** Leave changes in the working tree; the maintainer commits.
  Nothing about AI goes into commits, files or comments.

## TitanGCS notes

### The three sources of truth

| Question | Answer comes from |
|---|---|
| What must it do? | `../TitanPlanner` source, and `spec/reference/TP_CHANGES.md` for what the fork added |
| What must it look like? | `spec/design/mocks/html/*.html` and `spec/design/tokens.json` |
| What is in scope, in what order, and how is it proven? | `spec/docs/07-parity-matrix.md` and `spec/docs/10-plan.md` |

When they disagree: behaviour follows Titan Planner, appearance follows the mocks, and the disagreement is written into
`spec/docs/11-decisions-needed.md` instead of being resolved silently. When the mock and the code disagree about content
(a missing button, an extra field), the Titan Planner behaviour wins and the screen gains the control in the mock's style.

### Non-negotiable rules

1. **No regressions.** A feature that works in Titan Planner must work here. If something cannot be ported (a
   Windows-only API, a C# plugin), stop and record it in `spec/docs/11-decisions-needed.md` with the options. Never drop
   it quietly.
2. **Port the tests too.** Where `../TitanPlanner/MissionPlannerTests` covers a feature, port those tests and make them pass.
3. **A parity item is done only with evidence.** Mark a row in the parity matrix as done only when its listed proof
   passes: a unit test, a SITL test, or a named manual check with a recorded result. "Implemented" is not a status.
   Statuses live in `tools/parity/status.json`; `node tools/parity/status.ts` writes them into the matrix.
4. **Safety-relevant actions are explicit.** Arming, disarming, mode changes, motor tests, parameter writes, mission
   writes, firmware flashing and reboot are sent only from a deliberate user action, are never retried silently, and
   always report the vehicle's answer (`docs/parity/safety.md`).
5. **The interface never blocks on the vehicle.**
6. **Bugs that come from Titan Planner are fixed here**, with a test, and recorded in the `docs/parity` file of their area.
7. **Licence.** Titan Planner is GPL v3 (`COPYING.txt`). This port is a derived work unless
   `spec/docs/11-decisions-needed.md` records a different decision.

### Working method

- Work one phase of `spec/docs/10-plan.md` at a time. Do not start a phase before the previous one's exit criteria pass.
- Before a feature: list the Titan Planner files you read. After: list the tests that prove it and update the parity
  matrix row.
- Keep commits small and named for the parity ID they advance, for example `P-CONN-04: UDP client link`.
- **Product identity and data folders.** The app is "TitanGCS", `com.titandynamics.titangcs`
  (`apps/desktop/electron-builder.yml`). Its settings folder is the Electron user data folder named after it (on macOS
  `~/Library/Application Support/TitanGCS`); its data folder (logs, parameters, tiles, SRTM) is
  `Documents/TitanGCS`. It installs beside Titan Planner, whose settings and files it imports. A test keeps the former
  name out (`apps/desktop/test/name.test.ts`): it was Titan Planner Web until 0.4.0.
