# 13. Phone and tablet

Titan Planner Web on a phone or tablet, made for touch. It works in two ways:

1. **On its own.** A TitanLRS TX module is plugged into the device by USB, and the device has the MAVLink link. No laptop.
2. **With the laptop.** The device joins a laptop that runs Titan Planner Web, to view or to fly through the laptop's link.

Android first. Built on a branch off `development` (this was written against `d6da6f6`, 2026-12-26). It answers D-15 in
`11-decisions-needed.md`.

**The design is the 42 screens in `spec/reference/mobile/`, accepted 2026-12-26.** Where this text and a screen differ, the screen
is right about looks and this text about behavior. The flight data in them is made up.

## Files

| In `spec/reference/mobile/` | |
|---|---|
| `html/*.html` | Each screen as a page that opens from the folder. Its styles have every size and color to the pixel |
| `html/Fly.html` | **The prototype.** It works: hold the map, drag it, tap Loiter, tap RTL, tap Armed, pull the panel up. Take the feel of the gestures from it |
| `screens/*.jpg` | A picture of each |

The colors written in the pages are the Titan Dynamics theme's. In the app they are tokens as everywhere (`docs/themes.md`): every
theme must work, as `Light` and `Recon` show.

| Screens | |
|---|---|
| On its own | `Connect` `Found` `Ready` `Arm` `Link` |
| FLY | `Fly` `Dashboard` `Tile` `Actions` `Altitude` `AllTabs` |
| Commands | `Slide` `Modes` `PressAndHold` `GoHere` |
| Something drops | `CableOut` `NoAircraft` `NoLaptop` |
| Phone on its side | `LandscapeFly` `LandscapeVideo` |
| On the ground | `PreFlight` `Surfaces` `Plan` `PlanAdd` `Setup` |
| The rest | `Search` `Param` `Tools` `More` `OfflineMaps` |
| With the laptop | `LaptopConnection` `Join` `Joined` |
| Tablet | `TabletFly` `TabletUpright` `TabletPlan` `TabletParams` `TabletVideo` `Tablet8` |
| Rules, themes | `TouchRules` `Light` `Recon` |

Screens that were not drawn follow `TouchRules` and the nearest one that was.

## The rules of touch

Mouse and keyboard keep today's layout and behavior. Nothing here may change the desktop app.

**Sizes** (CSS px): 60 to 72 for map buttons and number keys, 56 for commands and buttons in sheets, 48 the least for anything
that is pressed, 44 only for Close and for tabs. 8 between targets. Text is 13 or more, and 12 for the names on buttons. Nothing to
press lies under the camera, the rounded corners or the system's bars (`env(safe-area-inset-*)`, `viewport-fit=cover`).

**What it takes to send something**

| | |
|---|---|
| One tap | Loiter. Also what sends nothing that moves the aircraft: Follow, photo, map |
| A slide | Every other mode, Go here, altitude, speed, Resume Mission, Go to Waypoint |
| A red slide | Arm, Disarm |
| Off while armed | Reboot, calibration, motor test, safety switch |

- **Disarm is the one change of behavior.** On the desktop a press on Armed disarms at once (`packages/ui/src/shell/commands.ts`
  `armOrDisarm`, `docs/parity/safety.md`). On touch it opens `Modes`, where disarming is a red slide. Add a row for touch to `safety.md`.
- **The slide** is sent when the knob is let go at 90% of its way or more. Sooner, it springs back and nothing is sent. The knob takes
  the pointer (`setPointerCapture`), `touch-action: none`, and a canceled pointer sends nothing. One short vibration as it is sent.
  Enter or Space on the knob does the same, for a keyboard or a screen reader.
- The slide stands in place of the question that the desktop asks. The questions after a refusal (Force Arm) and in a failsafe stay.
- **Loiter acts on `pointerup`, not on `click`.** In the prototype's tests Chrome dropped a `click` that came within some 300 ms of
  another touch. A press that slid off the button does nothing.
