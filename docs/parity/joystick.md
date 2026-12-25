# Joystick

Rows P-SETUP-23, P-JOY-01 to 03, P-SHELL-05, and the joystick parts of P-FIX-04 and P-FIX-06. Read in Titan Planner: `ExtLibs/ArduPilot/Joystick/JoystickBase.cs` and `JoystickWindows.cs`, `Joystick/JoystickSetup.cs` with its Layout, `JoystickDevices.cs`, `ButtonFunctions.cs`, the `Joy_*` dialogs, `Controls/ToolStripJoystickButton.cs`.

Ours: `packages/core/src/joystick`, `packages/core/src/host/joystick.ts`, `packages/ui/src/joystick`. Input: `docs/adr/0008-joystick-input.md`.

Proofs, by their short names here:

- **unit**: `packages/core/test/joystick/*.test.ts`, `packages/core/test/host/joystick.test.ts`, `packages/ui/test/joystick.test.ts`
- **sitl**: `apps/desktop/test/setup-optional.sitl.test.ts`, the real link host against ArduPlane and ArduCopter, with readings made by the test
- **e2e**: `apps/desktop/tests/setup-optional.spec.ts`, the built app with a made-up gamepad and a made-up vehicle

**A real joystick, 2026-12-25:** an Xbox controller on Bluetooth on Windows was listed, and read once a button on it was pressed (the maintainer's window; `docs/adr/0008-joystick-input.md`). No vehicle has been flown with one.

| What | TP source | Proof |
|---|---|---|
| Listed as it is plugged in, before anything on it was pressed: by HID (ADR 0008). Found and not read yet, it says to press a button | JoystickDevices.cs | unit `joysticks`; e2e "one that is plugged in is listed at once ..." |
| Devices by name; one found while the page is open; one not plugged in | JoystickDevices.cs | unit: names; e2e: found and lost |
| Axes: X to Rz, sliders, hat, trim, Custom 1 and 2, Ignored | JoystickBase.cs `pickchannel` | unit `engine` |
| Expo, reverse, the channel's least, most and trim | JoystickBase.cs `pickchannel`, `Expo` | unit `engine`; e2e: reverse |
| Detect an axis by moving it, a button by pressing it | `MostMovedAxis`, JoystickSetup.Layout.cs | unit: the axis; e2e: both |
| Elevons | JoystickBase.cs | unit `engine`. Not flown |
| Buttons: 15 functions, settings dialogs, descriptions | ButtonFunctions.cs, `Joy_*` | unit `engine`, `host`; sitl: change mode, move a servo, refusal told; e2e: one dialog. Arm, take off, camera, gimbal and relay over and over not tried on a vehicle |
| `RC_CHANNELS_OVERRIDE`, 25 to 100 Hz; channels without an axis left to the transmitter | MainV2.cs `joysticksend` | unit `host`; sitl: servo outputs move both ways |
| `MANUAL_CONTROL` | MainV2.cs `joysticksend` | unit `host`; setup-optional.sitl: it drives ArduSub's thrusters |
| Enable and Disable; the channels are given back | JoystickBase.cs `clearRCOverride` | unit `host`; sitl: the transmitter's values come back; e2e |
| Lost: unplugged, window gone or hanging, app closing, another vehicle selected | `LostJoystick` | unit `host`: each; sitl: no more readings; e2e: unplugged, with the message |
| Settings for each joystick and type of vehicle, under TP's file names and in its XML | JoystickBase.cs, JoystickSetup.cs | unit `config`: TP's `JoystickConfigFileTests`, under their names, and round trips |
| Import and Export of `.joycfg` | JoystickSetup.cs | unit `config`. The file windows not tried, nor a file exported by a real TP |
| Saving asked about on leaving | JoystickSetup.cs | e2e |
| On the top bar while one is plugged in, in the text's color, and in the accent while enabled; menu Enable or Disable and Settings; Ctrl+J | ToolStripJoystickButton.cs, MainV2.cs | e2e |
| Its window: a window of its own, which the joystick flies on without (Open, Window); the page in TP's layout: the head on one line, then Raw values, the channels and the buttons side by side; bars in the accent with their values on them; buttons counted from 0 | JoystickSetup.cs, JoystickSetup.Layout.cs | e2e "the chip, and its window ..."; the look by eye against TP's |
| Works without focus | JoystickWindows.cs | measured without a joystick; see the ADR |

TP has no deadzone, though the matrix lists one: nothing in its joystick code makes one. There is none here either.

## Bugs in TP fixed here

| TP | What it did | Ours |
|---|---|---|
| MainV2.cs `joysticksend` | Addressed `MANUAL_CONTROL` to the component's number | Addresses the vehicle's |
| MainV2.cs `joysticksend` | Sent the throttle as -1000 to 1000, where Copter, Plane and Sub take 0 to 1000; an axis set to None as 0, which is no throttle | 0 to 1000 but for rovers; None is "not used" |
| JoystickBase.cs `clearRCOverride` | Gave channels 9 to 18 back with 0, which MAVLink has as "leave as it is" | 65534, which gives them back |
| JoystickBase.cs `pickchannel` | Custom 1 and 2 were at their most until the button was first pressed | At the value for "not held" |
| JoystickBase.cs `pickchannel` | Trim wasn't the trim where that is off the middle | It is |
| JoystickBase.cs `getButtonState` | Of two rows with the same button, the second never did anything | Both do |
| JoystickBase.cs | A button held while enabling did its function | It counts once it was let go |
| JoystickBase.cs | Selecting another vehicle left the first one overridden | It gets its channels back |
| JoystickBase.cs | Take off went on when Guided was refused | Stops, and says so |
| JoystickBase.cs `Do_Repeat_Servo` | The wait was sent in milliseconds (P-FIX-06) | Seconds, as the command has it |

## Not ported

- More than 32 buttons and 16 axes: Chromium's limit.
- TP skips a message while more than 50 bytes wait in the port. Our transports don't tell. The link host takes the newest reading, and never more than twice the chosen rate.
