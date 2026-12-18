# 08. Platforms and packaging

## Targets

| Platform | Status in this project |
|---|---|
| Windows 10 and 11, x64 | First class. Parity sign-off happens here first because TP is a Windows application. |
| macOS, Apple silicon and Intel | First class |
| Linux x64 (Ubuntu LTS as reference), and arm64 if a ground station needs it | First class |
| Android and iPadOS tablets | **Not in this project.** Electron does not target them. `packages/core` and `packages/ui` are kept free of Electron and Node so a later tablet shell can reuse them. See D-15. |
| Browser tab | Not a target. The architecture allows a reduced build later (WebSerial and WebSocket links only; browsers cannot open raw TCP or UDP). |

## Platform-dependent features

TP relies on Windows APIs in places. Each needs a decision or a per-platform implementation. Nothing in this table may be silently dropped.

| Feature | TP on Windows | Windows | macOS | Linux | Notes |
|---|---|---|---|---|---|
| Serial ports | .NET `SerialPort` | Node serial library | same | same; user must be in the `dialout` group, say so on a permission error | |
| Flight controller USB drivers | `.inf` drivers in `Drivers/` installed by the MSI | Installer must install the same drivers | not needed | udev rule shipped with the package | |
| WinUSB devices | `ExtLibs/Comms/CommsWinUSB.cs` | libusb binding | libusb | libusb | P-CONN-09 |
| Bluetooth LE | `ExtLibs/Comms/CommsBLE.cs` (native library) | spike | spike | spike | P-CONN-08 |
| Video capture devices | DirectShow | Chromium capture | Chromium capture, camera permission | Chromium capture (V4L2) | `04-video.md`, Path B |
| GStreamer | Downloads GStreamer 1.14.4 zip on demand | D-08 | D-08 | system packages or bundled | `04-video.md`, Path A |
| LibVLC | `ExtLibs/Utilities/vlcrender.cs` | audit under P-VID-13 | | | Replace with GStreamer `playbin` if any input needs it |
| Joystick | DirectInput through SharpDX (`JoystickWindows.cs`) | spike: Chromium Gamepad API in a hidden window, or a native HID or SDL binding | same | same (`JoystickLinux.cs` reads `/dev/input/js*`) | Must keep sending while the main window is not focused. D-10. |
| Speech | `System.Speech` | Chromium `speechSynthesis` (OS voices) | same | `speechSynthesis` if voices exist, else spawn `espeak` or `festival` as TP does | Voice, rate and every call-out setting as TP |
| SITL | Cygwin builds downloaded from `firmware.ardupilot.org/Tools/MissionPlanner/sitl/` | same binaries | **no official binaries known; confirm.** Options in D-10. | native `.elf` from the manifest (`GCSViews/SITL.cs`, `CheckandGetSITLImage`) | |
| Log auto analysis | Downloads `LogAnalyzer64.zip`, a Python program frozen to an `.exe` (`Utilities/LogAnalyzer.cs`, sources in `LogAnalyzer/py2exe/`) | run the same exe | run the Python sources with a bundled interpreter, or port to TypeScript | same | D-10 |
| Custom GDAL imagery, GeoTIFF elevation | Native GDAL (`ExtLibs/GDAL/`) | GDAL as WebAssembly or a Node binding | same | same | D-10 |
| MAVFTP as a drive | Dokan (`ExtLibs/ArduPilot/MavFtpDokan.cs`) | keep with Dokan, or drop to the browser only | FUSE or none | FUSE or none | D-10. The MAVFtp page itself is cross-platform. |
| Firmware flashing | Serial bootloader, DFU, WinUSB | serial + libusb | same | same | Test every board family on every OS |
| Themed title bars and scroll bars | Windows APIs | Electron title bar overlay | native | native or custom | |
| GPU preference | Registry hint for discrete GPU | Electron GPU flags; verify the discrete GPU is used for the 3D map | automatic | flags | |
| Updater | MSI and file-level differential (`Utilities/Update.cs`) | see below | see below | see below | |
| Installer identity and data folders | TP_CHANGES "Installation & Data Folders" | see below | | | |