- **Press and hold** the map for 450 ms opens the ring (`PressAndHold`), with one vibration. Moving 12 px first is a drag of the map. The map
  moves so that the point is under the middle of the ring. Its commands are those of the map's right-click menu; "More" has the rest of them.
- **Double-tap to fly there does not exist on touch**, whatever `Double-click to go there` says.

**What replaces what**

| Desktop | Touch |
|---|---|
| Right-click (`onContextMenu`, 29 files) | Press and hold, and the same commands somewhere that can be seen |
| Double-click (`onDoubleClick`, 22 files) | A button |
| Tooltip | The name is on the button |
| `Menu`, `Select`, `Popover` | A sheet from the foot, with whole rows |
| `Dialog` | A sheet, with its button at the thumb |
| `NumberField` | A stepper, and the number opens the pad (`Altitude`) |
| Drag tabs | All, then Edit |
| Click to place a waypoint | The map moves under a crosshair, then Add (`PlanAdd`) |
| Pop-out windows | A page of its own, with Back |

Do these in the shared parts first (`packages/ui/src/components`: `Menu` is used in 10 files, `Dialog` in 31, `Popover` in 10,
`Select` in 65). Most of SETUP and TOOLS then works without being touched.

## Which layout

One value for the whole interface: `desktop`, `phone` or `tablet`, as `data-form` on the root, from one store that components ask.

- `(pointer: coarse)` as the main pointer, and the screen's shorter side under 600: `phone`. Coarse and 600 or more: `tablet`. Else `desktop`.
- A setting in SETTINGS overrides it: Auto, Desktop, Touch.
- Today's narrow layout goes by the width alone (`Shell.css`, `max-width:899px`), so an 8 inch tablet on its side gets the
  desktop's. That rule stays, for a narrow desktop window.
- Phone: five at the foot, FLY, PLAN, SETUP, TOOLS, MORE. **MORE has the rest of the rail**: SETTINGS, HELP, SITL, LIGHT. Tablet: all
  eight in the rail, or along the foot when upright. No screen of the rail may go missing.
- Every FLY tab is in `AllTabs`, from `packages/ui/src/fly/tabs.tsx`, with the display flags that hide some.
- **The HUD** is drawn by the same code. Its texts are too small on a phone: `layout()` in `packages/ui/src/hud/titan/rules.ts` needs
  a touch floor of 13 (text), 12 (small) and 15.5 (large) px. On a phone the battery and the link are in the top bar or the panel, so the HUD
  leaves them out. Do the same for the other HUDs.
- `?fake=1` with a phone's viewport and touch in Chrome's device mode shows all of this without a device.

## On its own: the link

### Start from `browser-support`

The branch `browser-support` (`0c86210`) already runs the whole app outside Electron: `apps/web`, with the link host and the services in
web workers, Node's modules replaced by `apps/web/src/shims`, files in OPFS, tiles from a service worker, and a server-side relay for sites
that refuse others. Read its `docs/adr/0015-browser.md`. The mobile app is that, with native parts where a browser has none.

It is 30 commits behind `development`. Merging conflicts in `config/pages/planner/Planner.tsx`, `connection/ConnectionPanel.tsx`,
`fly/video/index.tsx`, `help/index.tsx` (all in `packages/ui/src`) and `spec/docs/11-decisions-needed.md`.

### The shell

`apps/mobile`: an Android app around the same interface in a WebView, with native parts for what it lacks. Capacitor is the
recommendation. Check its current version, licence and maintenance, and the USB library's, before adopting them, and record it in `docs/adr/`.

| Needed | Native part |
|---|---|
| USB serial | Android's USB host API. `usb-serial-for-android` knows CP210x, CH34x, FTDI, PL2303 and CDC-ACM |
| UDP and TCP | Sockets. In place of `apps/web/src/shims/unavailable.ts` for these two |
| Runs with the screen off | A foreground service with a notification, and the screen kept on while armed |
| Which way the person faces | The device's position and compass, for `NoAircraft` |
| Sites that refuse other pages | HTTP from the native side. There is no server for `/relay` |

