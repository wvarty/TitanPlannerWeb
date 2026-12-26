# 11. Decisions needed, risks and known gaps

Things this spec cannot settle. Each decision has the options, a recommendation and when it blocks. Record the answer here and in an ADR.

## Decisions

| ID | Decision | Blocks |
|---|---|---|
| D-01 | Licence | Phase 0 |
| D-02 | Product name, app identity, coexistence with TP | Phase 0 |
| D-03 | Plugin model | Phase 0 (design), Phase 10 (build) |
| D-04 | Scripting | Phase 0 (spike), Phase 10 |
| D-05 | Map providers | Phase 2 |
| D-06 | 3D engine | Phase 0 (spike), Phase 7 |
| D-07 | Recording format | Phase 6 |
| D-08 | GStreamer distribution | Phase 0 |
| D-09 | Usage statistics | Phase 10 |
| D-10 | Windows-only and native-dependent features | per feature |
| D-11 | Web Tools pages | Phase 5 |
| D-12 | Interface Size setting | Phase 2 |
| D-13 | Brand assets | Phase 2 |
| D-14 | Data folders, updates, release hosting | Phase 10 |
| D-15 | Phone and tablet | `13-mobile.md` |
| D-16 | Test data and reference hardware | Phase 0 |
| D-17 | HUD details the mock leaves open | Phase 2 |
| D-18 | Customer security requirements | Phase 0 |

### Provisional answers

Building went ahead on the recommended options. None of these has been confirmed by Titan Dynamics; each is still open until it is.

| ID | Built as | Where |
|---|---|---|
| D-01 | GPL-3.0-only | `package.json` in every package |
| D-02 | "TitanGCS" (named so by the maintainer 2026-12-26; it was "Titan Planner Web" until 0.4.0), `com.titandynamics.titangcs`, own settings and data folders, installs beside TP | `apps/desktop/electron-builder.yml` |
| D-03 | A, TypeScript plugins | built: JS modules in workers, TP's samples ported (docs/adr/0013-plugins.md) |
| D-04 | A, Pyodide | built: bundled, offline, in a thread of the link process (docs/adr/0012-python-scripts.md) |
| D-05 | Every provider carried; those with restrictive terms are marked. The default is Google Satellite, as TP's is and as the maintainer decided (2026-12-26; Google Hybrid from 2026-12-18 until then) | `packages/services/src/tiles` |
| D-06 | A, three.js | not built yet |
| D-07 | MP4 where the platform encodes it, else WebM | not built yet |
| D-08 | A on Windows and macOS, C on Linux | not built yet |
| D-09 | By the maintainer (2026-12-26), in place of none: anonymous statistics are sent to PostHog, unless they are turned off, as TP's | `docs/adr/0019-statistics.md` |

### D-01. Licence

Titan Planner is GPL v3 (`COPYING.txt`), as is Mission Planner. This project ports TP's code function by function, so the result is, on any ordinary reading, a derived work and would also have to be GPL v3 when distributed: recipients get the source and the right to modify and redistribute it.

- **Option A (recommended): GPL v3.** Same position TP is in today. Check every dependency for GPL v3 compatibility (MIT, BSD, Apache 2.0 and LGPL are compatible; check anything else).
- **Option B: a different licence.** Would need a clean-room rewrite that does not read TP's or MP's code, which contradicts the method of this spec and the "no regressions" goal.

This is not legal advice. Have counsel confirm before the first external release, particularly for defence customers and export.

### D-02. Product identity

Named "TitanGCS" on 2026-12-26, by the maintainer. It was "Titan Planner Next", a working title, and from 2026-12-18 "Titan Planner Web", until 0.4.0. Nothing is brought over from an installed "Titan Planner Web" (until 0.4.0): only its makers had it. Still to decide: when TP is retired.

### D-03. Plugins

TP loads C# plugins (`.dll`, or `.cs` compiled at run time) against `Plugin/Plugin.cs`. A TypeScript application cannot load them. **This is the one unavoidable break**: any third-party or customer C# plugin stops working unless ported.

- **Option A (recommended):** a TypeScript plugin API with the same lifecycle and hooks (init, loaded, loop at a rate, exit; add Actions, FLY tabs, map layers and menu items; draw on the HUD; override HUD icon slots; subscribe to MAVLink messages; add port providers). Plugins are ES modules in a sandbox with declared permissions. Port every plugin TP bundles (`plugins/`, `Plugins/`) as first-party plugins. Publish a porting guide.
- **Option B:** additionally run C# plugins in a separate .NET process bridged to the app. Keeps old plugins alive but brings back a .NET runtime, and WinForms plugin UI still would not appear.

Before deciding, **inventory which plugins Titan Dynamics and its customers actually use.**

### D-04. Scripting

TP runs IronPython scripts (`Script.cs`, `Scripts/*.py`) with objects such as `cs` (state), `MAV` and `Script` helpers.

- **Option A (recommended):** Python through Pyodide (CPython compiled to WebAssembly) in a worker, with a shim that exposes TP's script objects and functions under the same names. Scripts that use only that API run unchanged; scripts that import .NET types (`clr`) need edits. Add TypeScript scripting on the plugin API as well.
- **Option B:** TypeScript only. Every existing script must be rewritten.

Verify Pyodide's suitability in spike S6 (start-up time, blocking `Script.Sleep`, offline packaging).

### D-05. Map providers

TP inherits GMap.NET's provider list (Google, Bing, Yandex, OpenStreetMap, ArcGIS, NearMap and others) plus custom, WMS and WMTS. Several of those services restrict tile access outside their own APIs or without a key, and the public OpenStreetMap tile servers have a usage policy that restricts bulk download. "Every provider TP has" is the parity requirement; whether each may lawfully ship enabled by default, especially with offline prefetch, is a question for Titan Dynamics.

- **Recommended:** carry every provider over; default to sources whose terms allow the use; require the user's own key or URL for the rest; keep custom, WMS and WMTS first-class so customers can point at their own imagery servers.

**Decided by the maintainer:** a new install starts on Google Satellite, as TP does (2026-12-26; on Google Hybrid from 2026-12-18 until then). No map is
marked as restricted in the interface, nor is its choice commented on (2026-12-20); `terms` in the provider list keeps the reading.

The Queensland Government imagery used in the mocks is sample imagery for the drawings only. Its licence terms were not reviewed. Do not ship it as a default provider without checking.

### D-06. 3D engine

- **Option A: port TP's Map3D to three.js (WebGL2).** TP's engine is about 40 files and its behaviour is specified in detail in TP_CHANGES; porting keeps every behaviour, the shared tile cache and offline use. More work.
- **Option B: CesiumJS.** A mature globe with quadtree terrain and imagery. Less engine work, but each of TP's specific behaviours (grid floor while loading, SRTM as the elevation source, the cache layout, clouds, haze, tile origins, idle rendering) must be reproduced on top of it, and some may fight the library.

Decide by spike S3. Leaning A, because the parity list is so specific.

### D-07. Recording format

TP records the HUD to AVI (`ExtLibs/Utilities/AviWriter.cs`). Chromium's recorder writes WebM, and MP4 on some builds. **Recommended:** record MP4 (H.264) where available, else WebM; do not reproduce AVI. Confirm nobody's workflow depends on AVI.

