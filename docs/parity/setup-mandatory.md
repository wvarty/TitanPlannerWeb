# SETUP, Mandatory Hardware

Rows P-SETUP-03 to 17, 31 and 34, and P-FIX-02, 15, 16, 17, 19, 38 and 45 and P-UP-25 of the matrix. Read in Titan Planner: `GCSViews/InitialSetup.cs` and the pages named below, each with its Layout and Designer file, in `GCSViews/ConfigurationView`.

Proofs, by their short names here:

- **unit**: `packages/core/test/setup/*.test.ts` (`device-id`, `motor-frame`, `fixed-wing-motors`, `servo-row`, `calibration`, `initial-tune`, `host`, `pages`)
- **sitl**: `apps/desktop/test/setup.sitl.test.ts`, the real link host against ArduCopter, ArduPlane and the heli build
- **e2e**: `apps/desktop/tests/setup-mandatory.spec.ts`, the built app with the fake vehicles

| Page | TP source | What it does | Proof |
|---|---|---|---|
| all | InitialSetup.cs | TP's order and conditions | e2e: each page of a quad and a plane opens. Conditions of older firmware not proven |
| all | | Opening a page, or leaving it, writes nothing and sends no command | e2e: `opening every page writes nothing and sends no command`, quad and plane |
| Heli Setup | ConfigTradHeli4.cs | Swashplate, collective, rotor speed, governor, throttle curve and tail; manual servo modes | sitl: the parameters are there and are taken. Never seen with a heli on screen |
| Frame Type | ConfigFrameClassType.cs | Class and type as drawings; restart asked for | unit `motor-frame`; e2e; sitl: a quad becomes a hexa |
| Frame Type, older | ConfigFrameType.cs | FRAME alone | unit. Not proven on a vehicle: no firmware that old to run |
| Accel Calibration | ConfigAccelerometerCalibration.cs | Six positions by the vehicle's own order, level, simple | unit `calibration`, `host`; e2e; sitl: all six positions turned to by the simulator, and the offset found is the one simulated; level; simple |
| Compass | ConfigHWCompass2.cs | List, order, use, orientation, missing compasses, onboard calibration with Accept and Cancel, fitness, large vehicle | unit `calibration`, `pages`; sitl: cancel, then a calibration that ends in saved offsets while the simulator turns; large vehicle. Reordering only by unit tests |
| Compass, older | ConfigHWCompass.cs, MagCalib.cs | Quick setup, live calibration on this computer, learning in flight | unit `calibration`, `host` (the fits, with simulated samples). Live calibration not proven on a vehicle |
| Radio Calibration | ConfigRadioInput.cs | Three steps, sixteen channels, reverse, Spektrum bind, elevons | unit `pages`; e2e: starting and leaving; setup-pages.sitl.spec: from start to Save, with the simulator's RC input. Bind not proven |
| Motor Setup | ConfigMotorTest.cs | Spin, Identify, Spin All, One by One, outputs swapped to match | unit `host`, `motor-frame`; e2e; sitl: only the motor asked for turns, for its time, and Stop ends it early |
| Motor Setup, fixed wing | ConfigFixedWingMotorTest.cs | Borrows the output, drives it, sets it back | unit `fixed-wing-motors`, `host`; e2e: switch, warning, Esc; sitl: driven, stopped, function back. The page's Left and Right answers only by unit tests |
| Motor Setup, Reverse | MotorReversal.cs, ConfigMotorTest*.cs, ConfigFixedWingMotorTest.cs (TP `43e057b72`) | A tick for each motor, on DShot outputs: the ESC type and reverse mask, a restart asked for; refused with the reason elsewhere | unit `motor-reversal` (TP's tests); e2e: a quad's motor, a plane's refused. Not proven on an ESC |
| Servo Output | ConfigRadioOutput.cs | Function, reverse, range, Equidistant, test of an output | unit `servo-row`; e2e; sitl: `Max` reaches the output's most, function back |
| Control Surfaces | none: 06-screens.md | Each stick and tilt asked about, output reversed by a press | unit `pages`; seen on screen; sitl: SERVO1_REVERSED is taken. setup-pages.sitl.spec: the whole check with ailerons, elevons and a V-tail |
| Serial Ports | ConfigSerial.cs | Speed, protocol, flow control, options, the rules for a protocol, names of the ports | unit `pages`; e2e; sitl: writes and `@SYS/uarts.txt`. Port names on a real board not proven |
| ESC Calibration | ConfigESCCalibration.cs | ESC_CALIBRATION 3, MOT_PWM and spin settings | unit. Not proven on ESCs |
| Battery Monitor | ConfigBatteryMonitoring.cs, ConfigBatteryMonitoring2.cs | A card a battery, sensors, boards, calibration from a measurement | unit `pages`; seen on screen; sitl: module, pins and monitor are taken. Calibration against a real battery not proven |
| Flight Modes | ConfigFlightModes.cs | Six positions, Simple and Super Simple, mode channel, aux functions with an own list | unit `pages`; e2e; sitl. PX4 not proven |
| FailSafe | ConfigFailSafe.cs | Battery, radio and ground station as sentences, what will happen, live channels | unit `pages`; seen on screen; sitl: values are taken and read as what happens |
| Initial Tune Params | ConfigInitialParams.cs | TP's formulas; values compared first, then those ticked are written | unit `initial-tune`; e2e; sitl: every value taken. Copter 4 has no ACRO_YAW_P, which is listed as not on the vehicle |
| HW ID | ConfigHWIDs.cs | Every device ID in words | unit `device-id`; seen on screen |
| ADSB | ConfigADSB.cs | Receiver, avoidance, transponder | sitl: parameters behind the enable are read; a transponder that isn't there. Not proven with a transponder |

## Bugs in TP fixed here

- `ConfigSerial.cs`: reads one digit of a port's number, so SERIAL10 and up are missed. Ours reads all of it.
- `MagCalib.cs`: the error of the ellipsoid fit leaves the offsets out. Ours counts them.
- `MagCalib.cs`: a live calibration that is cancelled or fails leaves the offsets at 0. Ours puts back what was there.
- `ConfigRadioInput.cs`: a channel that isn't received when it is saved is trimmed to its minimum. Ours doesn't save a stick that is lost, and says so.
- `ConfigFixedWingMotorTest.cs`, `ConfigRadioOutput.cs`: a function left over from a cut-off test is written as the page opens. Ours shows it, with a button.
- `ConfigADSB.cs`: asks the transponder as the page opens. Ours asks on a press.

## Not ported

- `ConfigTradHeli.cs`: TP has it commented out of InitialSetup.cs (line 186), so nobody can open it. Its parameters are on Heli Setup; its curve of the collective isn't drawn.
- The frame parameter files of the older Frame Type page, which TP loads from GitHub: there is a link, and CONFIG's Parameters loads a file.
- The refresh of the motor drawings from the web: they come with the app.
- The mock's "clears the terrain" line in FailSafe: nothing the vehicle reports says so.
