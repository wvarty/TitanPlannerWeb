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