### D-08. GStreamer distribution

- **A:** bundle a current GStreamer with the installer on Windows and macOS (larger download; LGPL obligations: ship the licence, allow replacement of the libraries).
- **B:** download on first use, as TP does (smaller installer; fails offline).
- **C:** use the system's GStreamer on Linux.

**Recommended:** A on Windows and macOS, C on Linux with a bundled fallback in the AppImage. Offline installs must include it. Note TP pins GStreamer 1.14.4; move to a current release and retest every default pipeline (`decodebin3`, `rtspsrc` options).

### D-09. Usage statistics

TP sends anonymous usage statistics to PostHog with an opt-out, including per-flight summaries (vehicle type, firmware, board, frame, battery, distances). For defence users this may be unacceptable. **Recommended:** keep the module, make it opt-in, and provide a build flag that removes it entirely.

### D-10. Windows-only and native-dependent features

Decide for each: port, replace, or leave Windows-only for now.

| Feature | Recommendation |
|---|---|
| MAVFTP mounted as a drive (Dokan) | Keep on Windows if used; otherwise drop the mount and keep the MAVFtp page. Ask who uses it. |
| Log auto analysis (frozen Python program) | Run the Python sources under Pyodide if D-04 picks Pyodide; else bundle the frozen program per OS |
| Custom GDAL imagery, GeoTIFF elevation | GDAL as WebAssembly in the services process; spike |
| SITL on macOS | Confirm whether TP offers it. If not, it is not a regression; consider native macOS builds or a container later. |
| Joystick while unfocused | Decide by spike S5 |
| BLE library | Decide by spike S5 |
| LibVLC paths | Replace with GStreamer after the P-VID-13 audit |
| Garmin tracker home (`ExtLibs/TrackerHome/`) | Ask whether anyone uses it |
| Cygwin SITL console, Windows terminal features | Match behaviour, not mechanism |

### D-11. Web Tools pages

TP embeds vendor web apps (AM32 configurator, TitanLRS web flasher, Backpack, EdgeTX Buddy) that talk to hardware through WebSerial and WebUSB. Electron can grant those to an embedded view through its device-permission handlers. **Recommended:** embed in an isolated view with serial and USB permission prompts handled by the app, and an "Open in browser" button. These pages need the internet unless Titan Dynamics ships local copies.

### D-12. Interface Size setting

Proposed in the design: a setting from 85% to 150% that scales the whole interface. Not in TP. Accept or drop.

### D-13. Brand assets

Needed from Titan Dynamics: the official logo as vector (the mark in `design/icons/td-mark.svg` is a redraw from a PNG), app icon, splash, the Tornado and Proton vehicle icons, and confirmation that the Long Range Hooligans logo may ship (TP ships it).

### D-14. Data folders, updates, hosting

- Share `Documents/TitanPlanner` with TP for logs and user files, or keep fully separate? Separate, by the maintainer 2026-12-26: `Documents/TitanGCS`, and the import copies TP's files.
- Accept Electron-style whole-bundle updates in place of TP's changed-files-only updates (recommended), or build file-level updates?
- Where are releases hosted; who holds the Windows signing certificate and the Apple developer account?

### D-15. Phone and tablet

It was: the brief mentions Android "maybe", Electron cannot produce it, and nothing was to be done but to keep `core` free of Node, Electron and the DOM.

**Answered by the maintainer, 2026-12-26: it is built, Android first.** `13-mobile.md` has the design (the 42 screens in `reference/mobile/`), the rules of touch, the links and the order of work; the rows are P-MOB in the parity matrix.

- On its own, with a TitanLRS TX module on the device's USB, or joined to a laptop that runs TitanGCS.
- It starts from the browser app (`apps/web`, `docs/adr/0015-browser.md`): the same interface, link host and services, with native parts where a browser has none.
- Mouse and keyboard keep today's layout and behavior. Disarming is the one thing that behaves differently on touch.
- Not in it: iPhone, and SITL, Python scripts, firmware upload and plugins on a phone.

Still open, in `13-mobile.md` under Open: the shell and the USB library (Capacitor and `usb-serial-for-android` are the recommendation, to be checked and recorded in an ADR in Phase 1), the lowest Android version, how the app is given out, and what only a real device can tell.

### D-16. Test data and reference hardware

Needed from Titan Dynamics: real tlogs and dataflash logs from each airframe; mission, fence, parameter and `.mappack` files; a PPS export; the list of flight controllers, radios, cameras, controllers and laptops to certify against; the reference laptop for the performance budgets.

### D-17. HUD details

- When the HUD is popped out it has no top bar above it, so no flight mode. Proposed: show the mode in the pop-out's title strip.
- The mock draws a subset of TP's HUD elements (`06`, section 1 lists the rest). Their placement in the new style needs a design pass and sign-off before Phase 2 closes.
- No mock shows the grey "joystick off" chip in a real top bar; it is defined on the `Colour` board only.

### D-18. Customer security requirements

Ask early whether any customer requires: no outbound connections at all, FIPS-validated cryptography, a specific OS hardening baseline, a software bill of materials, source escrow, or accreditation evidence. These change packaging and dependency choices.

---

## Risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| The size of the port | TP is about 7,500 files. `MAVLinkInterface.cs`, `CurrentState.cs`, `FlightData.cs`, `FlightPlanner.cs` and `MainV2.cs` are each thousands of lines with behaviour that is nowhere documented. | Port by region with a ledger; the oracle; the Phase 11 menu-by-menu audit; pilots using it from Phase 2 |
| Behaviour hidden in designer files and event wiring | WinForms puts logic in `.Designer.cs`, `.resx` and event handlers | The audit script that extracts every control and menu item |
| "No regressions" is unprovable by inspection | A missed behaviour shows up in the field | Proof per parity row; side-by-side flights; keep TP installable beside Next |
| Video latency or CPU through raw frames | Could miss the budget at 1080p | Spike S1 before commitment; H.264 fast path as fallback |
| Native modules across three OSes and two architectures | Build breakage, signing, notarisation | Few modules, prebuilt in CI, fakes for tests |
| Safety of command paths | A duplicated or misrouted command can crash an aircraft | Single command path, no silent retries, explicit vehicle target on every command, confirmation before switching to an armed vehicle, SITL tests for every command |
| Firmware flashing | A bad flash bricks a board | Port the protocol exactly; simulated bootloader tests; verify-after-write; hardware matrix |
| 3D map performance in WebGL | TP's engine is tuned for native OpenGL | Spike S3; performance tests on integrated GPUs |
| Floating point and units | JavaScript numbers are 64-bit; TP mixes `float` and `double` | `Math.fround` where TP uses `float`; oracle tolerances per field |
| Drift from TP while the port is under way | TP keeps shipping | Pin the reference commit; diff `CHANGES.md` on each TP release and add rows |
| Agent context limits | Large files and long phases | Small parity areas, checklists reviewed before code, ledgers |

---

## Known gaps in this spec

Stated so nobody mistakes the package for more than it is.

