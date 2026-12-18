# Scripts

Rows P-FLY-18, P-PLG-04, P-FIX-43. Read in Titan Planner: `Script.cs`, `GCSViews/FlightData.cs` (the Scripts tab), `Controls/ScriptConsole.cs`, `Scripts/*.py`.

Ours: `packages/core/src/scripts`, `packages/outputs/src/scripts.ts`, `scripts-worker.ts`, `packages/ui/src/fly/scripts`. How it runs: `docs/adr/0012-python-scripts.md`.

- **unit**: `packages/outputs/test/scripts.test.ts` (13), real Python, no vehicle
- **sitl**: `apps/desktop/test/scripts.sitl.test.ts` (14), the real link host and a simulated ArduCopter
- **e2e**: `apps/desktop/tests/scripts.spec.ts` (1), the built app

| What | TP source | Proof |
|---|---|---|
| Select, run, abort, edit, console, redirect output | FlightData.cs, ScriptConsole.cs | e2e, unit |
| Abort ends a busy loop, a sleep and endless printing | `BUT_abort_script_Click` | unit |
| After Abort nothing is sent again: arm, commands, mode, guided, altitude, waypoint, parameters, mission, RC | none | unit: `packages/core/test/scripts/abort.test.ts` (17) |
| `cs` in the chosen units; parameters read and written with the answer; modes; messages | Script.cs | sitl |
| `MAV`: arm, take off, guided, commands, mission, packet handlers | Script.cs, MAVLinkInterface.cs | sitl |
| `Script.Sleep`, `WaitFor`, `SendRC`, speech | Script.cs | sitl, unit |
| Python 2 `print`, files beside the script, UDP | | unit |

## TP's sample scripts

Run as they are on the simulator: example1, example3, example4 wp, example5 inject data, example8 - speech, rc, rc - heli, cubeorange, TAKEOFF, PARACHUTE LANDING APPROACH, wipe. One still running after 15 seconds is aborted, and none may end with an error. Their effect on the flight is not judged, except for example3 and example4 wp. Run without a vehicle: example7, debugenv.

- **example3** has to run in the air. It takes the square root of `cs.alt`. On the ground that can be a few centimeters below zero. Python 3 makes a complex number of it and the script stops at `math.fabs`. TP runs IronPython 3.4, which should do the same; that was not tried. The test compares `cs.alt` with the vehicle's own message, and then runs the script in flight.
- **example2** names stand-in parameters, and the test gives it a real one. **example10** asks for `STATUSTEXT_LONG`, which TP does not have either, and the test leaves that line out.
- **Not proven**: example6, example9 - sitl, datetime.
- **Does not run**: ui.py, which opens Windows Forms windows.

**`Script.SendRC` is not taken back by Abort**, as in TP: the last override stays until the vehicle lets it go by itself, which ArduPilot does after `RC_OVERRIDE_TIME`.

## Not ported

- .NET: Windows Forms, and any assembly a script loads itself. D-04 says why.
- Packages from PyPI. Only Python's own library is there.

## Bugs in TP fixed here

| TP | Here |
|---|---|
| GCSViews/FlightData.cs 1945: aborting when no script runs crashes (P-FIX-43), and a busy loop may go on | nothing happens when none runs; abort always ends the script |
| GCSViews/FlightData.cs 2163: Edit opens the .py with the system's program, which can run it, and hides errors | an editor in the app |
