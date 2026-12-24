# CONFIG: tuning, GeoFence, Onboard OSD, MAVFtp, and FLY's Tuning tab

Rows P-CFG-05, 06, 07, 08, P-FLY-13, P-FIX-01, 02, 03, P-UP-03, P-UP-25. Titan Planner (TP) files: `CV` is `GCSViews/ConfigurationView`. Ours are under `packages/ui/src/config/pages`, with their logic in `packages/core/src/{tuning,osd}`.

Tests: `tuning.test` is `packages/core/test/tuning/tuning.test.ts`, `osd.test` and `slots.test` are in `packages/core/test/osd`, `ftp.test` is `packages/outputs/test/ftp.test.ts`, `files.test` is `packages/ui/test/config/files.test.ts`. `sitl.test` is `apps/desktop/test/config-pages.sitl.test.ts` (ArduCopter, ArduPlane, and ArduPlane with Q_ENABLE, through the real link host), `sitl.spec` is `apps/desktop/tests/config-pages.sitl.spec.ts` (the real app on the simulator).

## Where they are

TP has them on its CONFIG tab. By the maintainer (F-66) they are the section **Software** of SETUP, between Hardware (TP's Mandatory
Hardware) and Optional (its Optional Hardware), in TP's order, and CONFIG is no screen of its own; TP's Planner page is the screen SETTINGS, with a gear at the foot of the rail.
`packages/ui/src/config/index.ts` gives the pages their section and their places, `setup/index.tsx` lists them, `settings/index.tsx`
is the planner's page. Proof: `apps/desktop/tests/shell.spec.ts` "the rail goes to each screen", `screens.spec.ts` "every page of
CONFIG", and every test that opens one of the pages.

## Which pages, in what order

| TP | Ours | Proof |
|---|---|---|
| Order and conditions (`GCSViews/SoftwareConfig.cs`): GeoFence and Basic Tuning for a copter, the plane's Basic Tuning, with VTOL Tuning where Q_ENABLE is set, a rover's, a tracker's, Onboard OSD when there is an OSD parameter, MAVFtp when the vehicle says it has FTP, Ateryx's two | `*/*.page.ts` | sitl.spec (copter and plane); rover, tracker, Ateryx not proven on screen |
| The layout's flags displayGeoFence, displayBasicTuning, displayExtendedTuning, displayOSD, displayMavFTP | `display` of each page | not proven |
| FLY's Tuning tab: the plane's page, the rover's, else the copter's (`GCSViews/FlightData.cs` 7468) | `fly/tuning/index.tsx` | looked at (copter, on made-up values) |

## Tuning (P-CFG-05, P-FLY-13, P-FIX-01, 02, P-UP-03)

| TP | Ours | Proof |
|---|---|---|
| Cards and rows of `ConfigArduplane.cs`, `ConfigArducopter.cs`, `ConfigArdurover.cs`, `ConfigAteryx.cs`; a row takes the first of its names the vehicle has | `tuning/pages.ts` | tuning.test; sitl.test writes and reads back the number rows of copter, plane and quadplane |
| A row or card the vehicle has nothing for is left out (`CV/TuningLayout.cs`) | `shownCards` | tuning.test; sitl.test |
| Changes wait; Write Params sends the changed ones only | `use-changes.ts`, `params.write` | sitl.spec |
| Lock pitch and roll, on at first when the two are equal | `withChange`, `startsLocked` | tuning.test; sitl.test; sitl.spec |
| "X has more than doubled the last input. Are you sure?" | `doubled` | tuning.test; sitl.spec (answered No) |
| A value out of range is asked about | `controls.tsx` | not proven |
| Refresh reads the page's parameters again and drops the changes | `Waiting.refresh` | sitl.spec |
| After an enable is written, what comes with it is read | `broughtBy` | tuning.test; not on a vehicle |
| What was refused stays, in red, with why | `use-changes.ts` | not proven |
| Notes on parameters that are new or renamed in 4.7 | `changes47.ts` | tuning.test |
| Ctrl+S writes | `Foot` | sitl.spec |
| The mock's side panel: what it is, slider, default, how the vehicle follows | `TuningView.tsx`, `LivePlot.tsx` | looked at |

Basic Tuning for a copter (`CV/ConfigSimplePids.cs`, `acsimplepids.xml`): the sliders and what each sets with it are in `tuning/simple.ts`; tuning.test, sitl.test. TP writes 400 ms after a slider moves. Ours collects the changes for Write Params, as the mock has it and as the other tuning pages do.

Antenna tracker (P-FIX-03, `CV/ConfigAntennaTracker.cs`): the rows, the servo outputs found by their function, and the test pulse are in tuning.test. On a tracker: setup-pages.sitl.spec writes its servos and gains, and the test pulse moves the output.

Ateryx (`CV/ConfigAteryx.cs`, `CV/ConfigAteryxSensors.cs`): the rows are in tuning.test. Write Flash, Read Flash, Zero Attitude and Zero Pressure, refused while it flies, are **not proven**: there is no such autopilot here.

## GeoFence (P-CFG-06)

| TP `CV/ConfigAC_Fence.cs` | Ours `fence/Fence.tsx` | Proof |
|---|---|---|
| Enable, kinds, limits, margin, action, RTL altitude; each written as it is changed | the same, limits in the app's units | sitl.test (kinds, limits, action); sitl.spec (enable, highest) |
| Reads what the vehicle lists only while the fence is on | `readBehind` | sitl.spec |
| FENCE_AUTOENABLE, FENCE_OPTIONS, the altitude frames of 4.7 | shown when the vehicle has them | looked at; writing them not proven |
| Reboot, when a changed one needs it | a card with Reboot | not proven |