1. **The parity matrix is not exhaustive.** It was built from TP's `CHANGES.md`, the folder structure and a read of the main files. It was not checked against every menu item, dialog and setting in every form. Upstream Mission Planner features the fork did not touch are represented only at the level of pages and tools. The Phase 11 audit exists to close this.
2. **Not every screen has a mock.** No mock for: Heli Setup, Log Browse, FFT and Spectrogram, Geotag Photos, plugin manager, map cache, Propagation settings, 2D Map Settings, 3D Map Settings, the gimbal video window, the small link windows, Mission Command List, signing, the firmware picker's filters, the Swarm formation tools, antenna tracker windows, and several CONFIG and Advanced pages. They follow the nearest mocked pattern.
3. **Responsive layouts are drawn for FLY and one SETUP page only.** PLAN, CONFIG, the rest of SETUP and the pop-up windows at 1024 px and below follow the rules in `05` but were not drawn.
4. **The mocks show sample data.** Vehicle names, parameters, coordinates and tool counts are illustrative. Where a mock and TP disagree on content, TP wins.
5. **The mocks were checked in a headless browser at their drawn size.** The light theme and the most recent changes were reviewed as rendered images, not in the design tool's viewer.
6. **Library names are recommendations from general knowledge**, not from a review of their current releases. `CLAUDE.md` rule 6 requires checking each.
7. **Line numbers in `MainV2.cs`** are approximate and will drift; search for the named symbols.
8. **Some TP source paths point at a folder or a likely file** where the exact class was not confirmed. All paths were checked to exist in `reference/tp-file-index.txt`; whether each is the best starting file was not.
9. **Platform claims about macOS SITL, BLE and joystick behaviour** are flagged as needing confirmation, not established.
10. **Performance budgets are proposals.**

## Found while building

Things in Titan Planner, or between it and ArduPilot, that the port had to take a side on. Each is open for Titan Dynamics to settle.

