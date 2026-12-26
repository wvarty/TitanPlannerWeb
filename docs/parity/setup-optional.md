# SETUP, Optional Hardware

Rows P-SETUP-21, 24 to 28 and 30, P-FIX-03 and 04. The joystick is in `joystick.md`. Read in Titan Planner: `GCSViews/InitialSetup.cs`, and in `GCSViews/ConfigurationView` the pages named below, each with its Layout; `PageParams.cs`; `ExtLibs/ArduPilot/OpticalFlow.cs`; `Controls/RAW_Sensor.cs`.

Proofs, by their short names here:

- **unit**: `packages/ui/test/setup-optional.test.ts` and `antenna-tracker.test.tsx`, `packages/core/test/host/compassmot.test.ts` and `px4flow.test.ts`
- **sitl**: `apps/desktop/test/setup-optional.sitl.test.ts`
- **e2e**: `apps/desktop/tests/setup-optional.spec.ts`, with made-up vehicles

| Page | TP source | What it does | Proof |
|---|---|---|---|
| all but Antenna tracker | InitialSetup.cs | Opening a page, or leaving it, writes nothing and sends no command | e2e, quad and plane |
| all | PageParams.cs | Settings of what was just turned on are asked for by name; a restart is offered where one is needed | sitl: range finder and parachute; e2e: the offer |
| CAN GPS Order | ConfigGPSOrder.cs | Nodes found, whichever answers first, swap | opened only. Not proven with a CAN GPS |
| Compass/Motor Calib | ConfigCompassMot.cs | Start, readings, graph by throttle, Finish, Cancel | unit; e2e; sitl: a whole calibration that ends well, the throttle moved by our own joystick |
| Range Finder | ConfigHWRangeFinder.cs | Only the chosen type's settings; live distance and voltage | e2e: type changes what shows; sitl: hidden settings. Live distance not proven |
| Airspeed | ConfigHWAirspeed.cs | Type, bus, pin, tubes, use, ratio; live airspeed and state | opened only. Set to Zero not tried on a vehicle |
| PX4Flow | ConfigHWPX4Flow.cs | Focus mode and its picture | unit: the picture. Not proven with a sensor |
| Optical Flow | ConfigHWOptFlow.cs | Type, scales, place, live readings | opened only |
| OSD | ConfigHWOSD.cs | Raises telemetry slower than 2 Hz, on every port | unit: which; e2e: written. Not tried on a vehicle |
| Camera Gimbal | ConfigMount.cs | Type, mode, axes, outputs, channels, shutter, angles | unit: outputs; e2e: an output is given to an axis; setup-pages.sitl.spec: that output moves |
| Antenna tracker | ConfigAntennaTracker.cs | Servos, gains, test of a servo | unit: drawn, and the test pulse. Never seen on screen or tried: there is no tracker to open it with |
| Parachute | ConfigHWParachute.cs | Enable, kind, output or relay, limits | e2e: another's output is asked about, a free one is written; sitl: hidden settings |
| FFT Setup | ConfigFFT.cs | What is recorded; the clash with fast logging | opened only |
| Raw Sensors (window) | RAW_Sensor.cs | Graph of accelerometers and gyros, CSV, radio and servo pulses | e2e: opens, sends nothing |

Added from the mocks: a choice of range finder, airspeed sensor and gimbal where there are more than one, and Set to Zero on Airspeed. The second airspeed sensor has no live reading, because the vehicle's state has only one airspeed.

FFT Setup's buttons for the FFT and Spectrogram windows show once windows with the ids `fft` and `spectrogram` exist. None do yet.

## Bugs in TP fixed here

| TP | What it did | Ours |
|---|---|---|
| CurrentState.cs (P-FIX-04) | The range finder's distance lost its centimeters | Two decimals |
| ConfigMount.cs (P-FIX-03) | Opening the page could give an output the camera trigger | Writes only what is chosen |
| ConfigAntennaTracker.cs (P-FIX-03) | Set the radio channels' limits for the servos' | The outputs', by their function |
| ConfigCompassMot.cs | Sent the start twice, so the second was refused; sent an acknowledgement on leaving even when nothing ran | Asks again only without an answer; stops only what runs |
| ConfigHWPX4Flow.cs | Wrote `VIDEO_ONLY` to any vehicle on leaving the page | Only after focus mode was on |
| OpticalFlow.cs | Showed pictures with parts missing | Leaves them out |

## Bugs of the port fixed here

- OSD and CONFIG's Onboard OSD had the same page id, so on a vehicle with OSD parameters OSD opened Onboard OSD, and its own page could not be reached. Each has its own id now (setup-optional.test).
