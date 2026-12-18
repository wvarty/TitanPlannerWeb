# Titan Planner Next: plan and spec

A handoff package for building **Titan Planner Next**: a port of Titan Planner (Titan Dynamics' fork of Mission Planner) to an Electron desktop app written in React and TypeScript, with a redesigned interface.

Written 2026-12-17 against `Titan-Dynamics/TitanPlanner`, branch `ui-overhaul`, commit `8beccac209b648728e03e6e9a983f02ecca6bbf0`.

## The brief in four lines

1. **No regressions.** Everything Titan Planner does today must work in the port. The parity matrix is the contract.
2. **Every connection type works** (docs/03) and **every video input works** (docs/04).
3. **The interface is the redesign in `design/`**: familiar in function to Mission Planner and Titan Planner users, new in look.
4. **Electron, React, TypeScript.** No C# backend. Windows, macOS and Linux from one codebase, with the core kept portable for a later tablet build.

## What is in here

| Path | What it is |
|---|---|
| `CLAUDE.md` | Standing rules for the build repository. Copy to the root of the new repo. |
| `docs/00-overview.md` | Goals, non-goals, constraints, glossary |
| `docs/01-architecture.md` | Processes, packages, state, IPC, storage |
| `docs/02-mavlink-and-vehicle-core.md` | MAVLink codec, link handling, vehicle state, parameters, missions, logs |
| `docs/03-connections.md` | Every link type, auto-connect, outputs, and how each is built |
| `docs/04-video.md` | Every video input, the pipeline design, recording, the HUD overlay |
| `docs/05-ui-design-system.md` | Tokens, type, components, layout and scaling rules |
| `docs/06-screens.md` | Screen-by-screen spec, each tied to its mock and its Titan Planner source |
| `docs/07-parity-matrix.md` | Every feature: Titan Planner source, mock, new module, how it is proven |
| `docs/08-platform-and-packaging.md` | Operating systems, native dependencies, installers, updates, data folders |
| `docs/09-testing-and-acceptance.md` | Test layers, SITL in CI, what "done" means |
| `docs/10-plan.md` | Phased build plan with exit criteria |
| `docs/11-decisions-needed.md` | Things only Titan Dynamics can decide, and known risks |
| `design/tokens.json`, `design/tokens.css` | Colour, type, radius and size tokens for both themes |
| `design/README.md` | What the design assets are and how to read a mock |
| `design/icons/`, `design/fonts/` | The icon set as SVG (including the Titan Dynamics mark, joystick and GPS icons); Open Sans |
| `design/mocks/INDEX.md` | The 88 mock boards, what each shows |
| `design/mocks/html/` | Each board as standalone HTML, dark and light. **The source of truth for the look.** |
| `design/mocks/png/` | A screenshot of each board, dark and light |
| `reference/TP_CHANGES.md` | Titan Planner's own feature list (`CHANGES.md`), copied verbatim. **The source of truth for behaviour the fork added.** |
| `reference/TP_AGENTS.md` | Titan Planner's agent notes (`AGENTS.md`), copied verbatim |
| `reference/tp-file-index.txt` | Every file path in the Titan Planner repo at that commit, for looking up sources |

## How to use it with Claude Code

1. Create the new repository. Copy this whole folder into it as `spec/`, and copy `CLAUDE.md` to the repo root.
2. Clone Titan Planner beside it at the commit above, read-only, at `../TitanPlanner`. Every "TP source" path in these docs is relative to that clone.
3. Settle the items in `docs/11-decisions-needed.md` that block Phase 0. The rest can wait until the phase that needs them.
4. Start Claude Code in the new repo with: *"Read CLAUDE.md and spec/README.md, then spec/docs/10-plan.md. Begin Phase 0."*
5. Work one phase at a time. A phase is finished when its exit criteria in `docs/10-plan.md` pass, not when its code is written.

## Reading order for a person

`docs/00`, then `docs/11` (the decisions), then `docs/10` (the plan). Open `design/mocks/html/Main.html` in a browser to see the target.

## What this package does not contain

- Any Titan Planner source code. It cites paths; the clone supplies the code.
- A promise of schedule. The plan orders the work and says how each part is proven; it does not estimate dates.
- Verified claims about third-party libraries. Library choices are recommendations; `CLAUDE.md` requires checking each one's current documentation before adopting it.