## Native modules

Electron apps with native Node modules need them built for Electron's ABI on each OS and architecture. Keep the list short, pin versions, and prebuild in CI. Expected: serial, USB, possibly BLE, GStreamer binding, possibly a joystick binding. Each is hidden behind a TypeScript interface in `packages/transports` or `packages/services` with a fake for tests.

## Packaging and updates

- Build with electron-builder or Electron Forge (pick one in Phase 0; record in an ADR).
- **Windows:** signed installer that installs the USB drivers; per-machine install; Start-menu folder; uninstall entry. A portable zip as TP ships.
- **macOS:** signed and notarised `.dmg` for both architectures; entitlements for camera, Bluetooth, USB and serial.
- **Linux:** AppImage and `.deb`; udev rules; desktop entry.
- **Channels:** stable and Dev, as TP. A development prerelease on each push to the development branch; a stable release on each push to the release branch; release notes listing every commit since the last release; `checksums.txt` and `version.txt` published (TP_CHANGES "Auto-Update Pipeline").
- **In-app updater:** checks the channel, shows progress in the shared progress window, verifies signatures and checksums. TP downloads only changed files; Electron updaters replace the application bundle, with block-level differential downloads on some targets. Accept that difference (D-14) or build a file-level updater.
- **Offline installs:** every release has a full offline installer. An air-gapped machine must be able to install, run and update from removable media. The updater accepts a local file.

## Data folders and moving from TP

TP keeps settings, logs, tiles, offline maps, elevation and caches in `ProgramData\TitanPlanner` and `Documents\TitanPlanner` (`ExtLibs/Utilities/Settings.cs`; `ExtLibs/Utilities/DataFolderMigration.cs` handles the move from Mission Planner's folders).

Next:

| Data | Location | Shared with TP? |
|---|---|---|
| Settings, profiles | The OS's per-user application data folder for Next | No. Imported once (below). |
| Tlogs, downloaded logs, missions, parameter files, recordings | `Documents/TitanPlanner` on every OS, same subfolders as TP | **Yes** (recommended; D-14). Operators find their logs where they always were. |
| Tile cache, offline map registry, elevation | Application data folder | Import by copy or by `.mappack` |

**First-run import:** detect a TP install; offer to import `config.xml` and profiles (map keys one to one), joystick settings, Dashboard layout, pinned modes, POIs, warnings, checklists, mission styles, signing keys, auto-connect list, and the tile cache. Show what was imported and what was not. Never modify TP's files.

## Localisation

TP has about 1,200 `.resx` files, holding the base strings and translations into more than fifteen languages (Korean, Ukrainian, Turkish, Kazakh Russian, Portuguese, Simplified and Traditional Chinese, Arabic, Indonesian, Japanese, German, French, Italian, Polish, Spanish, Azerbaijani and others).

- `tools/resx-to-json` extracts every string keyed by form and control name.
- Reuse a TP string wherever the new control has the same meaning, so the existing translations apply.
- New strings are English first and marked untranslated in other languages.
- Number, date and unit formatting must be locale-safe. TP fixed bugs on Turkish-locale systems (`.BIN` detection, mode changes by name) and locale-dependent NMEA rates; never compare or parse protocol text with locale-sensitive functions.
- Right-to-left layout for Arabic: TP's support is partial; match it, do not regress it.

## Security posture

The users include defence operators. Defaults:

- No network requests except those a feature needs (map tiles, elevation, parameter metadata, firmware manifest, ADS-B, update check, statistics if enabled). Each can be turned off; all are off in an "offline mode" switch.
- Signed releases; update signature verification; no remote code.
- The built-in HTTP server keeps TP's hardening and binds as TP does; the guided-mode endpoint is localhost only.
- Imported files (mission, parameter, `.mappack`, KML, plugins) are validated; archive paths cannot escape their folder.
- Dependency licences and a software bill of materials are produced by CI.
- See D-09 for usage statistics and D-18 for anything stricter a customer requires.
