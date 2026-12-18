# 10. Build plan

Twelve phases. Each lists what is built, which parity rows it closes and what must be true to leave it. No dates: the order and the exit criteria are the plan.

Two principles shape the order:

1. **The riskiest unknowns first.** Video transport, native modules, the 3D engine and the oracle are proven in Phase 0 before anything depends on them.
2. **A flyable slice early.** After Phase 2 the app can connect to a real vehicle and fly it. Everything after adds breadth. Titan Dynamics pilots can start using it beside TP from then on and report what is missing.

```
0 Foundations and spikes
1 Vehicle core and links
2 Shell and FLY
3 PLAN and maps offline            ┐
4 CONFIG, parameters, SITL screen  ├ can run in parallel after Phase 2
5 SETUP and firmware               ┘
6 Video
7 3D map
8 Logs and analysis
9 Tools, outputs, swarm, LRH, joystick, ADS-B
10 Plugins, scripting, languages, installers, updater
11 Hardening and parity sign-off
```

---

## Phase 0. Foundations and spikes

**Build**

- Repository, workspaces, lint rules (including "no Node or Electron imports in `core`"), strict TypeScript, CI on Windows, macOS and Linux, packaging skeleton that produces an installable app on each.
- Electron shell: main, sandboxed renderer, typed preload, link host and services as utility processes, a `MessagePort` state channel carrying a fake attitude stream to a placeholder HUD at 60 frames per second.
- Design tokens, fonts and the first components (`Button`, `Field`, `Chip`, `Tabs`, `Menu`, `Window`, `Table`) with stories in both themes; visual test rig.
- `tools/mavgen` producing the TypeScript codec from TP's XML; the definition-equality test against `Mavlink.cs`.
- `tools/tp-oracle` building on a Windows runner; first reference outputs committed.
- SITL helper for CI.
- `tools/resx-to-json`.

**Spikes, each ending in an ADR**

| Spike | Question | Pass mark |
|---|---|---|
| S1 Video | GStreamer bound from Node, raw frames to the renderer | `04-video.md`, Phase 0 spike |
| S2 Serial and USB | Chosen libraries build for Electron on all three OSes; ELRS no-reset ordering works | Real board and real ELRS transmitter |
| S3 3D engine | three.js port of Map3D versus CesiumJS (D-06) | A terrain patch with TP's imagery cache and SRTM, vehicle model, 60 fps |
| S4 2D map | Map library with custom protocol tile sources and offline cache | Every TP provider type renders; works offline |
| S5 BLE and joystick | D-10 options | One working path per OS |
| S6 Scripting | Pyodide with a shim of TP's script API (D-04) | TP's sample scripts run |
| S7 Pop-outs | Same-origin child windows sharing stores | HUD popped out at 60 fps on a second monitor |

**Exit:** CI green on three OSes; an installable app that shows the shell and a moving placeholder HUD fed from the link host; all spikes decided; D-01, D-02, D-03, D-04, D-06, D-08 answered.

---

## Phase 1. Vehicle core and links

**Build:** `packages/core` (codec, signing, link interface, vehicle registry, `VehicleState`, modes, commands, parameters by list and MAVFTP, status text, tlog writing and replay) and `packages/transports` (serial, TCP, UDP listen, UDP client, WebSocket, file). No interface beyond a developer panel.

**Closes:** P-CORE-01 to 09, 12, 13, 17; P-CONN-01, 03 to 06, 13, 16, 17.

**Exit:** the standard SITL scenario passes over TCP, UDP, WebSocket and a virtual serial pair, clean and impaired, for Plane, Copter, Rover and Sub. State replay matches the oracle for the reference tlogs. Our tlogs open in TP.

---

## Phase 2. Shell and FLY

**Build:** rail, top bar (arm state, mode selector with pins, GPS, joystick chip placeholder, search button, connection chip), Connection panel, connect and progress windows, themes, responsive shell, pop-outs, toasts and dialogs, shortcuts. FLY: HUD (all elements in `06`), Dashboard with unit switches and editing, Actions, Messages, Status, Inspector, EKF, Vibration and Link Stats windows, 2D map with vehicle, mission display, track, floating controls, right-click commands, Fly To Here, tlog playback controls. Serial ESP32-safe handling, AUTO, USB and network auto-connect, command-line connect, Ctrl+T.

**Closes:** P-SHELL (except languages, speech, search), P-HUD (except plugin drawing), P-FLY rows marked 2, P-MAP rows marked 2, P-CONN-02, 07, 11, 12, 14, 15, P-CORE-10, 18.

**Exit:** a pilot flies a SITL mission and a real aircraft from the app. Visual sign-off of `Main`, `FlyMenu`, `FlyActions2`, `FlyTo`, `Caution`, `Connect`, `ConnOpen`, `ConnNone`, `FlyStatus`, `WinStatus`, `WinMenus`, `Colour` and the `Size*` boards in both themes. HUD and map budgets met.

---

## Phase 3. PLAN and offline maps

**Build:** everything in `06`, section 2: table, files, undo and redo, mission, fence, rally, home, generators, autoland, polygons, terrain profile, survey grid, POIs, elevation service, mission drawn as flown, Offline Maps and `.mappack`, Geotag Photos.

**Closes:** P-PLAN, P-OFF, P-CORE-11, P-MAP rows marked 3.

**Exit:** every bullet of TP_CHANGES "Mission Planning" and "Offline Maps" has a passing test. Generators, grid and autoland outputs equal the oracle. Files written by TP load; files we write load in TP. The app plans with the network disabled.