| ID | What | What the port does |
|---|---|---|
| F-01 | **Set Altitude does nothing on a Copter.** TP's button sends a mission item with `current` 3. ArduCopter 4.7 accepts it and ignores it (seen in SITL), so the pilot is told it worked. Plane acts on it. | A Copter in Guided mode flies to the new height, sent as a Guided target. In another mode the button says why it can't, in place of reporting success. Other vehicles get what TP sends. |
| F-02 | **The map's menu hides two of its items.** TP's `ArrangeMapMenu` leaves "Takeoff" and "Flight Planner" out of the FLY map's menu, though both exist and work. The mock shows them. | Shows both. |
| F-03 | **2D Map Settings pairs two lines with the wrong boxes.** "Direction to WP" and "Target Heading" each turn off the other's line (`GMapMarkerPlane.cs` draws `DisplayNavBearing` green and `DisplayTarget` orange; the window has them the other way round). | Fixed: each box turns off the line beside it. |
| F-04 | **The distance-to-home balloon has no unit**, and it is measured from 0, 0 before the vehicle has a home. | Shows the unit, and nothing until home is known. |
| F-05 | **TP's theme editor edits WinForms colors**, which this interface doesn't have. | Not ported. Dark and light come from the design tokens. |
| F-06 | **TP sends usage statistics and crash reports** unless they are turned off. | Sends usage statistics too, under TP's opt-out `analyticsoptout`, in SETTINGS, General (D-09, `docs/adr/0019-statistics.md`). No crash reports. |
| F-07 | **The order of Messages.** TP at the pinned commit puts the newest at the bottom; the mock has it at the top. | Newest at the top, as in the mock. |
| F-08 | **The OSD page writes when it is left**, by a box that is on by default. | Replaced by TP's later Write changes live, which is off by default: nothing is written by itself until it is ticked. |
| F-09 | **Copter Basic Tuning writes 400 ms after a slider moves.** The mock has Write Params. | Waits for Write Params. |
| F-10 | **Mount as Drive (Dokan)** on MAVFtp needs a Windows kernel driver. | Not ported. Whole folders download and upload instead. |
| F-11 | **Standard Params and Advanced Params** are hidden by every layout TP has. The mock and P-CFG-04 have them. | Taken out, by the maintainer: there is one page of parameters, called Parameters as in TP (`Strings.resx` FullParameterList). |
| F-12 | **Video recordings are AVI in TP.** | MP4 or WebM (D-07). |
| F-13 | **TP downloads GStreamer as a zip that nothing signs or sums.** | Not downloaded and not bundled (D-08 is open): an installed GStreamer is found or its path typed, and the window says what is missing. UDP, RTSP and MJPEG play without it. |
| F-14 | **OpenStreetMap's tile policy forbids bulk downloads.** TP offers them. | Offered as in TP, one tile at a time and with a warning. Whether to switch it off for OpenStreetMap is open (D-05). |
| F-15 | **Dead map addresses.** YandexMap's and the Google China maps' hosts no longer exist. | Still listed, so that tiles in a cache show. |
| F-16 | **GDAL.** TP reads whatever GDAL does. | GeoTIFF heights and 8-bit GeoTIFF pictures are read; other formats and world files are not (D-10). KML Overlay has no .dxf or .gpkg. |
| F-17 | **The 3D map's imagery** is always Google satellite in TP. | The map chosen for 2D. |
| F-18 | **Clean Drivers and Translation Editor**, a Windows driver removal tool and an editor of TP's .resx files. | Not ported. |
| F-19 | **Log Browse's X axis by line number.** | Not ported: it is by time, and the table has the line numbers. |
| F-20 | **View Log** after a flight opens the UAV Log Viewer web page in TP. | Opens Log Browse. |
| F-21 | **Map Logs** writes an image file beside each log in TP. | Not written: the Log Index draws the same track itself. |
| F-22 | **Review Log [Legacy]**, TP's older log window. | Not ported: Log Browse does what it did. |
| F-23 | **"1,500" in a field that takes decimals** is 1.5 in TP. It may be an altitude. | Refused, and the field says to type 1500 or 1.500. "12,34" and "0,135" are read as in TP. |
| F-24 | **A script's RC override on Abort.** TP leaves it in place; the vehicle keeps the script's last values until ArduPilot's `RC_OVERRIDE_TIME` runs out. | As in TP. Giving the channels back on Abort is a small change, if wanted (docs/parity/safety.md). |
| F-25 | **Signing keys at rest.** | Encrypted, with the secret in a file beside them: it protects a copied key file, not against a program run as the same user. Electron's safeStorage (the system keychain) would be stronger. |
| F-26 | **TP's Shortcuts plugin is on in a fresh install**, as in TP: Alt+T takes off and Alt+0 sets the throttle to 1000, each from one key press. | As in TP. Turning it off by default is a one-line change, if wanted. |
| F-27 | **Dashboard tiles the default layout gives no color.** TP gives each a random color from `colorsForDefaultQuickView` (FlightData.cs 300, 6623), so they change at each reset. | Taken from TP's list in turn, without Blue (unreadable on dark), so they stay the same. |
| F-28 | **The gear icon.** The spec's `gear.svg` is a circle with rays, the same shape as `sun.svg`, so the map settings buttons read as the theme switch. | The gear is drawn as a cog with teeth, and the 2D and 3D map settings buttons use a wrench. |
| F-29 | **TitanLRS radios as vehicles.** TP lists every component that sends a heartbeat as a vehicle (`MAVLinkInterface.cs` 876), so a TitanLRS TX (component 241) and receiver (68) show as "Uart bridge" and "Telemetry radio" among the aircraft, and can be what a connect picks when they start before the autopilot (two heartbeats from compid 1, or four from any other). | Decided with the maintainer: a component whose heartbeat has `MAV_AUTOPILOT_INVALID` and "TLRS" as its custom_mode is part of the link. The Connection panel shows it in its link's card, as "TitanLRS TX" or "TitanLRS RX", not under Vehicles, and the top bar does not count it. It is still chosen with Switch To, for its parameters, as in TP, and Switch To reads them when none have been read yet (TP's background loader takes only autopilots with MAVFTP, `VehicleParamLoader.cs`). A connect waits for the aircraft when one is heard, and a radio is chosen by itself only when it is all there is (the bench). Write Params to a radio asks first while an aircraft on the same link is armed. No firmware change. |
| F-30 | **"Ask before switching to an armed vehicle".** The mock's Connection panel has this box, and a question before a switch to an armed vehicle; TP has neither, and switches at once. | Removed by the maintainer: Switch To switches at once, as in TP. |
| F-31 | **FLY's panels and the Connection panel.** The mocks run them square to the window's edges, unlike the panels of every other screen. | By the maintainer: rounded and spaced as everywhere, 6 px corners and 6 px between panels and at the right and bottom edges. |
| F-32 | **The HUD's grid on the ground.** TP added it after the reference commit, on 18 December (`c69708a7e`, `TitanHud/HudPainter.cs` DrawGroundGrid), as a part of its new Titan HUD style; its Legacy style has none, nor have the mocks. | By the maintainer: ported, onto the HUD of the mocks, and drawn also before home is set and with no vehicle, where TP has none. It had a switch, 3D Ground Mesh in the HUD's right-click menu, which the maintainer took out again: the grid is always drawn. The rest of the Titan style, and the HUD Style menu, are not ported. |
| F-33 | **The link's bars and quality on the HUD.** TP and the mocks have them at the HUD's top right, as well as in the top bar. | Removed from the HUD by the maintainer: the top bar shows them. The CPU message stays. |
| F-34 | **The HUD's cross-track error and turn rate marks.** TP shows them, and its HUD plugin's X-Track turns them off. | By the maintainer: off by default. Cross-Track and Turn Rate in the HUD's right-click menu turns them on, in place of the plugin's X-Track. Later: X-Track in HUD Items in every style, as TP has it, on until it is unticked; Snipes' own switch is gone. |
| F-35 | **Network and Bluetooth links in the Connection panel.** The mocks list a row with a field for each kind while nothing is connected, and a line of links that open one of those rows once something is. | By the maintainer: neither; they need not all be on the screen, and no window opens. A button as wide as the list, + Add link, stands under the last endpoint, with and without a link. The kind chosen in its menu is added to the list as a card with its address, Connect and Remove, any number of times; it goes when it has connected. |
| F-36 | **A new vehicle beside a lost one.** TP has one connection on its button, and a connect replaces it. Here a connect never took the commands from the vehicle chosen, also when that one's link was lost. | By the maintainer: when the chosen vehicle's link is lost and it was disarmed, the next vehicle connected is chosen, and the lost link is dismissed. One that was armed stays chosen, with its card, until a person presses Switch To. |
| F-37 | **Terrain under a leg of thousands of km.** TP samples the ground along the whole route, so a home left on another continent loads every tile between. | The profile asks for no ground under a leg over 500 km and says so. A home further than that from the mission is left out of the profile, with its distance shown; altitudes still count from it. **Load Anyway** loads it all, as TP does, until the plan has no leg over the limit. |
| F-38 | **Show the distance to home.** TP's balloon is at the pointer and says how far the pointer is from home. | By the maintainer: a tooltip that is always beside the selected vehicle and says how far the vehicle is from home. Off by default. |
| F-39 | **TP's `development` since the pinned commit.** Up to `43e057b72` (2026-12-22) it has a new interface, HUD and layouts beside its new functions. | The functions are brought over: motor reversal, Add Above and Add Below, SITL's options, the 3D map's fence, POIs and rally points, trends, live OSD writes, the EKF's lights. The look, the layouts and what TP took away with them (the Swarm tab, Stacked Orbit, buttons of Actions) are not: this app keeps its own. |
| F-40 | **TP's new dashboard** keeps its tiles as JSON in `Dashboard_Tiles`, with levels below or above a value, a warning sign, bars, a trend, and time as a clock. | By the maintainer: ported as it is (P-DEV-01), with its window and its menu. What TP's has no more went with it: rows and columns by hand (Set View Count), the gauge (read as a bar), scale and offset, and the menu's Move entries. The unit button on a tile, which TP's has no more either, stays in every theme, by the maintainer (2026-12-26). An old `dashboardItemN` layout is read once, as TP reads it. The tab strip keeps More, where TP wraps its tabs into a second row. |
| F-41 | **The motor guide in a window of its own.** | The Read the Guide link stays: it opens in the browser. |
| F-42 | **The HUD.** The mocks have their own; TP has two styles, Titan (its default) and Legacy, and a right-click menu. | By the maintainer: TP's HUD as it is, both styles with its menu, Titan the default. This takes back F-32, F-33 and F-34: the grid, the link's bars and the marks are TP's again. What differs from TP on purpose is in `docs/parity/fly-hud.md`. |
| F-43 | **The theme.** The mocks' tokens have a blue accent. TP's colors are a `.mpsystheme` file, `TitanDynamics` by default. | By the maintainer: the colors come from TP's theme files: its default (orange accent, primary buttons in it) and any other `.mpsystheme`, loaded in CONFIG, Planner. A dark theme keeps this app's light side. Not taken from a file: the progress bar's three colors, mouse over and down, the disabled button, CurrentPPM, the graph's pane and legend, rich text, the icon set, the terminal. No theme editor (F-05). |
| F-44 | **The screens' bar with a vehicle there.** Fixed at the left in the mocks. | By the maintainer: fixed only while nothing is connected. With a vehicle the page has its room, and the bar comes in over it as glass: from the T logo, the window's left edge, or the keyboard. |
| F-45 | **The Connection panel.** Pushes the page aside in the mocks, and has Open a Tlog. | By the maintainer: it lies over the page, as glass. Open a Tlog is in the Logs tab alone. It stays open while the page is used: its button in the top bar and its Close take it away. Its button in the top bar has no arrow and no link quality: the dot and the vehicle's name. |
| F-46 | **What lies over a map.** Solid panels in the mocks. | By the maintainer: dark glass with what is behind blurred (`--glass-dark` 40 %, `--glass-deep` 50 %, `theme/glass.css`). No range circles (1, 5, 10 km) round the vehicle. |
| F-47 | **The window's title bar on Windows.** The system's. | By the maintainer: the page's top bar is the title bar, and Windows draws its three buttons over its end. Other systems and the pop-outs keep their own. |
| F-48 | **PLAN's list.** A table in TP and the mocks. | By the maintainer: cards, one under the other, dragged into their order. What the table's cells and its menu did is on them (`docs/parity/plan.md`). Mission, Fence and Rally are chosen in a control of their own across the top of the list's panel, the chosen one in the accent as TP's; a plan that isn't written to the vehicle yet has no mark on its name, and its tip says so. The map's buttons are in TP's colors: files and Read in the accent, Write in red. The list takes half of the screen at most, and the zoom bar runs from under the map's own choice down to the terrain profile. |
| F-49 | **What is drawn on a map.** The mocks draw the mission white with a dark edge, in their own colors. | By the maintainer: TP's colors for all of it: the mission style's (yellow lines, markers in the colors of TP's pins), the fence's pink, red and blue, the rally point's purple, polygons and their corners in the theme's accent, GMap.NET's blue selection box, the survey's yellow and red (`docs/parity/plan.md`). |
| F-50 | **The 3D map.** TP has an orbit camera too; ours had a HUD Overlay button on the map. | By the maintainer: Chase and FPV alone, and the overlay is switched in the map's settings. |
| F-51 | **The last vehicle left.** After a disconnect no vehicle was chosen though one was left. | By the maintainer: the one that is left is chosen. The Connection panel's Swarm link is there only with more than one vehicle. |
| F-52 | **Status.** A table of names and values. | By the maintainer: groups of small pills, each value in the accent. |
| F-53 | **ADS-B popups.** | By the maintainer: smaller, closed by their own ×, with the distance and the difference in altitude first. |
| F-54 | **SETUP and CONFIG pages.** Each stands in a card in the mocks. | By the maintainer: on the window's ground, with no card. The list at the left is a rounded card on both. A second panel (a parameter's details, Tuning's side) is a card of its own. Accel Calibration shows its six positions three by two with TP's pictures; Serial Ports is a card for each port; Servo Output has no button to Control Surfaces, the next page. |
| F-55 | **The mode list.** | As TP's, but for its Pin All under Configured modes, which by the maintainer (2026-12-26) is not shown and always on: the configured modes are in the toolbar. A diamond for the toolbar and a star to keep a mode near the top. The mode button is as wide as its mode's name. |
| F-56 | **New network links.** One field for "host:port", and "Listen on" before a UDP port. | By the maintainer: a port for UDP; a host and a port for TCP and UDP client. An address pasted with its port fills both. |
| F-57 | **Texts.** | By the maintainer: the shortest wording everywhere, and no sentences that explain: "No serial ports", "Connect a flight controller to begin". What is plain is not said: the Connection panel says nothing of where commands go while a vehicle is chosen. |
| F-58 | **A UDP port of the AutoConnect list, after its link is closed.** TP listens on it once: nothing connects there by itself again until TP is started anew. | Fixed here: it is listened on again, and a link is made for a sender that wasn't there as the link was closed, or for one of those after 5 s of silence. A link closed by hand stays closed while its vehicle goes on sending (`docs/parity/connections.md`). |
| F-59 | **HELP.** TP's Help has Check for Updates, and ours had the keyboard shortcuts as well. | By the maintainer: neither on HELP. Updates are in CONFIG, TitanPlanner; the shortcuts are found in Search everything. And (2026-12-26) no About: HELP is the guides, with Open Log Folder, Show Console and the debug log under them as "Something wrong?"; the version is with the updates in SETTINGS, the open source licenses are found in Search everything, and Import from Titan Planner is in SETTINGS, General. The keyboard shortcuts are on HELP again, under the guides, and no longer in SETTINGS. |
| F-60 | **Zooming the FLY map while it follows the vehicle.** TP zooms about the pointer always (`MouseWheelZoomType.MousePositionWithoutCenter`), so the vehicle leaves the middle and is brought back. | By the maintainer: about the middle, where the vehicle is, while Follow is on; about the pointer once the map was dragged or Follow is off. |
| F-61 | **Link Stats.** TP's is a window of its own; ours was a window in the page with a button that moved it out. | As TP's latest (`ConnectionStats.cs` at `eb0ba7f0d`): Download and Upload side by side over the graph, whose lines say their least, most and mean. By the maintainer (2026-12-26, in place of a window of its own from the start): it opens in the page, and its button moves it out to a window, or a tab in a browser. No Start over button, as TP has none now. |
| F-62 | **A third HUD style.** TP has Titan and Legacy. The HUD of the mocks, which this had before them, went with F-42. | By the maintainer: it is kept as **Snipes**, between Titan and Legacy in HUD Style, drawn as it was, with its GPS marks, its brown ground and its 3D Ground Mesh switch. Its cross-track error and turn rate marks are X-Track in HUD Items (F-34). `docs/parity/fly-hud.md`. |
| F-63 | **Load waypoints on connect.** Off in TP until it is ticked (`loadwpsonconnect`). | By the maintainer: on until it is turned off, so the maps have the vehicle's mission after a connect as they have its fence and rally points. |
| F-64 | **Double-click to go there, Click on a waypoint to go there.** They were in CONFIG > TitanPlanner > General and in the 2D map's settings. | By the maintainer: in 2D Map Settings alone. |
| F-65 | **Rally points and POIs on the 3D map.** A black hexagon with its number, and a pin. | As TP's (`Controls/Map3D/Overlays/PointsOverlay.cs`): the 2D map's pictures, the purple disc with a white R and the disc in the POI's color (`GMapMarkerRallyPt.Draw`, `GMapMarkerPOI.Draw`). |
| F-66 | **SETUP and CONFIG.** Two screens, as TP's two tabs; CONFIG's last page is the planner's own settings. | By the maintainer: one screen, whose sections are **Hardware** (TP's Mandatory Hardware), **Software** (TP's CONFIG pages, in TP's order: `packages/ui/src/config/index.ts`) and **Optional** (TP's Optional Hardware). Which are open is kept under TP's keys, `MenuOpen_ConfigMandatory` and `MenuOpen_ConfigOptional`. The TitanPlanner page is the screen **SETTINGS**, whose button, a gear, is at the foot of the rail under the theme's; TOOLS is above the theme's. F4, TP's key for CONFIG, opens SETUP. The password protects SETUP and SETTINGS. A plugin's page for either of TP's two tabs is under Plugins in SETUP. |
| F-67 | **Themes.** F-43 had them from TP's `.mpsystheme` files. | By the maintainer, in place of F-43: themes are this app's own, in JSON with tokens, for more than colors: the side panels, the dashboard's tiles and the HUD too (`docs/themes.md`). Titan Dynamics looks as it did; **Snipes** is the look this had before F-43. TP's theme files are no longer read, and Burnt Kermit and High Contrast are gone. The person's own go in the data folder's `themes`. Both share the pages' layout and the waypoint cards. Choosing a theme shows its HUD; a style chosen after that stays until the next theme. |
| F-68 | **SITL while a simulator runs.** Its options are off and what runs, with Stop, is under them (TP `SITL.Layout.cs` ShowRunning greys the rest). | By the maintainer: what runs and its Stop are at the top of the side panel, as is how a start goes, and the options under them are blurred until it is stopped. |
| F-69 | **The FLY map's right-click menu.** F-02 showed Takeoff and Flight Planner, which TP hides; the items were in title case and in the mock's groups. | By the maintainer: TP's menu as it is at `b96e9ae08`, item for item and in its words (`docs/parity/fly-map.md`). This takes back F-02. Two items are ours, in Misc and only where they are of use: Takeoff with a copter, which TP hides for being shown with every vehicle, and Stacked orbit here while several vehicles are connected, since the swarm is kept here. After Misc a fresh install has nothing, as TP's own build: Dowding's two items are there while Dowding is enabled, and the ports of upstream's example plugins (LED, Mass, Setup other positions and the rest), which TP no longer ships, are off until they are turned on in Plugins. TP's Stats, which is in its Misc, is not ported. |
| F-70 | **Web Tools pages.** A title, the address, Reload and Open in the browser over the site. | By the maintainer: the site alone, over all of the page. A page that does not load still says so, with Retry. |
| F-71 | **The Logs tab's two pages.** TP has tabs under the page. | By the maintainer: under the page, with PLAN's control for Mission, Fence and Rally, as wide as its two names. |
| F-72 | **Home on the SITL map.** A home picture in a square. | By the maintainer: the mark the other 2D maps have for a mission's home, the square with its H (`map/MissionLayer.tsx` HomeMark). |
| F-73 | **Two more themes.** Titan Dynamics, Snipes and Recon come with the app. | By the maintainer: Glacier and Neon Dusk too, both Titan Dynamics in other colors (`docs/themes.md`, `packages/core/data/themes`). Neither changes what a control does or where it is. The Theme list has them in the order the maintainer gave, by a place each theme's file asks for (`order`): Titan Dynamics, Snipes, Recon, Burnt Kermit (F-76), Glacier, Neon Dusk. A theme's own `theme.css` names tokens and never its palette, which is no variable there; a test holds the app's themes to it. |
| F-74 | **The Recon HUD's colors under another theme.** It had its own under every theme: a dark picture, white marks and the signal green (`12-recon-theme.md`), so that under Titan Dynamics or Snipes it was the one HUD that took nothing from the theme. | By the maintainer: it is in the theme's HUD colors (`hud.text`, `hud.target`, its sky and ground, its outline for the casing), and as it was under the Recon theme, whose file now has those values. `base` has `hud.recon.*` as references to the theme's HUD tokens; a test holds both. |
| F-75 | **The wind on the Titan HUD.** TP draws it until Wind is unticked in the HUD's HUD Items. | By the maintainer: off until it is ticked, on the Titan HUD alone. Its tick there is a setting of its own (`HUD_TitanWind`), since TP's `HudItems` lists only what is hidden and is one list for every style; in Snipes and Legacy Wind is TP's still. HUD Items is in the HUD's menu itself for this, as it is in TP now, and no longer the port of upstream's plugin (`docs/parity/fly-hud.md`). |
| F-76 | **Burnt Kermit.** F-67 took it away with the reading of TP's `.mpsystheme` files. | By the maintainer: back as a theme of this app's own (`packages/core/data/themes/burnt-kermit`), made to look as Mission Planner does: the colors of `BurntKermit.mpsystheme` by the names F-43 read them under (BGColor the panels, ControlBGColor the controls, BSVButtonAreaBGColor the window, ButBG the accent and BannerColor1 what is chosen, the HUD's five), `MyButton.cs`'s buttons (lime to pale, dark green text, an edge, the dark wash when pointed at, pressed or off), the Legacy HUD, and tiles as a number under its name. Its light side is this app's grays with the same greens. In the Theme list it is after Recon and before Glacier. Buttons whose text warns in red keep the app's ground, so that red is not on green. |
| F-77 | **Finding a joystick.** ADR 0008 has them read by Chromium's Gamepad API, which lists one only after something on it was pressed. TP lists one as it is plugged in, and has its icon on the bar then. | With a real one (an Xbox controller on Bluetooth) it was not listed, and so not recognized. HID lists them now, at once, and the Gamepad API reads them still: read by HID, a joystick that sends nothing at rest would have no known state (ADR 0008, the addition of 2026-12-25). One that is found and not read yet says to press a button. Its name is HID's; settings saved under Chromium's name for it are still its own. |
| F-78 | **The 3D map's markers.** TP's 3D map has pictures of its own for waypoints, home and where Guided goes (`wp_3d`, `wp_3d_alt`: a ring that turns, a yellow reticle), and only its rally points and POIs as the 2D map's. | By the maintainer: all of them as the 2D map's, so that the two maps match: a waypoint's disc in the color of its kind or the theme's, with its number; home's square; the one flown to larger, in the active color where markers are not colored by kind; those before it done; Guided's G in the active color (`map3d/engine.ts`, `gl/atlas.ts`). As on the 2D map, only in Auto is a waypoint flown to. |
| F-79 | **Home on the Titan HUD.** TP writes HOME before its arrow and distance (`HudPainter.cs` DrawNavigation). | By the maintainer: H. |
| F-80 | **One map.** TP has a 2D map (`FlightData.cs` gMapControl1) and a 3D map apart (`Controls/Map3D`), each with its settings window; so had this. | By the maintainer: one map, MapLibre's, and one scene, always 3D, with the ground's heights (the elevation service's, as Terrarium tiles) and a sky. 2D is its camera straight above, with next to no perspective; the 3D button, or a drag with the middle button, tilts it. Nothing has a 2D version of its own. FLY has 2D, 3D, Chase and FPV; PLAN has 2D and 3D. The middle button turns it, with Shift it moves it and with Ctrl it zooms; two fingers on a trackpad turn it, unless Trackpad controls is unticked. Every change of view is flown. Follow holds the vehicle itself in the middle and only its button ends it: TP's map stops following when it is dragged. TP's Rotate the map to follow the vehicle (`CHK_maprotation`) is gone: the views with a vehicle turn with it, and a compass beside Follow turns the map north up again. So are Show the distance to home (`CHK_disttohomeflightdata`: the dashboard has it) and the 3D map's Camera Dist and Camera Height: Chase starts behind the vehicle by the model's size every time, and a drag and the wheel move it. One Map Settings window has both, the 3D map's under 3D. Nothing on the tilted map is flat but what is drawn on the ground: waypoints, rally points, the legs, the trail, the fence (as walls), the vehicles and the aircraft around (as models) are at their height. The 3D Map tab and its window are gone. Smooth Movement, the 3D map's, eases the vehicles on the map from above too. Not carried over yet: clouds, the HUD over the map, Stats For Nerds. `docs/parity/map3d.md`. |
| F-81 | **A camera for simulated vehicles.** TP has none. | By the maintainer, from the maintainer's own ardupilot-sitl (`sitl_video.py`, `sitl_gui.py`): each vehicle on the SITL screen has a camera in its nose, drawn from satellite pictures and terrain and served as RTSP, with that tool's options (Analog 480p, Digital 720p or 1080p, 15 to 60 FPS, the port, the analog signal's noise). On with one vehicle until it is ticked off, and played on the HUD once it runs; a swarm's are off until each is started. It is drawn in the app itself (WebGL and the browser's H.264 encoder), with nothing to install. Where its port is taken it has the next free one, unless that port was typed for it while the vehicle runs. The simulator runs with `--enable-fgview` for it: what it sends FlightGear says where the vehicle is, without using a MAVLink connection. As in that tool the stream can be watched from other computers on the network. |
| F-82 | **The dashboard's rows.** TP's leaves each tile nearest twice as wide as high (`Controls/Dashboard.cs`), with full rows only for an even number of tiles: fifteen in a panel twice as wide as high are 4, 4, 4 and 3, the last three wider. | By the maintainer: rows of the same length wherever that is not much further from that shape (fifteen there are five rows of three); where they can't be, the rows differ by one, the longer ones first. |
| F-83 | **A theme and the vehicle on the map.** A theme could have an arrow drawn over the map in place of the vehicle (`"map": { "vehicle": "arrow" }`, `spec/docs/12-recon-theme.md` E8), which Recon had, white. | By the maintainer: a theme does not say what a vehicle is drawn as, nor in which color. It is its model in every theme, in the color of Map Settings. The key is still read from a theme's file and nothing is drawn by it; its tokens `map.vehicle.arrow`, `arrowEdge` and `arrowSize` are gone. A picture the person chose for the vehicles is still drawn in the model's place. |
| F-84 | **Two of TP's defaults.** TP's plan panel is under the map until Switch Docking is pressed (`FP_docking`), and the vehicle's lines on the map are 500 px long (`GMapMarkerBase_length`). | By the maintainer: on a new install the plan panel is beside the map, and the lines are 300 px. A third of the same kind: TP's HUD Overlay of its 3D map is off until it is turned on (`map3d_hud_overlay`), and here the HUD is over the view from the vehicle until it is turned off. |
| F-85 | **The flight path and a vehicle without a fix.** TP adds to the path each place that is not exactly 0, 0, armed or not (`FlightData.cs:5164`): a vehicle that says a place near 0, 0 before its fix has a line drawn across the map to where it is. | By the maintainer: the path is of the armed vehicle only, as TP's 3D trail was; a place near 0, 0 is left out, and from one more than 2 km off the path starts again. |
| F-86 | **Status and Gauges beyond TP's.** TP's Status tab lists the values and no more (`Controls/StatusControl.cs`), and its Gauges tab has four gauges that cannot be changed (`FlightData.Designer.cs`). | By the maintainer: a status value that is pressed has its graph beside the list, the inspector's own; the gauges can be taken out and others of any status value put in (setting `Gauges_List`), TP's four being what is there until then. |
| F-87 | **The Snipes HUD's layout.** The mocks have its tapes 14 px in from the sides under a heading scale as wide as the HUD, their captions over them and the ground speed and climb under them, the cross-track's scale at the top left, and the roll scale, ladder and wings at the sizes of `spec/design/mocks`. | By the maintainer, who has it laid out as an aircraft's flight display is, in Snipes' own colors and shapes: a tape down each side from the top to the strip, with a box at each of its ends (what it is of, or the height that is flown to, over it; the ground speed and the climb under it), the heading's scale and the strip between the tapes, a scale of the climb at the right of the altitude's tape in place of the bar on it, the cross-track's scale twice as wide in the middle at the foot of the picture with the ball of a turn indicator under it (from the accelerometer's `ay` and `az`), and the middle a share of the view in place of the mocks' own sizes: the roll scale's radius is 31.5% of the height between the heading's scale and the strip, the ladder goes with it, and the wings are three quarters of that (`hud/snipes/geometry.ts`). |
| F-88 | **In a browser** (`apps/web`) there is no TCP, no UDP and no way to start programs. | Not offered there, and the desktop app is named where a link or video would be: UDP and TCP links, network discovery, RTSP, UDP, MJPEG and GStreamer video, SITL, Python scripts, SSH, the web server, Support Proxy, GPS Serial Passthrough, Dowding, NTRIP and network RTK sources, network outputs (serial ones work), Custom GDAL Imagery, the import of Titan Planner's settings, and updates. The Web Tools open in a tab of their own. |
| F-89 | **Go here's altitude on touch.** TP asks for one number above home. | The panel starts at the present altitude and also offers Absolute and Terrain, as TP's Fly To Here Alt does with its frames. To be confirmed. |
| F-90 | **A joined phone or tablet** (`docs/adr/0017-joined-devices.md`). TP has nothing like it. What is sent over the network is signed and not encrypted: another computer on the same Wi-Fi can read the telemetry, and can't send or change anything. | Built so, as neither side has a certificate the other knows. To be confirmed, or encrypted with a library. |
| F-91 | **Video for a joined device.** `13-mobile.md` has the laptop's video on the phone. | Built: the laptop passes on what it receives (`outputs/src/share-video.ts`), without its address. Not a capture device's or a GStreamer pipeline's video: those pictures exist only decoded, on the laptop, and would have to be encoded again. To be confirmed. |
| F-92 | The page a phone gets from the laptop comes by http, unsigned: somebody who can change traffic on that Wi-Fi could change the page, and so get the device’s key and its control. Joining by an installed app has not this gap | Built so, for use on a Wi-Fi of one’s own. Options: a certificate of the laptop’s that each device is told to trust; an iOS app |
| F-93 | **What the radio reports.** TP doesn't read `MLRS_RADIO_LINK_STATS` and `MLRS_RADIO_LINK_INFORMATION`, which TitanLRS sends as a component of the vehicle. | By the maintainer (2026-12-26): each of their values can be a dashboard tile, in a group "Radio Link", and is in Status. What the radio says it doesn't know is a dash. An RSSI that isn't in dBm is not shown. |
| F-94 | **A radio in SITL.** TP connects to its simulator directly. | By the maintainer (2026-12-26): one simulated vehicle is flown through a simulated TitanLRS TX over UDP, on by default, with its RF power to choose (`services/src/sitl/radio.ts`). At 915 MHz and 200 Hz Full, its RSSI, SNR and LQ follow the distance and the height from home; MAVLink itself is passed on whatever they are. A swarm, and a link that only listens, are connected directly as before. |
| F-95 | **The dashboard under a finger.** TP leaves a tile's label out where the tile is too low for it. | By the maintainer (2026-12-26): on a phone and a tablet the label stays, and tiles that would be lower than 42 px are scrolled. With a mouse it is as in TP. A device joined to a laptop shows the laptop's tiles in the laptop's colors (docs/adr/0017-joined-devices.md). |
| F-96 | **The HUD between reports.** TP's HUD is drawn as the vehicle's reports come, and steps with them; its 3D map eases the vehicle between them (`Scene/VehicleTracker.cs`). | By the maintainer: the HUD is eased the same way, with the map's own filters, and drawn with every frame; every number a mark is drawn by, and not what is only written. Smooth movement in its menu, in every style, turns it off (`HUD_SmoothMovement`, on). |
| F-97 | **SIMULATION beside TP's.** TP's Start is over the cards; its swarm is a Count over 1, which starts at 1 each time; its places are Apollo XI Field and the person's own; its model box reads Default. | By the maintainer (2026-12-26): Start and Stop are under the options, always in sight. A tick at the right of the Swarm card has the swarm on, off until it is ticked and kept (`SITL_Swarm`), and its Count is 2 at least; the Camera and Radio Link cards have the same tick, and a card that is off is gray. Start says Start Swarm then, and Stop Swarm while one runs, as TP's. ArduPilot's own places (`Tools/autotest/locations.txt`, as ardupilot-sitl has it) follow the person's in the Location list. Ctrl+S and Ctrl+D start a swarm as in TP. |
| F-98 | **Updates at the start.** Titan Planner, the Windows app this one is ported from, shows a notice of a new version and waits for the person. | By the maintainer (2026-12-26): TitanGCS downloads and installs it as it is opened, in a small window with Skip, before the app is there; "Install updates on start" turns it off (docs/adr/0006-packages-and-updates.md). |
| F-99 | **A demo flight at the first start.** Titan Planner has none. | By the maintainer (2026-12-26): a first start offers a simulated plane in Auto with a mission, which waits for the person to arm it; the SITL screen shows the download of the simulator, where there is one (`packages/ui/src/sitl/DemoFlight.tsx`). |
| F-100 | **The dashboard's RSSI.** Titan Planner's starts with RC RSSI, the vehicle's receiver's. | By the maintainer (2026-12-27): it starts with Downlink RSSI, of the radio's own report (`mlrs_rssi_down1`), in dBm: caution below -95, warning below -105. RC RSSI can still be chosen (`packages/core/src/dashboard/tiles.ts`). |
| F-101 | **The import at the first start.** Titan Planner's own asks to bring Mission Planner's settings and files over as it is first started. | By the maintainer (2026-12-27): a start never asks. SETTINGS, Import from Titan Planner, does it from the folder that is chosen (`packages/ui/src/shell/platform.tsx`). |
| F-102 | **The ground round the camera.** TP's 3D map loads the tiles all round its camera, those out of view four times coarser, "so turning never shows holes", and starts a tile whose heights have not come from its nearest ancestor's (`Controls/Map3D/Terrain/TerrainQuadtree.cs`: `PrefetchFactor`, `Request`). MapLibre, which the one map is drawn with, loads what is in view alone, and drew ground whose heights had not come at sea level: a wall down from the ground beside it. | By the maintainer (2026-12-26), as TP: the tiles TP's rule gives round the camera, out to TP's view radius, are added to those MapLibre's tile managers hold for needed (`packages/ui/src/map/around.ts`; MapLibre has no call for it, so it is its own `TileManager._updateRetainedTiles`, and with another MapLibre the map is as it was). From above, where no horizon is looked at, they are kept four times as far round as the tilted camera of that zoom is up. Not on a phone or a tablet. The heights start at zoom 9, TP's root zoom, which the service can fill and which MapLibre keeps under every finer tile; a finer tile waits for it; heights that are still being fetched take the nearest known ones (`packages/ui/src/map/terrain.ts`). `docs/parity/map3d.md`. |
| F-103 | **The Tools window.** TP's is a window of its own (`temp.cs`), as all its tool windows are; here they were windows drawn in the page, which lie under the websites HELP and SETUP show (Electron draws those over the page). | By the maintainer (2026-12-26): in the desktop app every window that has a size for a window of its own opens in one, and is never in the page (`popOut` in `packages/ui/src/windows/registry.ts`): Tools, Joystick and 31 more, the two log browsers' graphs FFT and Spectrogram among them. The other 26 are drawn in the page; asked for from a window of its own, as Tools is, they open in the main window, which comes to the front (`window.inMain`). A website is hidden while one of them lies over it. In a browser and on a phone they are all in the page, as they were. |
| F-104 | **The mark under the pointer.** TP's maps have none; ours was a ring of one size on the ground, drawn as a place on the map. | By the maintainer (2026-12-26): it is as wide on the screen wherever it lies, 32 px, flat on the ground there, and drawn at the pointer itself with every frame, so that it does not shake under a camera that goes with a vehicle. From straight above too, where it is a circle; it comes and goes by fading (`packages/ui/src/map/PointerMark.tsx`). |
| F-105 | **A press on FLY's map.** TP's map does nothing on a press of the left button, but with Ctrl, which flies there; its menu is on the right button. Its POI menu says Insert here. | By the maintainer (2026-12-26): a press on the bare map opens the three of the menu that are done most, Go here, Add POI and Point gimbal, a quarter of a second later, so that the first of a double press opens nothing. A double press always flies there, and Go here says so in both menus: TP's setting for it (`DoubleClickFlyToHere`) is gone. Not a press on a marker, on a vehicle that it selects, or on an aircraft, nor one that closes a menu that is open. While a menu is open, or the altitude is asked for, the mark under the pointer stays at the place that was pressed, in the accent color: the map may move on with the vehicle. The altitude (TP's Enter Guided Mode Alt, a window) is asked for in one line where the press was, its frame a list (`packages/ui/src/fly/map/commands.tsx`). The right button has the whole menu as before. The POI menu says Add here (`packages/ui/src/fly/map/FlyMap.tsx`, `packages/ui/src/map/poi/PoiLayer.tsx`). |
| F-106 | **What a press on PLAN's map would add.** TP's map shows nothing of it before the press. | By the maintainer (2026-12-26): while the map is seen at an angle, the next waypoint with its number is under the pointer at the height the bar's altitude gives it, or the rally point with its R, each on its line to the ground and half seen through; nothing for the fence, and none over a marker, while a place is picked or a polygon drawn (`packages/ui/src/plan/Ghost.tsx`; `PlanEditor.previewAt`). The mark on the ground is not shown over a marker either. |
| F-107 | **Whether a link is open.** The top bar's connection had a dot, green while its link was open, and so had each link's card. | By the maintainer (2026-12-26): no dot. An open link with nothing on it is of no use, and the green said otherwise. The top bar has the link's quality as three bars, lit past 20, 50 and 80 percent in the color of how it is, as the Titan HUD has them (`packages/ui/src/components/Pill.tsx` LinkBars, `packages/ui/src/hud/titan/corners.ts`); none are lit without a vehicle, or over a lost link. A link's card has its quality in numbers, as before, and its Disconnect is red. |
| F-108 | **Others, in Video.** TP's list has SkyViper (`ExtLibs/Utilities/AutoConnect.cs`, `rtsp://192.168.99.1/media/stream2`). | By the maintainer (2026-12-26): in its place the list has SITL, the simulator's camera on this computer at its usual port (`rtsp://127.0.0.1:8554/video`). SkyViper is still an entry of the AutoConnect list, as TP writes and reads it (`packages/ui/src/fly/video/index.tsx`, `packages/core/src/camera/auto.ts`). |
| F-109 | **The HUD's color and Recon's look.** TP's HUD is LightGray until an OSD color is chosen. Recon's shade was round the whole picture, off until turned on. | By the maintainer (2026-12-26): the HUD's own color is the theme's (`hud.text`), white, and the OSD Color list says which of its names that is with "(default)"; choosing that one is choosing none. Over the video the marks come and go with Alt+H by fading. Recon's shade is down the two sides alone, the middle two thirds of the width clear, as dark at the edges as before, and on until it is turned off (`HUD_Vignette`); its pitch lines are four fifths as long. A color chosen by its name no longer leaves the Titan HUD with its ground alone where there is no video (`packages/ui/src/hud/titan/attitude.ts`). |