- **Native plugins are called from the page, not from a worker**, and the link host is in a worker. The app has this case already: a
  Bluetooth radio is opened by the window, which passes its bytes to the link host (`docs/adr/0005-radios-in-the-window.md`,
  `packages/ui/src/connection/radios.ts`, `packages/transports/src/radio.ts`). Do USB, UDP and TCP the same way.
- **`inBrowser` is true in a WebView.** `browser-support` uses it to hide UDP, TCP and more. Ask for what there is instead: `can.serial`,
  `can.udp`, `can.sitl`, and so on.
- `packages/core` keeps its rule: no Node, Electron or DOM imports.

### Finding the module

From the TitanLRS source at `9e69960`:

| Module | On USB it is | |
|---|---|---|
| ESP32 | A serial port, through a UART chip or its own CDC | Speed `uart_baud`, 460800 unless changed |
| STM32 | A serial port, and a network adapter (CDC-NCM) | Module 10.73.1.1:14555, host 10.73.1.2:14550, MAVLink over UDP |

- **AUTO does not find it.** `packages/transports/src/scan.ts` tries 115200, 57600, 38400, 19200 and 9600, and only listens. The
  module's speed is not among them, and a module with no handset (`noCrossfire`, `src/src/tx_main.cpp`) stays silent until a MAVLink packet
  comes in, when it switches to MAVLink mode and starts.
- So connect directly: 460800 first. `Link.connect` sends a heartbeat each second while it waits, and that wakes it. Then the other speeds
  the same way. Remember the speed for each device. Leave AUTO's list as it is on the desktop, as it is TP's, or add 460800 there with an
  entry in `11-decisions-needed.md`.
- Sending is only for a device that the person has allowed and that looks like a module (its USB ids), not for every port.

### From the module to the aircraft

`Found` shows four steps. All are known already:

1. The module: a component with `VehicleInfo.radio` = `TX` (F-29).
2. Its radio: its parameters `TX_PKT_RATE`, `TX_POWER`.
3. The aircraft: the first vehicle without `radio`.
4. FLY opens by itself.

`link.connect` ends with the module alone when nothing else is heard (4 heartbeats), so the aircraft comes later. Then: choose it, get its
parameters, mission, fence and rally points (`stores/after-connect.ts`, which today does it for the vehicle that the connect ended with).

**Parameters load in the background.** The app can do that (`Params_BG`, off by default). On touch it is on by default, with the strip in `Ready`.
Flying never waits for them; what needs one says that it is still loading.

### When something drops

| | Shown when | Says |
|---|---|---|
| `CableOut` | The USB device is gone | That it can't see or command the aircraft; what the aircraft does next; it reconnects by itself |
| `NoAircraft` | The module is heard, the aircraft is not | Where it was last heard, and which way to turn |
| `NoLaptop` | Joined to a laptop that doesn't answer | That the laptop still has the link |

- What the aircraft does next is `whatHappens(params, 'ground', …)` in `packages/core/src/setup/failsafe.ts`, from its own `FS_*` parameters. Without
  them, say that it isn't known. A module that ran on the phone's power is off as well, so the radio failsafe may come too.
- What is shown from before is gray, with how old it is.
- **The heartbeats must stop when the app stops.** The GCS failsafe is there for that. The native service must never send heartbeats of its own
  while the interface or the link host is not running.
- The aircraft's identity comes first after a reconnect: the same `sysid` on the same link, or the person chooses.

## With the laptop

`LinkHost.attach(port)` is called once for each window, and links and vehicles are shared by all of them. A joined device is one more window
whose port is a WebSocket. This was tried on 2026-12-26 with the real link host, a simulated aircraft and a phone-sized Chrome: telemetry came at
about 7 KB/s and 16 messages a second, and RTL from the phone reached the aircraft. Map tiles, settings and video were not in that try.

- **What goes over it.** JSON alone loses bigint, NaN, infinities and byte arrays; the rpc has all of them.
- **Joining.** The Connection panel shows a code (`LaptopConnection`) with an address on the local network and a token that works once. Both
  sides show the same words. After that the device has a key of its own, which Remove ends. The server is off until a person turns it on.
