# Tools window and the small tools

Titan Planner (TP) files are under its root; the window is `temp.cs` and `temp.Layout.cs`. Ours are under `packages/ui/src`. Tests: `packages/ui/test/tools.test.ts` (tools.test), `packages/outputs/test/passthrough.test.ts`, `apps/desktop/tests/tools.spec.ts` (tools.spec, made-up vehicles), `apps/desktop/test/swarm.sitl.test.ts` (swarm.sitl, ArduPlane).

## The window (P-TOOL-01)

| TP | Ours | Proof |
|---|---|---|
| Ctrl+F (Command+F on a Mac) opens it, or brings it forward with its search selected | `tools/open.ts`, `shell/shortcut-list.ts` | tools.spec |
| Tools by purpose, with a description and a button that says what it does | `tools/list.ts`, `tools/Tools.tsx`; every window with a `tool` in `windows/registry.ts` is listed | tools.test; tools.spec |
| Search: every word in section, name, description or button; "N tools", "x of N"; Escape clears, then closes | same | tools.test; tools.spec |
| Sensors table: enabled, present, health, those present first (`Controls/ControlSensorsStatus.cs`) | `tools/sensors.ts` | tools.test |
| Every tool opens | | tools.spec opens each one and finds no error |

## Tools (P-TOOL-02, 05, 09, 10)

Those that ask and do are in `windows/tools/run.ts`, the windows beside it.

| TP | Ours | Proof |
|---|---|---|
| Reboot Vehicle, with its question | `rebootVehicle` | question: tools.spec. The command is the one of FLY, proven there |
| Toggle Safety Switch | `toggleSafetySwitch`; refuses until the vehicle has said its state | question: tools.spec; on a vehicle: not proven |
| Set QNH (GND_ABS_PRESS, else BARO1_GND_PRESS) | `setQnh`, within 30000 to 120000 Pa | question: tools.spec; the write: not proven |
| Adjust Baro Height: 11.1 Pa a meter, Put back | `BaroHeight.tsx` | opens: tools.spec; the write: not proven |
| Message Intervals: one, all, 0 for the vehicle's own rate | `MessageIntervals.tsx`; ours shows the measured rate too | swarm.sitl sets ATTITUDE to 25 a second, measures it, and puts it back |
| Restore Parameters: what enables first, IDs through 0, what is equal left alone | `restore.ts` | tools.test; on a vehicle: not proven |
| Force Accel, Force Compass Calibration (PREFLIGHT_CALIBRATION, 76) | `run.ts` | question: tools.spec; on a vehicle: not proven |
| Proximity: DISTANCE_SENSOR for 3 s, OBSTACLE_DISTANCE, radius with + and -, size with [ and ] | `proximity-map.ts`, `Proximity.tsx` | tools.test; tools.spec; with a real sensor: not proven |
| Optical Flow Image | opens SETUP > PX4Flow, which shows the same picture once Focus is pressed | opens: tools.spec |
| Clear Custom Imagery, Age Map Data (30 days, the map shown) | `run.ts`, the tile cache's own clearing | question: tools.spec |
| Shapefile to Polygon | `run.ts`; one .poly file where TP wrote one for each shape beside it | reader and writer have their own tests; the two together: not proven |
| GPS Serial Passthrough | `packages/outputs/src/passthrough.ts`, `GpsPassthrough.tsx` | passthrough.test (bytes both ways over TCP, stop, port taken); with a real GPS: not proven |
| Mission Command List (`Controls/MavCommandSelection.cs`), in TP's settings PlannerExtraCommand and PlannerExtraCommandIDs | `mission-commands.ts`, `MissionCommands.tsx` | tools.test; opens: tools.spec |
| Parameter Descriptions | `run.ts`, the service of CONFIG | opens: tools.spec |
| Decode Hex Packet, Decode Packet Bytes | `decode.ts` | tools.test; tools.spec |
| Fetch threads.txt | `fetchThreads`, asks where to save it | question: tools.spec; the file: not proven |
| Struct Speed Test, Gimbal Point Test | `run.ts`, `gimbal.ts` | tools.test (gimbal); tools.spec (runs) |
| Arm and Takeoff, Lock Up Autopilot (asked twice) | `run.ts` | questions: tools.spec; on a vehicle: not proven |

The other tools belong to other documents: firmware, maps, logs, outputs, video.

## Bugs in TP fixed here

- `ExtLibs/ArduPilot/Proximity.cs`: angles from north had the heading added, so obstacles were drawn at twice it; ours subtracts it. It also used `increment` where MAVLink says `increment_f` counts when it is not 0.
- `Controls/ProximityControl.cs`: OBSTACLE_DISTANCE was kept for 0.2 s, which flickers at the rates sensors send; ours keeps it for 1 s.
- `temp.cs` StringToByteArray: an odd number of digits threw; ours says it isn't a whole packet.
- `temp.cs` but_paramrestore_Click: Cancel ended it without a word; ours says what was written by then, and why each failed.
- `temp.cs` gimbal test threw its result away, and the speed test wrote to a console nobody sees; ours show them.
- Optical Flow Image wrote VIDEO_ONLY as it was opened; ours waits for a press.
- GPS Serial Passthrough listened to every computer of the network; ours to this one unless "Other computers may connect" is ticked. Port 500 needs an administrator on macOS and Linux, so there it starts with 5000.
- Arm and Takeoff went on after a step was refused; ours stops and says which.

## Not ported

- Clean Drivers: removes installed Windows drivers through SetupAPI as an administrator. The app installs none; Windows' Device Manager removes old ones.
- Translation Editor: edits TP's .resx files. Ours are the JSON files of `packages/i18n`.
- SITL Stream Combiner: merges TP's separate SITL programs to one port. The SITL screen starts several vehicles on one link with IDs of their own, which is what it was for.
- Download All Firmware: is in `firmware.md`.
