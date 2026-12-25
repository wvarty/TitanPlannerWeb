# 0008. Joysticks are read with the Gamepad API, in the main window

Status: accepted, 2026-12-18. Settles D-10 for macOS; Windows and Linux are still to be tried with a real joystick.

Titan Planner (TP) reads joysticks with DirectInput on Windows and from `/dev/input` on Linux. Here the main window reads them with `navigator.getGamepads()` and passes each reading to the link host, which makes the channels and sends them at TP's rate. No dependency is added.

## Does it work while the window isn't focused?

Measured with Electron 45.8.1 on macOS, in a window with `backgroundThrottling: false` as ours has it: hidden, shown without focus and minimized, the page stays `visible`, a 20 ms timer keeps its pace (100 ticks in 2 s), and `getGamepads()` answers.

Chromium's sources say the same of the input itself. `getGamepads()` depends on the page being visible, not on focus. On macOS it sets `GCController.shouldMonitorBackgroundEvents`, and on Windows it registers for raw input with `RIDEV_INPUTSINK`, which delivers it in the background.

**Not proven:** no joystick was attached to the computer this was made on. That a real one is read without focus needs a check by hand, on macOS and on Windows.

## If the window is gone or hangs

The link host gives the channels back when no reading came for a second, when the call is cancelled, when the window's port closes, and when the app quits. This does not depend on the window.

## What it costs

- Chromium lists a joystick only once something on it was pressed or moved. The page says so.
- At most 16 axes and 32 buttons. TP reads 128 buttons.
- Pads that Chromium knows have its "standard" layout. `packages/ui/src/joystick/gamepad.ts` puts their buttons in DirectInput's order, so that configurations exported from TP keep their meaning.

## Not chosen

- `node-hid` 3.4.0 (MIT or BSD, built for all systems): gives raw reports. Every joystick's report descriptor would have to be parsed by us. It is the next thing to try if the check by hand fails.
- `@kmamal/sdl` 0.11.13 (MIT): downloads its binary in an install script, which our packaging doesn't allow.

## 2026-12-25: with a real joystick on Windows, and what followed

An Xbox controller on Bluetooth (045e:02e0), Windows 11, Electron 45.8.1.

- **It was not listed.** `getGamepads()` had nothing of it until a button on it was pressed, as said above. TP lists a joystick as
  it is plugged in and has its icon on the bar then, so to the person it was not recognized.
- **Electron lists it by WebHID** at once, without a press: `navigator.hid.getDevices()`, with the app's rules granting game
  controllers and nothing else (usage page 1, usages 4, 5 and 8: `apps/desktop/src/main/security.ts`). Its name there is "Xbox
  Bluetooth Gamepad", and its one input report has X, Y, Rx, Ry and Z of 16 bits, 16 buttons and a hat, which is what DirectInput
  gives TP.
- **It sends nothing at rest.** Opened for three seconds with nothing on it touched, no report came. Read by HID, where its sticks
  are would not be known until one moves, and a throttle that stays where it is put would be taken for centered. WebHID can't ask
  a device for its state.
- **Once a button was pressed, the Gamepad API read it**: the maintainer's window showed its sticks and triggers moving.

So: **HID lists, the Gamepad API reads** (`packages/ui/src/joystick/devices.ts`, `gamepad.ts` `joysticks`). A joystick is in the
list and on the top bar as soon as it is plugged in, under the name HID has for it; until something on it was pressed it is "found,
not read yet", the page says to press a button, and Enable says so in place of flying. Chromium's gamepad is matched to the one HID
lists by vendor and product, and its own name kept as the name its settings may have been saved under before.

**Its own window.** The joystick's window is a window of its own, as TP's. A window has its own gamepads and its own page, so the
main window goes on reading the joystick and flying with it, and the joystick's window asks it to (`session.ts`, a
`BroadcastChannel`): closed, it leaves the joystick flying.

**Not proven still:** that it is read while the app has no focus on Windows, and flying a vehicle with it.
