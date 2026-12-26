# FLY: Actions, Inspector, Logs, and the status windows

Titan Planner (TP) files are under its root; `FlightData.cs` is `GCSViews/FlightData.cs`. Ours are under `packages/ui/src`. Tests: `packages/ui/test/{actions,inspector,tlogs,windows}.test.ts`, `apps/desktop/test/resume-mission.sitl.test.ts` (copter SITL through the link host) and `apps/desktop/tests/actions.sitl.spec.ts` (the app with a copter SITL). "Looked at" is a headless browser with a made-up vehicle, the calls it made read back; it is not repeated by CI.

## Actions (P-FLY-06, P-FLY-07)

| TP | Ours | Proof |
|---|---|---|
| Arm/Disarm, "Are you sure you want to Disarm" (`BUT_ARM_Click`) | `fly/actions/cards.tsx` Flight, through `shell/commands.ts` | actions.sitl.spec (arm) |
| Auto, Loiter, RTL, Set Mode | `cards.tsx` Quick, Modes | actions.sitl.spec (Loiter); rest looked at |
| The Basic layout's tab with three buttons (`tabActionsSimple`) | `index.tsx`, by `displayAdvActionsTab` | looked at |
| In as many columns as fit (`FlightDataActions.cs`): four cards across from 1160 px, read as the two rows were, with the servos under the first two and the relays and the aux functions under one each; two across below that | `actions.css`, a container's width | measured in the app at 2700 px: Flight, Mission, Speed and Altitude, More at 310 each |
| Its buttons in the accent, as TP's theme has every button there; one that is on or off (a mode, Alt AMSL) only while it is on; what warns in red on the plain ground. "Command accepted" for a vehicle's yes | `cards.tsx` Do, `actions.ts` answerText | looked at |
| Do Action: the list, what each sends, what it asks (`BUTactiondo_Click`) | `actions.ts`, `run.ts` | actions.test, each entry; not on a vehicle |
| Set Waypoint, Restart | `cards.tsx` Mission | looked at |
| Abort Landing, shown for a plane | `cards.tsx`, `actions.ts` shownFor | actions.test; looked at |
| Resume Mission (`BUT_resumemis_Click`) | `resume.ts`, `ResumeMission.tsx` | actions.test; resume-mission.sitl.test |
| Set Speed, Altitude, Loiter Radius: start values, limits, units | `cards.tsx` Changes, `actions.ts` | actions.test; actions.sitl.spec (a copter climbs; speed accepted) |
| Why a speed was refused: the mode, or a plane's limits; Alt AMSL stays on and follows home (`FlightData.cs` SpeedRefused, ShowAltAmsl, TP `43e057b72`) | `actions.ts`, `alt-amsl.ts` | actions.test; Alt AMSL on a vehicle not proven |
| Set Mount: MNT_MODE, else DO_MOUNT_CONTROL | `cards.tsx` More | looked at (the command); MNT_MODE not proven |
| Clear Track, Reboot with its question | `cards.tsx` More | actions.sitl.spec (a reboot refused in the air) |
| Servos 5 to 16, names, PWM (`Controls/ServoOptions.cs`) | `outputs.tsx`, `output-steps.ts` | actions.test; actions.sitl.spec (servo 9) |
| Relays (`Controls/RelayOptions.cs`), aux functions (DO_AUX_FUNCTION) | `outputs.tsx`, `output-steps.ts` | actions.test; looked at |

## Inspector (P-FLY-11)

| TP | Ours | Proof |
|---|---|---|
| Vehicles, components, messages, rates, fields (`Controls/MAVLinkInspector*.cs`) | `fly/inspector/index.tsx`, `fields.ts` | inspector.test (`MAVLinkFieldsTests` ported); looked at |
| Graph: smoothing, best fit, derivative, points, CSV, pop out | `FieldGraph.tsx`, `graph.ts`, `series-analysis.ts`, `Plot.tsx` | inspector.test (`SeriesAnalysisTests` ported); looked at |
| As a window | `windows/inspector.tsx` | looked at |

## Windows (P-FLY-21, P-FLY-22)

