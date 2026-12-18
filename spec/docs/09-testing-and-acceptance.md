# 09. Testing and acceptance

"No regressions" is only true if it is measured. This is how.

## Layers

| Layer | Tool | Runs | Covers |
|---|---|---|---|
| Unit (U) | Vitest | every commit | Codec, parsers, geometry, units, generators, file formats, state derivations, component logic |
| Ported TP tests | Vitest | every commit | `MissionPlannerTests/` (folders `ArduPilot`, `Controls`, `GCSViews`, `Mavlink`, `Sitl`, `Utilities`). Port every test whose subject is ported. Keep the test names so coverage can be compared. |
| Oracle comparison | Vitest + a C# harness | every commit for a small set; nightly for the full set | The same input through TP's library and through `core`; outputs compared |
| SITL integration (S) | Vitest + ArduPilot SITL | every merge; full matrix nightly | Link, parameters, missions, commands, setup pages, swarm |
| End to end (E) | Playwright driving the packaged Electron app | every merge on Linux; nightly on Windows and macOS | Screens, windows, shortcuts, files, video test sources |
| Visual (V) | Playwright screenshots | every merge | Every screen and component in both themes at 1440 × 900, plus FLY at 1920, 1366, 1024 and 800 wide |
| Hardware (H) | Written checklist | every release candidate | Real boards, radios, cameras, controllers |
| Manual (M) | Written check with recorded result | every release candidate | Things with no practical automation |

## The oracle

TP's non-UI code builds as a .NET Standard 2.0 library (`MissionPlannerLib.csproj`, see `reference/TP_AGENTS.md`). Build a small console program on it, in `tools/tp-oracle/`, used only by tests and never shipped:

- `replay <tlog>`: feeds a tlog through TP's `MAVLinkInterface` and `CurrentState`, and writes every public `CurrentState` field as JSON at fixed timestamps.
- `mission <file>`: loads a mission, fence or rally file and writes TP's parsed items, its distance and gradient columns, and the generated map geometry.
- `grid <polygon> <settings>`: runs the survey grid generator.
- `autoland <inputs>`: runs the autoland generator.
- `params <file>`: parses a parameter file; `meta <name>`: dumps metadata.
- `dflog <file>`: parses a dataflash log and writes selected fields; `fft <file>`: writes FFT output.
- `nmea <tlog>`, `cot <tlog>`: writes the bytes TP's outputs would send.

The TypeScript tests run the same inputs and compare within stated tolerances. This turns "does it behave like TP" into an automated check for the numeric heart of the application. Generate the expected outputs once on a Windows runner and commit them, so other runners do not need .NET.

**Reference data** (`testdata/`): tlogs and dataflash logs for Plane, QuadPlane, Copter, Rover, Sub and Heli, including dual GPS, dual battery, a long flight, a lossy link and a multi-vehicle log; mission, fence, rally, polygon, parameter and `.mappack` files written by TP. Titan Dynamics should supply real flight logs (D-16).

## SITL in CI

- Use the ArduPilot SITL binaries TP downloads, pinned by version, for Plane, Copter, Rover, Sub, Heli, QuadPlane and Tracker.
- A helper starts SITL at a location, optionally several on one link, optionally with simulated peripherals (camera, gimbal, DroneCAN node, ADS-B traffic).
- A link impairment proxy adds loss, delay, reordering and duplication. Parameter and mission transfer tests run clean and impaired.
- Standard scenario every transport must pass: connect, download parameters, write one, upload a mission, arm, take off, fly it, land, disarm, download the log, disconnect.

## Visual tests

- Baselines come from the built components, reviewed against `design/mocks/png/`. The mocks are the target; they are not pixel baselines, because fonts and anti-aliasing differ.
- A reviewer compares each new screen with its mock side by side before the baseline is accepted. Differences are either fixed or written down with a reason.
- Both themes, always.

## Performance budgets

Proposed; confirm on the reference laptop Titan Dynamics names (D-16).

| Measure | Budget |
|---|---|
| Cold start to usable FLY screen | under 3 s |
| HUD frame rate with a 50 Hz attitude stream | 60 frames per second, no dropped frames over 60 s |
| Attitude packet arrival to pixels | under 50 ms |
| 2D map pan and zoom with a 500-waypoint mission and 50 ADS-B targets | 60 frames per second |
| 3D map | no worse than TP on the same machine and route |
| Full Parameter List open, 1,400 parameters | under 200 ms; search keystroke under 16 ms |
| Parameter download over 57600 baud serial | no slower than TP |
| Open a 1 GB dataflash log to first graph | no slower than TP |
| Video, 1080p30 H.264 over RTSP | latency and CPU no worse than TP |
| Memory after 4 hours connected with video and 3D map | stable; no growth over the last 3 hours |
| Idle CPU, connected, no video, 3D map hidden | under 5% of one core |

TP_CHANGES "Reliability, Performance & Threading" lists what the fork tuned; each is a behaviour to keep.

## Long-run and failure tests

- 8 hours connected to SITL flying a looping mission: Messages keeps updating, EKF window keeps working, tlog intact, memory stable.
- Kill and restart each process (link host, services, video) while flying: the app recovers and says what happened.
- Pull the serial cable; drop the network; resume. Sleep and wake the laptop.
- Corrupt and truncated files of every supported type: an error message, never a crash.
- Two instances at once behave as TP does.

## Hardware checklist (each release candidate, each OS where it applies)

- Flight controllers over USB: a Cube, a Pixhawk 6-series, a Holybro board, a Matek board, an H7 board in DFU. Auto-connect, firmware flash (stable, beta, custom file), bootloader update.
- Telemetry radios: SiK or RFD900 pair (connect, configure both ends, RSSI), an ELRS transmitter over USB (connect and disconnect without resetting it), an ELRS backpack over Wi-Fi (UDP), a Bluetooth module, a HereLink.
- CAN: a DroneCAN GPS and ESC through the flight controller and through an SLCAN adapter.
- Video: HereLink stream, an IP camera over RTSP, an analogue capture dongle, a UVC webcam, a MAVLink camera with gimbal.
- Controllers: an Xbox-style pad and a hall-effect joystick; window unfocused.
- RTK base over serial and NTRIP.
- Antenna tracker, if Titan Dynamics uses one.
- Speech on each OS.
- An offline laptop: install from media, import a `.mappack`, plan, fly SITL, review a log.

## Acceptance

A phase is accepted when:

1. Every parity row assigned to it is `done` with its proof, or `blocked` on a decision recorded in `11`.
2. CI is green on all three operating systems.
3. Visual review against the mocks is signed off for its screens, both themes.
4. The performance budgets that apply are met.
5. No open defect that could send a wrong command, lose a log, or misreport vehicle state.

The project is accepted when all phases are, the hardware checklist passes on all three operating systems, and a Titan Dynamics pilot has flown real aircraft of each type Titan Dynamics operates (fixed wing, VTOL, multirotor) with it, side by side with TP, and signs off that nothing is missing.
