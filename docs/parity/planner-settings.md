# Planner settings, layouts, speech, Search, SITL and HELP

Rows P-CFG-09, P-SHELL-07, P-SHELL-17 (the list), P-SHELL-20, P-SIM-01 to 04 (the interface), P-SYS-04. TP files: `GCSViews/ConfigurationView/ConfigPlanner.cs`, `ConfigPlannerAdv.cs`, `ExtLibs/Utilities/Settings.cs`, `ExtLibs/Utilities/DisplayView.cs`, `Utilities/Speech.cs`, `ExtLibs/Utilities/Vario.cs`, `GCSViews/SITL.cs`, `GCSViews/Help.cs`, `MainV2.cs`.

Tests: **P** `apps/desktop/tests/planner.spec.ts`, **S** `apps/desktop/tests/sitl-screen.sitl.spec.ts`, **F** `apps/desktop/tests/search-help.spec.ts` (Playwright, the built app); **H** `apps/desktop/test/planner-sitl.sitl.test.ts` (ArduPilot); the rest are unit tests.

## CONFIG, TitanPlanner

| Behavior in TP | Where | Test |
|---|---|---|
| Units of distance, speed, altitude (`distunits`, `speedunits`, `altunits`) | `planner/Planner.tsx`, `stores/units.ts` | P: kept, and used by the altitude question |
| Telemetry rates, their lists and defaults (`CMB_rate*`); -1 leaves the vehicle's own, 0 is off | `Planner.tsx`, `stores/host-config.ts` | P: presets and one rate; that the vehicle sends at them: not proven here |
| Theme, HUD shape, full screen at the start, aircraft icon | `Planner.tsx` | P: theme; the others not proven |
| GCS ID, auto param commit (only with the layout's flag), reset on USB connect, auto-connect over USB | `Planner.tsx`, `host-config.ts`, `connect.ts` | not proven from the page |
| `Params_BG`, `param_background_others`, `loadwpsonconnect` (on until turned off, F-63), rally points and fence after a connect (MainV2.cs doConnect, VehicleParamLoader.cs) | `stores/after-connect.ts` | `after-connect.test.ts` |
| 2D map settings, track length; joystick once its window exists | `Planner.tsx`, `fly/map/MapSettings.tsx` | not proven from here |
| Severity, No RC receiver, flight summary on disarm, vario | `planner/SpeechCard.tsx`, `speech/vario.ts` | `planner-page.test.ts`: the vario's tones |
| Log folder, double-click and waypoint click, MAVLink debug | `Planner.tsx`, `linkhost/debug.ts` | not proven |
| Password for SETUP and CONFIG, TP's hash (`password_protect`, `password`) | `shell/password.tsx`, `shell/navigation.ts` | P: canceled, wrong, right |
| Profiles: save, replace, load, names, reset. The first of General, which is the first card, by the maintainer | `planner/profiles.ts`, `main/settings.ts` | P: save; `planner-page.test.ts`: names; `apps/desktop/test/settings.test.ts`: files, loading, reset |
| Every setting in a table (ConfigPlannerAdv.cs) | `planner/AllSettings.tsx` | P |
| Layouts Basic, Advanced, Custom; a `custom.displayview` beside the app | `stores/display.ts`, `planner/LayoutEditor.tsx` | `display.test.ts`; P: a flag hides SITL |
| Keyboard shortcuts | `shell/shortcut-list.ts` | `planner-page.test.ts`: the same as in the code |
| App logs capped at 100 MB of each kind (MainV2.cs) | `main/logging.ts` | `apps/desktop/test/logging.test.ts` |

New: ask before changing mode (`ask_mode_change`), an editor for the Custom layout, the voice (`speech_voice`).

## Speech

| Behavior in TP | Where | Test |
|---|---|---|
| Call-outs for waypoint, mode, battery, altitude, arming, low speed, time, traffic; only when armed; status texts by severity; texts with their values | `core/src/host/speech.ts` | `core/test/host/speech.test.ts` (22) |
| The questions a tick asks; canceled, nothing changes | `planner/SpeechCard.tsx` | P |
| One text after another; of the same call-out the newest | `speech/speaker.ts` | `planner-page.test.ts`; heard by a person: not proven on any system |

## Search everything (new)

Pages, FLY tabs, parameters by name and description, modes, arming, windows, tools, settings, links and shortcuts: `search/`. `search.test.ts` for what is found and its order; F for opening things by the keyboard and for writing a parameter, only by Enter or the button. Setting a mode and arming from it use the same commands as the toolbar; not pressed in a test.

## SITL

| Behavior in TP | Where | Test |
|---|---|---|
| Tiles start a vehicle, connect, and go to FLY | `sitl/index.tsx`, `sitl/run.ts` | S: Plane; H: Plane with its parameters. Copter, Rover, Helicopter, QuadPlane and Sub were not started from the screen; `services/test/sitl.sitl.test.ts` starts them |
| Model, speed, wipe, extra command line, version | `sitl/index.tsx` | passed on; not proven from the screen |
| Home by a click, saved locations, headings | `sitl/locations.ts` | `sitl-screen.test.ts`; S. Find (needs the network): not proven |
| Swarm on one link, or a link each | `sitl/run.ts` | H: two copters on one link; the screen's Count and Spacing in S; a link each: services' tests only |
| Download with progress and Cancel | `sitl/run.ts` | services' tests; the screen's Cancel: not proven |
| Stop; stopped too when the vehicle's links are closed | `sitl/run.ts` | S; the second not proven |
| (not in TP) Camera: on or off, mode, FPS, port, analog noise, its URL; for each vehicle that runs, too. With one vehicle it is on the HUD after the start, and the Video tab's own stream is back after Stop | `sitl/CameraCard.tsx`, `sitl/camera/`, `sitl/hud-video.ts` | `sitl-camera/camera.test.ts` (map, track, noise); S "a tile starts its vehicle ...". By hand on Windows: its picture beside `sitl_video.py`'s from the same four places; two copters of a swarm with a camera each |
| Logging, wind and turbulence, swarm spacing, the output of one vehicle (`GCSViews/SITL.Layout.cs`, TP `43e057b72`) | `sitl/index.tsx`, `services/src/sitl/sitl.ts`, `sitl/output.ts` | `sitl.test.ts`, `sitl-screen.test.ts` (files and arguments); the wind in flight: not proven |

## HELP

Version, Copy the Details, updates (a slot: version, channel, releases), guides, shortcuts, log folder, Console, debug log, licenses of every package (`tools/licenses/generate.ts`). F opens it, the Console and the licenses.

## Not ported

| What | Why | Instead |
|---|---|---|
| Theme editor, TP's themes by name | no row asks for it | Dark, Light, the system's; HUD colors in the HUD's menu |
| `SlowMachine` | it only stops the parameter table from filling by itself on a slow computer | the table draws only what is in sight |
| `CHK_GDIPlus`, `autoHideMenuForce` | WinForms drawing, and a menu that hides | none needed |
| crash reports | none are sent; `analyticsoptout` is there, for the statistics (0019) | none needed |
| Language | the translations are not wired yet | to be added to Appearance |
| `video_device`, `video_options`, `CHK_hudshow` | belong to the Video tab | that tab |
| `showconsole` | there is no console window to hide | the Console window |

## Bugs in TP fixed here

- `Utilities/Speech.cs`: the replacement for a baud rate never matched.
- `MAVLinkInterface.cs` near 5680 and `MainV2.cs` messageHigh: a status text was spoken twice.
- Arming was called out when another vehicle was selected or first seen, and disarming was not called out with "only when armed".
- The battery call-out was repeated on every loop, and the altitude warning kept its maximum from one vehicle to the next.
- Texts were lost while another was being spoken.
- `Settings.cs`: loading a profile left the settings whose name begins with `____`; two profiles could differ only in case.
- `ConfigPlanner.cs` 477 to 950: canceling a speech question left the tick on. 909: canceling the password left the protection on, with whatever password there was.
- `DisplayView.cs`: a Custom layout without a file called itself Advanced.