| TP | Ours | Proof |
|---|---|---|
| EKF Status, limits 0.5 and 0.8, a light for each estimate and its faults (`Controls/EKFStatus.cs`, TP `43e057b72`) | `windows/ekf.tsx`, `thresholds.ts` | windows.test; looked at |
| Vibration, limits 30 and 60 (`Controls/Vibration.cs`) | `windows/vibration.tsx`, `thresholds.ts` | windows.test; looked at |
| Prearm status (`Controls/PrearmStatus.cs`) | `windows/prearm.tsx` | windows.test; looked at |
| Link Stats as TP's at `eb0ba7f0d` (`Controls/ConnectionStats.cs` BuildPage): Download and Upload cards, 3 to 2, over the graph; five times a second; each line's least, most and mean in view; in the page, with a button that moves it to a window of its own (F-61) | `windows/linkstats.tsx`, `link-stats.ts` | windows.test "Link Stats"; looked at with a made-up vehicle; `link-tools.sitl.spec.ts`, which does not run on this computer |
| Not TP's: a radio's own report, `MLRS_RADIO_LINK_STATS` and `_INFORMATION` (TitanLRS `src/tx_mavlink.cpp`), as dashboard tiles and in Status (F-92) | `core/src/state/handlers.ts`, `core/src/dashboard/values.ts` | handlers.test, dashboard.test, `fly-screen.spec.ts` with a made-up vehicle, `sitl-screen.sitl.spec.ts` with a simulated radio; not with a radio |

The long-run test P-FLY-21 asks for has not been made.

## Telemetry logs (P-FLY-23)

| TP | Ours | Proof |
|---|---|---|
| The list in groups (`Utilities/TelemetryLogIndex.cs`) | `fly/tlogs/log-index.ts` | tlogs.test (`TelemetryLogIndexTests` ported) |
| Open, play, pause, seek, speed, + and - (`FlightData.cs`, `Controls/Logs/TelemetryLogs.cs`) | `index.tsx`, `playback.ts` | actions.sitl.spec (play, pause); speed and seek looked at |
| Off while the vehicle is connected and armed (`PlaybackLocked`) | `playback.ts` usePlaybackLocked | actions.sitl.spec |

## Bugs in TP fixed here

| TP | What is wrong | Ours |
|---|---|---|
| `FlightData.cs:2890` | ADSB_Out_Ident is looked up as a command of that name, then as DO_START_..., and there is neither | sends DO_ADSB_OUT_IDENT |
| `FlightData.cs:2707` | Format_SD_Card formats without asking, and its answer is dropped | asks, and reports the answer |
| `FlightData.cs:1965, 2343, 2629, 2690, 2910` | answers are ignored: abort landing, mount, waypoint, restart, and the scripting, engine, terminate and storage actions | every answer is shown |
| `FlightData.cs:2848` | Toggle_Safety_Switch takes a state not heard yet for "off", and for sysid 0 leaves its button off for good | refuses until the state is known |
| `FlightData.cs:2396` | Loiter does nothing on other firmware, and says nothing | off, with the reason |
| `FlightData.cs:5925` | the speed typed is sent as m/s, whatever the speed unit | shown and converted in the chosen unit |
| `FlightData.cs:5898`, `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs:4637` | Set Altitude does nothing on a copter, which accepts the message and ignores it | a copter in Guided is sent to where it is at the new height; in another mode it says why not, and sends nothing |
| `FlightData.cs:2553` (loop in `BUT_resumemis_Click`) | the height climbed is compared in the display unit with meters | meters |
| `FlightData.cs:2447` | Resume: a waypoint above sea level is used as height above home; DO_JUMP keeps its old number though the waypoints moved; a resume point without a height takes off to 0; arming and takeoff are sent again every second; a climb over 40 s is a failure | heights above home, jumps numbered again, refused before anything is written, each step sent once, 40 s without climbing |
| `Controls/ServoOptions.cs:115`, `Controls/RelayOptions.cs:97` | Toggle goes on after a refusal | stops, and says it |
| `Controls/ConnectionStats.cs:310` | quality is not a number until a packet came; byte counts are `int` and overflow at 2 GB | no value until there is one; no overflow |
| `Controls/PrearmStatus.cs` | closes at once when the vehicle is armed, with no reason given | says Armed |

## Different from TP on purpose

- The Prearm window sends nothing when it opens: it shows what the vehicle said of itself in the last 35 s, and Run Checks asks once. TP asks every few seconds for as long as it is open.
- The safety switch goes by DO_SET_MODE, which is answered, without TP's SET_MODE message.
- A toast says when a command was accepted.
- Inspector: a message's readings are kept from when it is opened, not from the connection on.

## Not ported yet

- Off, with the reason in the tooltip, as the link host has no method for it: Message (STATUSTEXT), Alt AMSL; System_Time in Do Action says so when run. `fly/actions/host.ts` is the only place to change.
- Raw Sensors and Joystick: their windows are not built here.
- Inspector: the planner's own traffic (GCS traffic). Link Stats: longest gap, MAVLink 2 and signing. `windows/host.ts`.
- Logs: KML, text and MATLAB conversions, and the DataFlash Logs page.