## Onboard OSD (P-CFG-07, P-UP-25)

`osd.spec` is `apps/desktop/tests/osd.spec.ts`, with a made-up plane.

| TP `CV/ConfigOSD.cs`, `Controls/Osd/*`, `ExtLibs/OSDConfigurator` | Ours `osd/` | Proof |
|---|---|---|
| The page as TP's at `eb0ba7f0d` (P-DEV-11): a bar (Refresh, Write, Discard Changes, Write changes live; Screen 5 and 6 Parameters at the right) over tabs, Settings and one for each screen (`OsdScreens.cs`) | `Osd.tsx` | osd.spec; looked at |
| A screen: its settings in a line over the preview (Use this screen, Channel, Resolution, Font for MSP DisplayPort, ESC where its items are shown, Save button, any others, Item names), beside a search over one list of its items with a bar between; a screen not in use has its settings alone (`OsdScreenView.cs`) | `Osd.tsx` Screen, Strip | osd.spec; looked at. Font, ESC, Save button and Resolution in the line: not seen, the made-up plane has none of them |
| The list: shown or hidden by its tick or Space, the item's name with what it shows after it, its place typed as "23, 8"; searched by name and by what it shows; the picked item's other settings under it (`OsdItemTable.cs`) | `Osd.tsx` Place | osd.spec, but for the other settings |
| The preview at the screen's own resolution, in the largest whole characters that fit, 2 by 3, with its line under it (`OsdScreenView.cs` Grid, LayOutScreen) | `core/osd/config.ts` screenGrid, `Osd.tsx` | osd.test "a screen is as fine as its setting says"; osd.spec |
| Screens, items and settings found from the parameters | `core/osd/config.ts` | osd.test; sitl.spec |
| The preview: TP's font, the NTSC line and DJI's box, the picked item outlined in the theme's accent | `Preview.tsx`, `captions.ts` | osd.test; looked at |
| Dragging, with the place it was held by kept; the arrow keys move the picked item once the preview was pressed | `Preview.tsx` | sitl.spec; osd.spec (the keys) |
| Copy Layout, Paste Layout, Hide All Items | `pasteLayout` | osd.test; osd.spec (Copy, Hide All; Paste not pressed) |
| Write, Discard Changes, Refresh with their questions; Write and Discard Changes only with something changed | `Osd.tsx` | sitl.spec (Write, Refresh); osd.spec (Discard Changes and its question) |
| Write changes live (TP `43e057b72`): 400 ms after the last change, and on leaving; one the vehicle didn't take waits for Write | `Osd.tsx` | sitl.spec; leaving not proven |
| Screens 5 and 6: which parameter each slot has (`Utilities/OsdTuningSlotProvider.cs`) | `core/host/osd.ts`, `Slots.tsx` | slots.test, with TP's OsdTuningSlotProviderTests; sitl.test (all 18 read, one set and read again); the window itself not proven |

The bar between a screen and its list is kept as `split_osd_tables`; TP keeps the list's width as `OSD_TablesWidth`, which is not read here.

"Write changes live" is **off** until it is ticked. It took the place of "Write changes when leaving the page", as in TP.

## MAVFtp (P-CFG-08)

| TP `Controls/MavFTPUI.cs`, `Controls/FileBrowser.cs` | Ours `ftp/` | Proof |
|---|---|---|
| Browsing, with @SYS | `Ftp.tsx`, `files.ts` | files.test; sitl.spec |
| Download of files and whole folders; "burst" and part by part | `outputs/src/ftp.ts` | ftp.test; sitl.test (both ways); sitl.spec (a file) |
| Upload by button, checked by CRC | the same | sitl.test; sitl.spec |
| Upload by dragging; folders too, which TP can't | `uploadOf` | files.test; the drop itself not proven |
| New Folder, Rename, Delete with everything in it, CRC32 | the same | sitl.test; sitl.spec |
| Progress, rate and Cancel | the same | sitl.test (a download stopped, and the next thing works) |

ArduPilot's simulator doesn't list the files of its top folder, only the folders; the tests use a folder.

## Bugs in TP fixed here

| Where | What | Ours |
|---|---|---|
| `CV/ConfigArducopter.cs` 336, `CV/ConfigAntennaTracker.cs` 167 | "More than doubled" compares with the sign, so -25 to -24 asks and 1 to -50 doesn't | compares sizes |
| `CV/ConfigArducopter.cs` 328 | Parameters are written one by one between the questions; a No leaves some written | asks everything first |
| `CV/ConfigArducopter.cs` 299, 312 | A change of NAV_LAT_ and LOITER_LAT_ is copied to NAV_LON_ and LOITER_LON_ names the vehicle may not have | only what the vehicle has |
| `Controls/MavlinkNumericUpDown.cs` | The documented range isn't divided by the row's scale | it is |
| `CV/ConfigArduplane.cs` | No rows for the names before 4.5 (LIM_ROLL_CD, TRIM_ARSPD_CM, TRIM_PITCH_CD) | shown, in degrees and m/s |
| `CV/ConfigAteryx.cs` 219 | Changes aren't forgotten once written, and are written again | forgotten |
| `CV/ConfigSimplePids.cs` | A slider can't show a value outside its usual range | it reaches to it, with the usual part marked |
| `Utilities/OsdTuningSlotProvider.cs` 195 | Waits 10 s for each lost answer; request numbers start again at 1, so a late answer is taken for another slot's | asks again sooner; numbers are never used twice |

## Not ported

- **Mount as Drive** (`Controls/MavFTPUI.cs`, Dokan): needs a kernel driver that the person installs, on Windows only. In its place whole folders are downloaded and uploaded.
