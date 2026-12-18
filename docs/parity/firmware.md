# Install Firmware, CubeID, Security and the firmware tools

Rows P-SETUP-01, 02, 19, the Security part of 33, P-TOOL-03, P-FIX-46, P-UP-14. Titan Planner (TP) files: `CV` is `GCSViews/ConfigurationView`, `px4` is `ExtLibs/px4uploader`.

Tests: `core` is `packages/core/test/firmware`, `cubeid` is `packages/core/test/host/cubeid.test.ts`, `services` is `packages/services/test/firmware.test.ts` (real files, a local web server, and a simulated bootloader behind a virtual serial port), `e2e` is `apps/desktop/tests/firmware.spec.ts`. **Nothing here was tried on a real board, on Windows or on Linux.** The simulated bootloader was written from ArduPilot's `Tools/AP_Bootloader`.

## Finding firmware and boards (P-SETUP-01, P-UP-14)

| TP | Ours | Proof |
|---|---|---|
| The manifest of firmware.ardupilot.org, packed, kept on disk (`Utilities/APFirmware.cs`) | `firmware/manifest.ts`, `services/firmware/list.ts` | core; services; the real one was read once: 74,285 builds |
| Official, Beta and Dev; the newest version under each tile; the choice goes back to Official (`CV/ConfigFirmwareManifest.cs`) | `setup/pages/firmware/Firmware.tsx` | e2e, except going back to Official: not proven |
| Tiles: Plane, Copter, Helicopter, Rover, Sub, Antenna Tracker | the same six. The mock has one for each copter frame, which TP no longer does | e2e |
| Board found by USB ids, its bootloader's name, or by asking its bootloader | `manifest.ts`, `services/firmware/ports.ts` | core; services |
| A port that is plugged in while the page is open is asked for its bootloader | `firmware.watch` | services |
| Picker with filters for platform, type, release, version (`Controls/FirmwareSelection.cs`) | `Picker.tsx` | core; e2e |
| Load custom firmware (.hex, .px4, .vrx, .apj; DFU .hex, .bin, .dfu) | `firmware.inspect` | services; e2e |
| Connected: the page says to disconnect, and has the bootloader update (`CV/ConfigFirmwareDisabled.cs`) | `Connected` | not proven |
| Force bootloader | `firmware.toBootloader` | services |
| Update bootloader: `FLASH_BOOTLOADER` with 290876, after two questions | `bootloader.ts` | not proven |

## Uploading (P-SETUP-02, P-FIX-46)

| TP | Ours | Proof |
|---|---|---|
| Identify, erase, write, check the CRC, start (`px4/Uploader.cs`), bootloaders 2 to 5, external flash | `bootloader.ts` | core; services |
| Board type must fit, with the same exception for boards 33 and 9; image must fit the flash | `unsuitable` | core; services |
| "The board already has the same firmware version. Upload anyway?" | `hasSame`, then asked | core; services |
| .apj and .px4 (`px4/Firmware.cs`) | `apj.ts` | core; one real .apj |
| DFU: erase, write, manifest (`Utilities/DFU.cs`) | `dfu.ts`, `services/firmware/usb.ts` | core, with a simulated device |
| Cancel | only until the erase starts; after that the board has no firmware | core; services; e2e |

## CubeID Update (P-SETUP-19)

| TP (`CV/ConfigCubeID.cs`) | Ours | Proof |
|---|---|---|
| `CUBEPILOT_FIRMWARE_UPDATE_START` every second, and the piece asked for in `ENCAPSULATED_DATA` | `core/src/host/cubeid.ts` | cubeid |
| Only with the Remote ID component picked | refused in the host too | cubeid |
| The link's port at 57600 baud | `SerialTransport.setBaud` | `packages/transports/test/serial.test.ts` |
| `SERIAL_PASS2`, `SERIAL_PASSTIMO`; latest firmware or a file | `setup/pages/cubeid/CubeId.tsx` | not proven |

## Security (P-SETUP-33)

| TP (`CV/ConfigSecureAP.cs`, `Utilities/SignedFW.cs`) | Ours | Proof |
|---|---|---|
| Create and open a key, as .pem and .dat | `signing.ts`, `services/firmware/files.ts` | core; services; e2e |
| Public key into a bootloader | `signBootloader` | core; services |
| Sign a firmware | `signApj` | core; e2e; signatures the same as ArduPilot's monocypher |

## Tools (P-TOOL-03)

| TP (`temp.cs`) | Ours | Proof |
|---|---|---|
| Bootloader Upgrade | `windows/firmware/tools.ts` | not proven |
| DFU Mode: reboot with 42, 24, 71, 99 | the same, after a question | not proven |
| APJ Tool: default parameters into an .apj (`Utilities/apj_tool.cs`) | `firmware.setDefaults` | core; services, on made-up firmware only |
| Download All Firmware: the files of `firmware2.xml` in the folder History, and the list with their places (`Utilities/Firmware.cs`) | `services/firmware/history.ts` | services, against a local server; e2e: only that it is in Tools and says it is offline. The real list: not proven |
| Decode Device IDs | `DeviceIds.tsx` | `packages/core/test/setup`; e2e |

## Faults of TP that are not repeated

- Any error while comparing checksums was reported as "No need to upload".
- A firmware for external flash was sent to a board without any.
- A damaged image was flashed as far as it could be unpacked, and images were padded with zeros to a wrong length.
- The board's answers to some writes and to the restart were not looked at; a CRC had 1 s.
- The scan refused board 33 with firmware 9, which the uploader allows.
- With several boards the first was taken without a word. Ports of other devices were written to.
- With no firmware for a board it went on to download an empty address.
- DFU Mode restarted the vehicle without asking.
- Download All Firmware closed its window before the files were there, and didn't say which failed. Ours waits, can be canceled, and doesn't fetch again what is current.
- Signatures used the wrong hash, so a bootloader refused them.
- The APJ Tool left the firmware's own checksums as they were, so the bootloader didn't start it.
- Signing a bootloader left older keys in its other places. Ours clears all ten first.

## Not ported, or different

- The list comes from firmware.ardupilot.org, not from TP's mirror.
- APM 1 and 2 (STK500), Parrot Bebop 2 (adb) and Solo (SSH). The manifest has nothing for the first; the last firmware for it is from 2016.
- `CV/ConfigSecure.cs`, which CubePilot's service needs, can't be reached in TP.
- Ctrl+Q for Dev: Dev is always one of the three.
- "Clean Drivers" is in `tools.md`.
- TP made an .apj with external flash and default parameters; such a file of ArduPilot's with the marks for them was not found to try.
