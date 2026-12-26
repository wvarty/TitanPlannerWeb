# What is sent to a vehicle: when, to which, and what is said about it

The safety rule of AGENTS.md (rule 4, "Safety-relevant actions are explicit") for the whole app. Titan Planner (TP) files: `MI` is `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`.

Tests: `link-safety` is `packages/core/test/link/safety.test.ts`, `host-safety` is `packages/core/test/host/safety.test.ts`, `ui-safety` is `packages/ui/test/safety.test.ts`, `app-safety` is `apps/desktop/tests/safety.spec.ts`, `motors-stop` is `apps/desktop/tests/motors-stop.sitl.spec.ts` (simulator), `read-only` is `packages/outputs/test/read-only.test.ts`, `link.test` is `packages/core/test/link/link.test.ts`, `plan.test` is `packages/core/test/link/plan.test.ts`, `setup-host` is `packages/core/test/setup/host.test.ts`, `joystick.test` and `compassmot.test` are in `packages/core/test/host`, `actions.test` is `packages/ui/test/actions.test.ts`, `swarm.test` is `packages/core/test/swarm/swarm.test.ts`. They use scripted or made-up vehicles unless "simulator" is written. "Read" means that the code was followed and no test shows it.

## Each kind of command

| What | Sent by | Asks first | Sent again without an answer | What is said | Proof |
|---|---|---|---|---|---|
| Arm | The state in the top bar, swarm's Arm, a joystick button, Resume Mission, a plugin, a script | "Arm Vehicle", which can be turned off | Every 10 s, 3 times (`MI` doARMAsync); not once its heartbeat shows it armed | The refusal with the vehicle's reasons; that it didn't answer and may have armed all the same | link-safety, ui-safety, link.test |
| Disarm | The same | No | The same. It goes out at once, also while an arm waits for its answer, and ends that arm | The same | link-safety |
| Force arm, force disarm | The question after a refusal | Yes, with the danger in words | As arm | As arm. Not offered after no answer | ui-safety |
| Mode | Top bar, action cards, map, joystick | In a failsafe; always with `ask_mode_change` | Never. SET_MODE goes twice 10 ms apart, as in TP. A newer mode goes out at once and replaces the one that waits | The refusal, or that there was no answer | link-safety |
| Motor test | Spin, Spin All, One by One, with the page's switch on | The switch | Never | The vehicle's own words | setup-host, app-safety |
| Motor stop | Stop, Esc, the switch, leaving the page, closing the window, Disconnect, quitting | No | Every second, 3 times, until it is heard; three times in 100 ms when nobody is left to hear it | "The motors may still turn: keep clear" when it isn't heard | setup-host, host-safety, app-safety, motors-stop |
| Motor reversal | A motor's Reverse tick on Motor Setup | No | As several parameters | That it takes a restart, or why it can't be reversed. The restart is a button of its own | motor-reversal.test; setup-mandatory.spec |
| A driven output (servo test, a plane's motor) | Its buttons | A plane's motor, the first time | The pulse each second while it runs | What it couldn't set back | setup-host, host-safety |
| Compass/motor calibration | Start; Finish and Cancel end it | No; the page warns that the motors spin | The start, 3 times while nothing is heard; then it is told to end | How it ended | compassmot.test, host-safety, app-safety |
| Servo, relay (Actions, joystick) | Its buttons | No | Set ones 3 times, 2 s apart; repeating ones never | The answer | link.test, link-safety, actions.test |
| Camera trigger | Map, Actions, joystick | No | Never; DIGICAM_CONTROL follows only where the command is refused | The answer | link-safety, host-safety |
| One parameter | A control, once it is changed | Out of its range | Every 0.7 s (`MI` setParamAsync): the same value | A toast, or a window with the reason | ui-safety; params.sitl.test (simulator) |
| Several parameters | Write Params, a page's button | By page | The same; stops at the first not taken, or lists them | The same | ui-safety; params.sitl.test (simulator) |
| Storing parameters | 10 s after a write (`MI`) | No | Once, to each vehicle written to | Nothing, as in TP | host-safety |
| Sent with no press, as TP does (docs/parity/link-automatic.md) | The link itself: heartbeat, stream rates, version, banner, missing parameters, TIMESYNC answers, `TERRAIN_DATA` the vehicle asked for, `ADSB_VEHICLE` of nearby traffic when ADSB is on, the transponder's status rate, camera and gimbal requests, item 0 read as it arms | No | As TP: heartbeat each second; streams every 38 s when off; nothing that arms, moves, changes a mode or writes a parameter or mission | Nothing, as in TP; a home that could not be read is the HUD's warning | link-automatic.test, terrain.sitl.test, link-automatic.sitl.test |
| Mission, fence, rally | Write | By its checks | By the protocol: what the vehicle asks for | A window with how far it is, then the failure | plan.test; plan.sitl.test (simulator) |
| Reboot, bootloader | Its buttons | Yes | Twice at once, as in TP | Sent, or the refusal | link.test |
| Calibration, flashing the bootloader | Its buttons | By page | Never | The answer, after up to 25 s | link-safety |
| Firmware | Upload | Yes | By the bootloader's protocol | Each step, and the failure | flashing.test (asks, and goes on only when told to); firmware.md |
| RC override, manual control | A joystick that was enabled | No | 25 to 100 times a second, as it is read | The chip in the top bar | joystick.test |
| On touch: every disarm and every mode but Loiter | The state in the top bar, the foot of FLY, the ring on the map | A slide, sent at 90% of its way; let go sooner, canceled or another vehicle chosen: nothing | As with a mouse | As with a mouse | touch.test, touch.spec |
| Anything from a joined phone or tablet | The device that has control | The laptop's person hands control over | Never: what waits when the connection goes fails at once | That the laptop, or another device, has control | share.test; share.sitl.test (simulator) |
| Scripts and plugins | Run, and a plugin that is turned on | By what they call | As each call above, until Abort, or the plugin is turned off or ended: nothing more is sent after that | What each call answered | scripts/abort.test (docs/parity/scripts.md) |
| RC override of a script | The script | No | As the script sends it. After Abort it is not given back, as in TP: ArduPilot lets go after RC_OVERRIDE_TIME | | docs/parity/scripts.md |
| Giving the channels back | Disable, another vehicle selected, Disconnect, no reading for 1 s, quitting | No | 6 times in 120 ms | | joystick.test, host-safety |
| Swarm | Start, and the buttons over the list | Takeoff of a sequence | The targets 5 to 10 times a second; commands as above | By vehicle | swarm.test, host-safety; swarm.sitl.test (simulator) |
| Waypoint Leader's takeoff | Start | No | Never: mode, arm and takeoff go once to each. It waits up to some 5 s for the heartbeat that shows them | The run ends, with the vehicle's name, when it disarms or leaves Guided after that, or was never heard armed. Nothing more is sent: one that is up holds | swarm.test; swarm.sitl.test (simulator) |
| Swarm Stop | Stop, closing its window | No | | "Stopped. Nothing more is sent." Nobody else is armed or taken off; what flies holds or loiters | host-safety |
| Origin of the EKF | Map | Its altitude | Never | That a link only reads; the vehicle has no answer to it | host-safety |
| SiK radios: settings, reset, failsafe | Save Settings, Factory settings, Set R/C failsafe | Before a reset, and where the two radios would no longer hear each other | Once, the same value; a restart never. The remote first, if it is still there, or nothing is written | By setting, what a radio didn't take | radio.test, app radios.spec |
| SiK firmware | Upload Firmware | Yes | By the bootloader's protocol | Each step, and the failure | radio.test, radios.spec |
| Wi-Fi module (ESP8266) | Save, Reset to Defaults | Yes | Each parameter up to 4 times, the same value; the restart once | What it didn't take, before it is told to restart | sik.test |
| Terminal | Enter; its Reboot | Reboot only | Never | What the vehicle prints | sik.test |
| Signing key | Use, Disable signing | Yes | Twice at once. Refused while it is armed | Done only once the vehicle's own packets prove the key; or else the old key is back | signing.test |
| CAN node: parameters | Write | Yes, with the old and new values | Every second, 4 times: the same value | Those not written, and whether the node keeps them | dronecan.test, dronecan.sitl.spec (simulator) |
| CAN node: restart, firmware | Its buttons | Yes | Never (TP: up to 4 times) | Whether it restarts, or took it | dronecan.test |
| Autopilot set up for SLCAN | Connect by SLCAN | Yes, with the parameters | As parameters; CAN_SLCAN_SERNUM twice without an answer, as in TP | The failure | Read |
| Corrections (RTK) | Connect on the RTK page | No | Never | How much goes out | rtk.test |

## Which vehicle

| Case | What happens | Proof |
|---|---|---|
| Another vehicle is selected while a question is open | The answer is about the one it was asked for | app-safety |
| Another is selected while several parameters are written | All go to the first | ui-safety |
| Another is selected while a mission, fence or rally is written | It goes to the one Write was pressed for, with the radii after it; also when another is selected at the questions before | app-safety |
| Another is selected while a parameter file is written | All of it goes to the first | ui-safety |
| Another is selected, or another port picked, after a SiK radio was loaded | The settings shown are dropped: Save waits until that radio is loaded | radios.spec |
| Another is selected while a Wi-Fi module is read | What the first answers is not shown for the second | app-safety |
| Another is selected while a CAN bus is connected | It stays the bus of the first; the page and each question say whose it is | ui-safety |
| It takes off while an Ateryx page asks | Nothing is sent | ui-safety |
| Another is selected during a compass/motor calibration | Finish goes to the one it runs on | app-safety |
| The link process was started again while a dialog was open | The old key belongs to no vehicle: an error, nothing is sent | host-safety (the keys differ) |

## When nothing is sent

| Case | Proof |
|---|---|
| Every page of SETUP is opened and left | setup-mandatory.spec, setup-optional.spec |
| Every tab of FLY that shows, PLAN, and every page of CONFIG is opened | app-safety |
| A link that only reads; a log that is played | `check` in `link/commands.ts` and `Link.send`: link.test, host-safety for the origin. Radios, modules, terminal, CAN, signing, corrections: read-only. The OSD's slots: slots.test. Missions: read |
| An effect that React runs twice | Read: no effect calls what changes a vehicle, but for the stop of the motors, which may go twice |

## Units

With altitude and distance in feet and speed in knots, what is typed goes out in meters and m/s, converted once. In app-safety:

- FLY: speed, altitude and loiter radius of the action cards; Fly To Here Alt, Fly To Coords, Point Here, Point At Coords; the floor of a stacked orbit. Takeoff takes meters whatever the unit, as TP does, and says so.
- PLAN: WP Radius, Loiter Radius, Default Alt, an altitude in the table, Takeoff, Modify Alt, home; a survey's altitude and speed; the radius of a circle of waypoints.
- GeoFence: its limits, its margin and the RTL altitude (in centimeters on the vehicle).

Read, with one conversion each: the polygon's offset, Tracker Home, the height of autoland's obstacle, the other circles, Follow Me's height. The joystick's and tuning pages convert nothing: they show the parameter's own unit. Nor do a fence circle's radius, a loiter radius in the table and the swarm's numbers, which are in meters, as in TP. A survey file has its numbers in the units it was saved in, and doesn't say which, as in TP.

## Bugs in TP fixed here

| TP | Here |
|---|---|
| Arming is sent again every 10 s when only the answer was lost, also when the pilot has disarmed since by radio | Not once the vehicle has shown that it did it |
| A motor test, a picture, a repeated servo or relay, a winch, a relative heading, Flip, Save Trim and Save WP are sent up to 4 times when the answer is lost, and happen as often | Once |
| A camera that didn't answer gets the old message as well: a second picture | Only one that refuses |
| A CAN page that is connected goes on with whichever vehicle is selected by then | With the one it was connected to |
| The selected vehicle stores its parameters 10 s after a write, whichever was written to | Those written to |

## Not proven

- None of the stops was tried on a real flight controller with motors. In the simulator the motors stop within about 0.2 s of closing the window, quitting, reloading the page and killing the window's process. That was seen with the built app and with a packaged one for macOS (`TGCS_APP`); those for Windows and Linux were not tried. A package made before 07:22 on 18 December 2026 doesn't have this stop: there the motors go on.
- Where the whole app is killed at once, or the computer loses power, nobody is left to stop a motor test: in the simulator the motors went on turning. It ends after the time it was given, so keep that short. The same goes for a vehicle that is out of reach, and an output of a plane's motor has no end of its own.
- Saving to a SiK radio or a Wi-Fi module restarts it, and with it the connection. Neither page looks whether the vehicle is armed, as in TP.
- SiK and Wi-Fi modules were tried against made-up ones, CAN against the simulator, none on real hardware.
