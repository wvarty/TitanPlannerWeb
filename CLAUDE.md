# CLAUDE.md

Standing rules for this repository. Read `spec/README.md` next.

## What this is

Titan Planner Next: a port of Titan Planner (a Mission Planner fork, C# WinForms) to Electron, React and TypeScript. The reference implementation is the Titan Planner clone at `../TitanPlanner` (branch `ui-overhaul`, commit `8beccac`). The spec is in `spec/`.

## The three sources of truth

| Question | Answer comes from |
|---|---|
| What must it do? | `../TitanPlanner` source, and `spec/reference/TP_CHANGES.md` for what the fork added |
| What must it look like? | `spec/design/mocks/html/*.html` and `spec/design/tokens.json` |
| What is in scope, in what order, and how is it proven? | `spec/docs/07-parity-matrix.md` and `spec/docs/10-plan.md` |

When they disagree: behaviour follows Titan Planner, appearance follows the mocks, and the disagreement is written into `spec/docs/11-decisions-needed.md` instead of being resolved silently.

## Non-negotiable rules

1. **No regressions.** A feature that works in Titan Planner must work here. If something cannot be ported (a Windows-only API, a C# plugin), stop and record it in `spec/docs/11-decisions-needed.md` with the options. Never drop it quietly.
2. **Read the C# before writing the TypeScript.** For every feature, open the Titan Planner files the parity matrix names and port the behaviour, including edge cases, retries, timeouts, unit handling and message ordering. Do not reimplement from memory of how MAVLink or Mission Planner "usually" works.
3. **Port the tests too.** Where `../TitanPlanner/MissionPlannerTests` covers a feature, port those tests and make them pass.
4. **A parity item is done only with evidence.** Mark a row in the parity matrix as done only when its listed proof passes in CI: a unit test, a SITL test, or a named manual check with a recorded result. "Implemented" is not a status.
5. **Never invent protocol behaviour, parameter names, message fields or file formats.** If the Titan Planner source does not settle it, check the ArduPilot or MAVLink documentation and cite it in a code comment.
6. **Check third-party libraries before adopting them.** The spec's library names are recommendations. Read the current documentation, licence and maintenance state first, and record the choice in `docs/adr/`.
7. **Safety-relevant actions are explicit.** Arming, disarming, mode changes, motor tests, parameter writes, mission writes, firmware flashing and reboot are sent only from a deliberate user action, are never retried silently, and always report the vehicle's answer.
8. **The interface never blocks on the vehicle.** Link, parsing, logging and file work run outside the renderer. The renderer receives state; it does not poll sockets.
9. **Licence.** Titan Planner is GPL v3 (`../TitanPlanner/COPYING.txt`). Treat this port as a derived work unless `spec/docs/11-decisions-needed.md` records a different decision. Check every dependency's licence for compatibility.

## Stack

- Electron (current stable), `contextIsolation` on, `nodeIntegration` off, sandboxed renderers, typed preload bridge
- React and TypeScript in strict mode; no `any` without a comment saying why
- Vite build; pnpm workspaces
- Vitest for unit tests, Playwright for end-to-end and screenshot tests, ArduPilot SITL for integration tests

## Repository layout

```
apps/desktop/          Electron main, preload, packaging
packages/core/         MAVLink codec, link manager interfaces, vehicle state, params, missions, logs. No Electron or DOM imports.
packages/transports/   Node transports: serial, TCP, UDP, WebSocket, BLE, WinUSB, file
packages/services/     Main-process services: video, SITL, firmware, tile cache, elevation, HTTP server, updater
packages/ui/           React components, screens, design tokens
packages/i18n/         Strings converted from Titan Planner's .resx files
tools/                 Code generators (MAVLink, parameter metadata, resx to JSON)
spec/                  This package
docs/adr/              Architecture decision records
```

`packages/core` must run in Node, in a browser and in a web worker. That is what keeps a later tablet build possible.

## Working method

- Work one phase of `spec/docs/10-plan.md` at a time. Do not start a phase before the previous one's exit criteria pass.
- Before a feature: list the Titan Planner files you read. After: list the tests that prove it and update the parity matrix row.
- Keep commits small and named for the parity ID they advance, for example `P-CONN-04: UDP client link`.
- When the mock and the code disagree about content (a missing button, an extra field), the Titan Planner behaviour wins and the screen gains the control in the mock's style.
- Names in the interface follow Titan Planner's wording (FLY, PLAN, SETUP, CONFIG, Full Parameter List, Write Params, and so on). Do not rename features.

## Commands

Node 22.12 or later, and pnpm through corepack (`corepack pnpm install` first).

| Command | What it does |
|---|---|
| `corepack pnpm dev` | The app from source, reloading the interface as it changes |
| `corepack pnpm build` | Builds main, preload, link process and renderer into `apps/desktop/dist` |
| `corepack pnpm package` | Installers for this machine's system in `apps/desktop/release`; or name the systems: `package mac win linux` |
| `corepack pnpm check` | Types, lint and unit tests |
| `corepack pnpm test` | Unit tests |
| `corepack pnpm test:sitl` | The link host and services against ArduPilot's simulator |
| `corepack pnpm test:e2e [tests/<file>]` | The real app, driven by Playwright; `*.sitl.spec.ts` fly a simulated vehicle |
