# Radios, modules, terminal

Rows P-SETUP-20, 29 and 33 (Security is in `firmware.md`), P-OUT-12. Web Tools (P-SETUP-32) has a document of its own by who made it. Titan Planner (TP) files are named below; `CV` is `GCSViews/ConfigurationView`.

Tests: `core` is `packages/core/test/sik` (a simulated SiK radio with its bootloader, and RFDesign's with XMODEM), `host` is `packages/outputs/test/sik.test.ts` (the other ends are made up there), `e2e` is `apps/desktop/tests/radios.spec.ts`. No radio or module was used.

| TP | Ours | Proof |
|---|---|---|
| Load the settings of both radios (`Radio/Sikradio.cs`) | `core/src/sik/radio.ts`, `setup/pages/sik/Sik.tsx` | core; e2e |
| Save: the remote one first, the keys last, then restart | `saveRadios` | core; e2e |
| Copy to Remote; what has to match | `SYNCED` | e2e |
| Standard MAVLink and Low Latency | `preset` | not proven |
| Encryption level and key, Random | `plan` | core; on the page: not proven |
| Settings in a file | `formatSettingsFile` | core; on the page: not proven |
| Set R/C failsafe; the pins' direction with it | `setFailsafe`, `writeChanges` | the pins: core; the rest not proven |
| Reset to Defaults | `resetRadios` | core |
| Firmware for SiK radios: Intel HEX, erase, write, read back (`Radio/Uploader.cs`, `IHex.cs`) | `uploader.ts`, `ihex.ts` | core; e2e |
| Firmware for RFD900x and later by XMODEM (`Radio/XModem.cs`, `SikRadio/RFD900.cs`) | `xmodem.ts` | core (RFD900x); the faster kind: not proven |
| Wrong board, country lock | `firmwareError`, `isCertified` | the board: core; the country: not proven |
| Download of the firmware | `firmware.radio` | not proven |
| Over the vehicle's first telemetry port | `mavlink-port.ts` | host (the shell); serial-control.sitl.test: a made-up radio behind ArduPilot is read and written, and its GPS passed on |
| Signal (`SikRadio/Rssi.cs`) | `watchSignal` | not proven |
| Bluetooth Setup (`CV/ConfigHWBT.cs`) | `setup/pages/bluetooth` | host |
| ESP8266 Setup (`CV/ConfigHWESP8266.cs`) | `setup/pages/esp8266` | host; the page with a module: not proven |
| Advanced, Tools (`CV/ConfigAdvanced.cs`) | `setup/pages/advanced/Tools.tsx`: lists the windows there are | e2e (All Tools) |
| Terminal: NSH over the link, a port (`CV/ConfigTerminal.cs`) | `setup/pages/advanced/Terminal.tsx` | host; e2e (a port) |
| Script REPL (`CV/ConfigREPL.cs`, `ExtLibs/ArduPilot/AP_REPL.cs`) | `setup/pages/advanced/Repl.tsx` | host; sitl: ArduPilot refuses it |

## Other than TP

- Disconnect in the terminal only closes it. TP sends "reboot" too. Reboot is a button, with a question.
- The terminal opens a port as it is. TP's PX4 and VRX choices restart the vehicle first and wait 9 seconds.
- Firmware can't be stopped once the radio is being erased.
- A text of exactly 70 or 140 letters is answered over MAVLink too. TP never asks for that answer.
- The settings of radios other than RFDesign's are found by "SiK" in their answer too.
- Saving asks first when the two radios wouldn't hear each other any more.

## Not ported

- The old APM setup buttons of the terminal (Show Settings, Setup Radio, Tests): they send keys for the menus of the old APM firmware.
- The REPL works only with firmware that still has it. ArduPilot's current version answers `SCRIPTING_CMD_REPL_START` with DENIED (`AP_Scripting.cpp`).
