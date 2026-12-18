# 00. Overview

## What we are building

**Titan Planner Next** is Titan Planner rebuilt as an Electron application in React and TypeScript.

Titan Planner today is a fork of ArduPilot Mission Planner: C#, .NET Framework 4.7.2, WinForms, built on Windows with Visual Studio 2022 (`AGENTS.md`). It is used to configure, plan for, fly and review ArduPilot vehicles, and the fork has added a large amount on top of upstream: a redrawn HUD, a streaming 3D map, a mode selector and vehicle state bar, swarm tools, offline map packs, the Long Range Hooligans dashboard, rebuilt Setup and Config pages, and more. `reference/TP_CHANGES.md` is the fork's own list.

The port is a **full rewrite**, not a fork of the C# code. The C# code is the reference for behaviour.

## Goals

1. **Feature parity with Titan Planner at commit `8beccac`.** No regressions. See `07-parity-matrix.md`.
2. **Every connection type works.** See `03-connections.md`.
3. **Every video input works.** See `04-video.md`.
4. **The redesigned interface**, in dark and light themes, as drawn in `design/`.
5. **One codebase for Windows, macOS and Linux.** The vehicle core has no Electron dependency so it can later run in a browser or a tablet shell.
6. **Operator-grade quality.** The users include military operators. Clean, tight, readable, fast, predictable. Nothing decorative.

## Non-goals

- Changing what features are called or where an experienced user expects to find them. The redesign is *familiar in function*: FLY (Titan Planner's DATA), PLAN, SETUP, CONFIG, SITL (Titan Planner's SIMULATION) and HELP keep their contents and their order.
- New flight features beyond those listed under "Additions" below.
- A widget-based dashboard or a master alarm system. Both were considered and rejected.
- Supporting autopilots Titan Planner does not support.
- An Android build in this project. Electron does not target Android; see `08-platform-and-packaging.md` for how the core is kept ready for one.

## Additions the redesign makes

These are the only intended differences in function. Everything else is the same feature in a new skin.

| Addition | Where | Mock |
|---|---|---|
| Connection panel: one chip in the top bar opens a docked panel listing vehicles and links, in place of the port, baud and system-ID drop-downs | Top bar, all screens | `ConnOpen`, `ConnNone` |
| Search everything (Ctrl+K): parameters, screens, actions, settings | Top bar | `Search` |
| Per-item unit switch on Dashboard items (small drop-down on each tile) | FLY, Dashboard | `Main` |
| Light theme for sunlight, switched from the left rail | Everywhere | every `-Light` board |
| Responsive layout from 800 px to 1920 px and wider | Everywhere | `Size*` boards |
| Any tab or pane pops out to its own window on any monitor (TP pops out the HUD and the Quick tab) | FLY, tools | `Win*` boards |
| Control Surfaces wizard: a diagram of which surface should move which way for each stick and attitude input | SETUP | `SetupSurfaces`, `SetupSurfacesTilt` |
| Flight summary on disarm, in the new style (Titan Planner has the summary; the layout is new) | FLY | `Summary` |

If a mock shows something Titan Planner does not have and it is not in this table, treat it as sample decoration, not a requirement, and ask.

## Constraints

- **Language and runtime:** TypeScript everywhere. No C# service, no .NET runtime. Native code only where the platform forces it (see `08`), and then behind a TypeScript interface.
- **Licence:** Titan Planner is GPL v3. See `11-decisions-needed.md`, D-01.
- **Offline first:** the app must be fully usable with no internet: cached maps, cached elevation, cached parameter metadata, bundled firmware manifest fallback. Air-gapped use is a stated purpose of Titan Planner's Offline Maps.
- **Safety:** this software commands aircraft. A wrong or duplicated command can cause damage or injury. See rule 7 in `CLAUDE.md`.

## Who uses it

| User | What they need most |
|---|---|
| Pilot or operator in the field | FLY: a HUD and map they can read in sunlight, modes and actions one press away, warnings they cannot miss |
| Mission planner | PLAN: fast editing, terrain awareness, surveys, fences, rally points, offline maps |
| Integrator or technician | SETUP and CONFIG: every calibration and hardware page, firmware, the full parameter list, serial and CAN tools |
| Flight test engineer | Logs, graphs, the Long Range Hooligans dashboard, Performance Prediction comparison, scripting |
| Developer | SIMULATION, MAVLink Inspector, plugins |

## Glossary

| Term | Meaning |
|---|---|
| TP | Titan Planner, the C# reference implementation at `../TitanPlanner` |
| MP | Mission Planner, TP's upstream |
| TP source | A path inside the TP clone |
| Mock, board | One artboard in `design/mocks/`, named as in `design/mocks/INDEX.md` |
| Link | One transport carrying MAVLink (a serial port, a UDP socket, and so on) |
| Vehicle | One MAVLink system on a link, identified by system ID and component ID |
| Link host | The process that owns all links and vehicle state (see `01-architecture.md`) |
| Parity item | One row of `07-parity-matrix.md` |
| SITL | ArduPilot's software-in-the-loop simulator |
| Tlog | Telemetry log: timestamped raw MAVLink, TP's `.tlog` format |
| Dataflash log | The autopilot's onboard log, `.bin` or `.log` |
| LRH | Long Range Hooligans dashboard |
| PPS | Performance Prediction Software export, used by the LRH dashboard |
| CoT | Cursor on Target, the TAK situational-awareness message format |