---

## Phase 4. CONFIG, parameters and the SITL screen

**Build:** Full Parameter List, compare and load dialogs, Standard and Advanced Params, tuning pages for each vehicle (also FLY's Tuning and Params tabs), GeoFence, Onboard OSD, MAVFtp, Planner settings with profiles, Search everything, the SITL screen and service.

**Closes:** P-CFG, P-SIM-01 to 03, P-CORE-14, 16, P-SHELL-07, P-FLY rows marked 4.

**Exit:** every setting in `ConfigPlanner.cs` and `ConfigPlannerAdv.cs` exists, persists and takes effect. Parameter write, load, save and compare proven on SITL. Visual sign-off of `Params`, `Tuning`, `Planner`, `Sitl`, `Search`, `WinCompare` and the `Cfg*` boards.

---

## Phase 5. SETUP and firmware

**Build:** every page in `06`, section 3, including the new Control Surfaces check; firmware manifest, board detection and all upload protocols; RTK and NTRIP; SiK and RFD tools; DroneCAN and SLCAN; terminal and REPL; secure boot tools; Web Tools.

**Closes:** P-SETUP, P-OUT-08, 12, 13.

**Exit:** each page proven on SITL where SITL supports it and on hardware where it does not. Firmware flashed to every board family on every OS. The rule "opening a page writes nothing" is tested for every page by asserting zero outgoing `PARAM_SET` and command messages on open.

---

## Phase 6. Video

**Build:** `04-video.md` in full.

**Closes:** P-VID-01 to 13, 20 to 24, P-CORE-15.

**Exit:** all automated video tests pass on three OSes; the video hardware checklist passes; latency and CPU budgets met.

---

## Phase 7. 3D map

**Build:** the engine chosen in S3, to TP_CHANGES "3D Map (Map3D)".

**Closes:** P-3D, P-VID-26.

**Exit:** every bullet of that section has a test or a recorded visual check; performance no worse than TP on the same machine and route; works offline from a `.mappack`.

---

## Phase 8. Logs and analysis

**Build:** readers, Log Browse, Log Index, download, tlog tools, auto analysis, FFT, spectrogram, MATLAB export, anonymise.

**Closes:** P-LOG.

**Exit:** reader and FFT outputs equal the oracle; a 1 GB log opens within budget; ported index tests pass.

---

## Phase 9. Tools, outputs, swarm, LRH, joystick, ADS-B

**Build:** the Tools window with every tool, small link windows (Mirror, NMEA, CoT, microdrones, Follow Me, Moving Base, Support Proxy), built-in HTTP server, ADS-B, no-fly zones and TFRs, propagation, Swarm tab and Stacked Orbit, formation tools, LRH dashboard with Bingo and PPS, joystick, speech, Warning Manager, PreFlight, Gauges, Transponder, Multi Plot, flight summary, antenna tracker, Remote ID, BLE and WinUSB links, zero-configuration discovery, SSH.

**Closes:** P-TOOL, P-OUT (rest), P-SWARM, P-LRH, P-JOY, P-CONN-08 to 10, 18 to 20, P-FLY and P-MAP rows marked 9, P-SIM-04, P-VID-25.

**Exit:** each tool opens and works; output bytes equal the oracle; swarm proven with three SITL planes; LRH numbers equal the ported tests.

---

## Phase 10. Plugins, scripting, languages, installers, updater

**Build:** plugin host and manager, bundled plugins ported, scripting, all languages wired, installers with drivers, updater and channels, first-run import from TP, usage statistics per D-09.

**Closes:** P-PLG, P-SYS, P-SHELL-19, remaining plugin-dependent rows.

**Exit:** install, import from TP, update and uninstall proven on three OSes, online and offline.

---

## Phase 11. Hardening and parity sign-off

**Do**

- **Menu-by-menu audit.** Walk every form in TP (`*.Designer.cs` lists every control and menu item) and tick each against the new app. This catches what the matrix missed. Script the extraction of control and menu names from the designer files to produce the checklist.
- Every P-FIX and P-UP line has a passing test.
- Long-run, failure and performance tests from `09`.
- Full hardware checklist on three OSes.
- Accessibility pass: keyboard reachability, focus order, contrast in both themes.
- Side-by-side flights with TP.

**Exit:** the acceptance criteria in `09`.

---

## Working with Claude Code

- One phase per work stream; inside a phase, one parity area at a time.
- Start each area with: *"Read the TP sources listed for P-XXX in spec/docs/07-parity-matrix.md and the matching section of spec/reference/TP_CHANGES.md. Write docs/parity/<area>.md listing every behaviour you found as a checklist with source line references. Stop for review."* Review that list before any code is written. It is where missed behaviour is cheapest to catch.
- Then: *"Implement <area> to that checklist. Port the TP tests for it. Add the proofs named in the matrix. Update the matrix status."*
- For interface work, always attach the mock: *"Match spec/design/mocks/html/<Board>.html and <Board>-Light.html. Open them, read the CSS, use the tokens."*
- Keep `../TitanPlanner` read-only and at the reference commit. When TP moves on, diff `CHANGES.md` between commits and add rows.
- Large C# files (`MAVLinkInterface.cs`, `CurrentState.cs`, `FlightData.cs`, `FlightPlanner.cs`, `MainV2.cs`, `HUD.cs`) will not fit in context at once. Port them region by region and keep a porting ledger (`docs/parity/ledger/<file>.md`) recording which line ranges are done.
- Do not let an agent mark its own parity rows done without the proof running in CI.