- **View or control.** Decided on the laptop, by the server, never by the device's interface: a list of the methods that a viewer may call, and
  everything else is refused. Off the list for good, also with control: files, firmware, settings, scripts, programs, SSH.
- **One at a time has control.** The other one asks, and the one that has it hands over (`LaptopConnection`, `Joined`). The laptop can
  always take it back. If the device with control is not heard for 5 s, control goes back to the laptop, and nothing is sent to the aircraft.
- **The other way round:** a device that has the link can send it to a laptop (`Link`, "Send it to a laptop"), as MAVLink over UDP. The mirror in
  `packages/outputs` does this on the desktop.

## Order of work

One phase at a time, each with its exit met before the next. "On a device" means a real Android phone: an emulator has no USB.

### Phase 0. The base

Bring `browser-support` into the working tree (`git merge --no-commit browser-support`), resolve the conflicts, and keep what `development` has
where both changed the same thing. Put this in `11-decisions-needed.md` (D-15) and add its rows to the parity matrix.

**Exit:** `corepack pnpm check`, `test:e2e` and `test:web` pass. The desktop app looks and works as before.

### Phase 1. The link on a phone

`apps/mobile`, USB serial, finding and waking the module, parameters in the background. The interface as it is.

**Exit, on a device:** plug in a TitanLRS TX and see the aircraft's telemetry in the app, with no handset and with one. Pull the cable and plug
it back in: it reconnects. The answers to the tests listed under Open are written down.

### Phase 2. The parts for touch

`data-form`, sheets for `Menu`, `Select`, `Popover` and `Dialog`, the slide, the stepper and pad, the tab strip with All, safe areas. Each in the
gallery (`packages/ui/src/gallery`).

**Exit:** a test goes over every screen at 412 x 915, 915 x 412, 800 x 1280, 1280 x 800 and 960 x 600 with touch, and fails on a target under 44, text
under 12 or anything past the edge. A slide let go early sends nothing, and one that is canceled sends nothing. Desktop screenshots are unchanged.

### Phase 3. FLY on a phone

The top bar, HUD, mission strip, map, panel, commands, the ring, Go here, Arm, Modes, and the three screens for when something drops. Upright and on its side.

**Exit:** flown in SITL from a phone-sized window with touch alone: arm, takeoff, Auto, Loiter, Go here, RTL, land, disarm. Then on a device over the module.

### Phase 4. Tablet

FLY in both directions, the 8 inch layout, video. **Exit:** as Phase 3, at the three tablet sizes.

### Phase 5. PLAN, SETUP, TOOLS

Adding under the crosshair, the list, Read and Write, Offline Maps, parameters, PreFlight, the surface check read out loud, Search.

**Exit:** a mission is made, written, read back and flown with touch alone. A parameter is found, changed and written.

### Phase 6. With the laptop

**Exit:** a viewer can't send anything, proven against the server and not the interface. Control handed over and taken back. The
laptop's and the device's Wi-Fi cut in turn, in SITL.

### Phase 7. In the field

Sun, gloves, heat, battery, an hour's flight, calls and other apps coming up, a phone that goes to sleep.

## Open

**To test on a device in Phase 1.** None of this is known yet:

- Does the link go on with the screen off, and for how long? If the WebView is suspended, the heartbeats stop and the aircraft goes into its GCS failsafe.
- Can the phone power the module, and at which output power does it stop?
- Does Android bring up the STM32 module's network adapter by itself?
- Does an ESP32 module restart when the port is opened (DTR and RTS)?

**For the maintainer:**

- `TOOLS` stands under SETUP on touch, not at the foot of the rail with LIGHT and SETTINGS.
- Lock the Screen (`More`) and the direction to the aircraft (`NoAircraft`) are new. TP has neither.
- Minimum Android version, and how the app is given out (Play Store, or an APK beside the desktop packages).

**Not in this:** iPhone. It gives apps no USB serial, so it would need the module's Wi-Fi or a laptop. SITL, Python scripts, firmware upload and
plugins on a phone: say "Needs Titan Planner on a laptop", as `More` does for SITL.
