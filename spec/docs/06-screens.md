# 06. Screens

Each screen lists its mocks (names from `design/mocks/INDEX.md`), its TP source, what it contains and the rules that are easy to miss. For the complete behaviour, read the TP source and the matching section of `reference/TP_CHANGES.md`.

A mock shows one state with sample data. It is the look, not the full feature list. **If TP has a control the mock does not show, the control is still required**, placed where an MP user would look for it and styled like its neighbours.

---

## 1. FLY (TP: DATA)

**Mocks:** `Main`, `FlyMenu`, `FlyActions2`, `FlyTo`, `Fly3D`, `Caution`, `Swarm`, `Logs`, `Summary`, `FlyStatus`, `FlyPreflight`, `FlyVideo`, `FlyScripts`, `FlyTlogs`, `FlyGauges`, `FlyTransponder`, `Size*`.
**TP source:** `GCSViews/FlightData.cs`, `ExtLibs/Controls/HUD.cs`, `Controls/Map3D/`, `ExtLibs/Controls/QuickView.cs`, `Controls/ToolStripVehicleState.cs`.

### Layout

- Left column: HUD above, tabs below. Right: the map, with its own tabs under it. Slim splitters between; positions persist. HUD and map can swap sides (TP has this).
- Left tabs (in order): Dashboard, Actions, Video, Tuning, Status, Inspector, PreFlight, Scripts, Logs, then "+" which adds the hidden tabs (Gauges, Transponder, Swarm, Help and any plugin tabs). Tab order and visibility are user-editable and persist. Ctrl+1 to Ctrl+0 open the first ten.
- Under-map tabs: 3D Map, Messages, Params, Live Data; the open one shows in a pane between the tab strip and the bottom edge, and pressing the open tab closes the pane.
- Any tab, the HUD and the map pop out to their own window by double-click or from their menu.

### HUD

The mock redraws TP's HUD as a primary flight display. Keep the sky and ground colours. Symbology is white with a dark casing, readable over sky, ground or video.

Drawn in the mock, all computed from the HUD's width `W` and height `H`:

| Element | Spec |
|---|---|
| Heading scale | 26 px band across the top. 5° marks, figures every 10°, N E S W letters. Boxed black readout at centre with the heading in degrees. |
| Waypoint bearing | Magenta diamond on the heading scale |
| Home heading | "H" in a small black, white-edged tag hung under the heading scale (TP: "heading scroller shows an H indicator for home heading") |
| Roll scale | Fixed arc, marks at 10, 20, 30, 45, 60° each side, zero index; a sky pointer and slip bar rotate with roll. Radius `min(116, cy − 56)`. |
| Pitch ladder | Bars every 10° with end ticks and figures, shorter bars at 5°, marks at 2.5°, clipped to a central window. 6 px per degree at full size, scaled down with the roll radius to no less than 70%. |
| Aircraft symbol | Fixed, black with a white edge, at centre |
| Airspeed tape | Left, 62 px wide. Scale line with major and minor ticks, black readout window with pointer, cyan target bug, red band below the low-speed limit. Caption "IAS" with the unit. Ground speed readout under the tape. |
| Altitude tape | Right, same construction. Cyan target bug. Caption "ALT" with the unit. Vertical speed readout under the tape. |
| Status strip | 44 px at the bottom. Left: WP (number and distance), WIND, BAT. Right: EKF, VIBE, GPS1, GPS2, each coloured by state. |
| Arming | "DISARMED" in red in a black, red-edged box below centre when disarmed |
| Caution | A square amber bar with the message in uppercase |
| Not connected | Instruments grey out; "NO GPS" in grey |

**No flight mode on the HUD.** It is in the top bar directly above. When the HUD is popped out to its own window, show the mode in that window's title strip.

Also required from TP's HUD, not drawn in the mock (draw each in the same style):

- AOA, SSA and critical AOA gauge for fixed wing
- Low airspeed warning (red) and the rate-of-change-of-airspeed bar (blue)
- Low ground speed warning
- Waypoint and wind arrows under the speed tape (an arrow pointing at the waypoint or home with its distance; an arrow for wind direction with its speed)
- Dual battery display, bottom left
- Pre-arm status text and status messages
- Failsafe text
- The CPU message, out of the way of the instruments
- User-added custom items (TP's HUD right-click "User Items")
- Plugin drawing (`OnCustomPaint`) and plugin-overridable icon slots
- Video as background, HUD Overlay toggle (Alt+H), OSD colour
- Right-click menu: Aspect Ratio (4:3, 16:9, Freeform; freeform accepts 2:1 to 1:1), swap with map, user items, record, and the rest of TP's menu
- Units follow the speed, distance and altitude settings

Read `ExtLibs/Controls/HUD.cs` for every drawn element and the condition under which it appears.

### Dashboard (TP: Quick)

**TP source:** `ExtLibs/Controls/QuickView.cs`, `Resources/DefaultQuickViewSettings.csv`, the edit dialog in `FlightData.cs`.

- A grid of tiles, each one value from `VehicleState` with a label, unit and colour. Default layout, items and colours are TP's CSV, unchanged.
- **New:** a small unit drop-down on each tile switches that tile's unit (m, ft; m/s, km/h, kt, mph; and so on) without changing the global setting.
- Drag to reorder. Right-click: Edit, Gauge display, Reset, Reset All. Edit opens TP's item picker with categories and search.
- Gauge mode: a 270° gauge that blinks when out of range.
- Values dim when no data arrives (not during tlog playback).
- Number of rows and columns settable; five across at 1440 px, four under 1200 px.
- No widgets beyond TP's tiles and gauges. No master alarm.

### Actions

**Mocks:** `FlyMenu`, `FlyActions2`. **TP source:** the Actions tab in `FlightData.cs`.

- The tab **scrolls**. Do not squeeze its content to fit.
- Cards, as in the mock: **Flight** (Arm or Disarm, Auto, Loiter, RTL, and a field for any other mode with Set Mode); **Speed and Altitude** (Set Speed, Set Altitude, Set Loiter Radius, each a field with its unit and a button; speed starts at the vehicle's cruise speed; loiter radius steps by 10); **Mission** (a waypoint number with Set Waypoint, Restart, Resume, Abort Landing); **More** (Trigger Camera NOW, Do Action with TP's action list, Retract, Set Mount, Raw Sensors, Joystick, Message, Clear Track, Alt AMSL, Reboot). Plugins can add entries to the Do Action list. Check the tab in `FlightData.cs` for any button not named here.
- **Servos:** full-width card, one row per servo output: a three-position Low | Mid | High control with the current one lit, a Toggle button, and Low and High fields in µs.
- **Relays** and **Aux Functions** side by side below: one row each with Low, High, and for aux, Low | Mid | High.
- A command the vehicle refuses says so.

### Other left tabs

| Tab | Mock | TP source | Notes |
|---|---|---|---|
| Video | `FlyVideo` | `Controls/FlightPlannerVideoOptions.cs` | See `04-video.md` |
| Tuning | `Tuning`, `CfgCopterBasic` | `GCSViews/ConfigurationView/TuningLayout.cs`, `ConfigArduplane.cs`, `ConfigArducopter.cs`, `ConfigArdurover.cs` | Vehicle-aware. Roll, pitch, yaw side by side on compact cards. Write Params (red) writes only changes. |
| Status | `FlyStatus` | Status tab in `FlightData.cs` | Every `VehicleState` field with its value, searchable |
| Inspector | `Fly3D` | `Controls/MAVLinkInspector.cs` | Every message by system and component, rate, fields; graph a field; also opens as a window |
| PreFlight | `FlyPreflight` | `Controls/PreFlight/`, `checklistDefault.xml` | Checklist with live conditions; editor in `WinChecks` |
| Scripts | `FlyScripts` | `Script.cs`, `Controls/ScriptConsole.cs` | See D-04 |
| Logs | `Logs`, `FlyTlogs` | `Log/`, Logs tab in `FlightData.cs` | Two pages on tabs along the bottom: Dataflash Logs (list from the vehicle on Refresh, download, auto analysis, review) and Telemetry Logs (the log folder by vehicle type, newest first; play with speed and seek; graph; convert). Log Index from Tools or the tab. |
| Gauges | `FlyGauges` | Gauges tab | Classic dials |
| Transponder | `FlyTransponder` | Transponder tab | Ident, squawk, mode, flight ID, status flags |
| Swarm | `Swarm` | `Swarm/`, `Utilities/StackedOrbit.cs`, TP_CHANGES "Multiple Aircraft" | The aircraft on every link in one list; commands to the ticked ones; Stacked Orbit with its confirmation and refusals |
| Messages (under map) | `Main` | Messages tab | Severity chip per line (as TP), keeps place when scrolled up, right-click Clear |
| Params (under map) | `FlyPreflight` | embedded `ConfigRawParams` | Same component as CONFIG's list, tree collapsed |
| Live Data (under map) | `FlyStatus` | TP_CHANGES "Live Data" | Choose Values…, Multi Plot button |

### The FLY map

**Mocks:** `Main`, `FlyMenu` (right-click menu), `FlyTo`, `Fly3D`. **TP source:** `FlightData.cs`, `ExtLibs/Maps/`, TP_CHANGES "Map (2D) UX".

- Translucent pills and discs float on the map: settings gear and Follow (top left), zoom, map type, coordinates of the pointer, HDOP, VDOP and satellites, distance and scale. Nothing else is drawn on it.
- Vehicle icon with its lines: current heading, direction to waypoint, target heading, ground track, turn radius (legend and toggles in 2D Map Settings).
- Mission, fence, rally points, home, POIs, ADS-B traffic (tar1090-style sprites, tooltip with altitude difference, range rings at 1, 5 and 10 km), no-fly zones, US TFRs, airports, the flown track in violet, the active leg in magenta.
- Other vehicles at half opacity.
- Follow glides; dragging the map stops it; pressing Follow resumes.
- Double-click to fly there in Guided (setting). Click a waypoint to make it current and switch to Auto (setting, on by default).
- Right-click menu, grouped as TP (mock `FlyMenu`): Fly To Here, Fly To Here Alt, Fly To Coords, Takeoff, Stacked Orbit Here, Camera/Gimbal (Point Here, Point At Coords, Trigger Now, Gimbal Video, Show Photo Overlap), Home (set home, set the EKF origin), POI, Jump To Tag, Flight Planner. Read the menu in `FlightData.cs` for the full set. A click that closes an open menu does nothing else.
- 2D Map Settings and Propagation settings (Ctrl+W) as TP.

### 3D map

**Mock:** `Fly3D`. **TP source:** `Controls/Map3D/` (40 files). TP_CHANGES "3D Map (Map3D)" is the specification: terrain streaming rules, camera modes (chase, FPV with Alt+F, orbital), vehicle models per MAV type including tailsitter attitude, trail, waypoints at their frame's height, ADS-B with correct depth, clouds, haze, sky, HUD overlay, Smooth Movement, settings dialog with persistence, Stats For Nerds, idle rendering, stopping cleanly on disconnect.

### Flight summary

**Mock:** `Summary`. After a flight, drive or dive of over a minute and 100 m: time armed and in the air, distance, farthest from home, height, speeds, battery used, and the rest TP shows.

---

## 2. PLAN

**Mocks:** `Plan`, `PlanMenu`, `PlanAutoland`, `WinSurvey`, `WinOffline`.
**TP source:** `GCSViews/FlightPlanner.cs` and its partial files (`.Table`, `.Plans`, `.Polygons`, `.PolygonDrawing`, `.MapOverlay`, `.Autoland`), `Grid/`, `Controls/TerrainProfile/`, `Controls/Autoland/`, `Utilities/OfflineMapPack.cs`, `Utilities/OfflineMapRegistry.cs`. TP_CHANGES "Mission Planning" has 45 bullets; each is a requirement.

- The map fills the width. Floating controls in the FLY map's style: Load File, Save File, Find Location, Offline Maps, Read, Write, the Mission | Fence | Rally switch, polygon and autoland buttons, zoom.
- Waypoint table across the bottom: command, parameters with labels from `mavcmd.xml`, lat, lon, alt, frame, gradient, angle, distance, azimuth; a tick column; up, down and delete per row; zeros faded; the current row in the accent. Verify WP Height for ticked rows.
- The bar over the table: WP radius, loiter radius, default altitude, altitude frame (Relative, Absolute, Terrain), Verify Height, Spline, and only the settings that apply to what is being planned.
- Home card: type it, take the vehicle's position, or pick on the map. Pointer readout: distance and bearing from the last waypoint and from home.
- Bottom-left estimate of the mission's distance and time.
- Terrain profile along the foot of the map: mission altitude over the ground, rally points, the fence's ceiling and floor, zoom and pan, resizable.
- Mission, fence and rally are kept separately, each with its own undo and redo (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z). Switching between them leaves the map where it is.
- Right-click menu (mock `PlanMenu`): Delete, Insert, POI, Polygon, Map Tool, Modify Alt, Enter UTM Coord, Tracker Home, Set Home Here, Clear. **Insert** has everything to add in one place: Waypoint Here, Waypoint at Vehicle, Spline WP, Loiter, Jump, Takeoff, Land, RTL, Set ROI, and **Advanced**: Create Wp Circle, Create Spline Circle, Text, Create Circle Survey, Survey (Grid), Fixed Wing Autoland. Read `FlightPlanner.cs` for sub-items the mock does not open.
- Fixed wing autoland: the panel asks for landing heading and obstacle height; the sequence stays editable as a unit and is recognised again after load, read or undo.
- Polygons: any number; draw with live side lengths and area; load from `.poly`, shape file or the current waypoints; save all to one `.poly`.
- Fences: inclusion and exclusion polygons and circles, return point; exclusion filled in clear red.
- Survey (Grid): three tabs beside the map (photos, flight and mission; the lines; the camera). Camera footprints follow the altitude frame.
- Reading and writing shows the progress window with the vehicle, item counts and method.
- Shortcuts: Ctrl+O load, Ctrl+S save, Ctrl+Shift+W write, Ctrl+Shift+F write fast, Ctrl+Shift+R read, Ctrl+M take the plan as the vehicle's mission without writing.
- Files: `.waypoints`, `.txt`, `.mission`, `.plan`, `.kml`, `.kmz`, `.shp`, `.fen`, `.ral`, `.poly`.

### Offline Maps

**Mock:** `WinOffline`. Modeless window: areas with name, source, zoom range, tiles on disk against expected; preview; Download…, Show on Map, Rename, Export…, Import…, Delete, Refresh, Open Folder. Alt-drag on the map selects an exact area. `.mappack` format exactly as TP (zip, `manifest.json`, `tiles/{provider}/{zoom}/{y}/{x}.jpg`, stored uncompressed, entry paths validated on import).

---

## 3. SETUP (TP: InitialSetup)

**TP source:** `GCSViews/InitialSetup.cs` and `GCSViews/ConfigurationView/*`. The page list is at the left; sections open and close; pages that need a vehicle are greyed until connected. **Each change on these pages is written as it is made, and the page stays usable meanwhile. Opening a page writes nothing.**

| Page | Mock | TP source |
|---|---|---|
| Install Firmware | `SetupFirmware` | `ConfigFirmwareManifest.cs`, `ConfigFirmware.cs`, `ConfigFirmwareDisabled.cs`, `Utilities/Firmware.cs`, `Utilities/BoardDetect.cs` |
| **Mandatory Hardware** | | `ConfigMandatory.cs` |
| Frame Type | `SetupFrame` | `ConfigFrameClassType.cs`, `ConfigFrameType.cs`, `APMotorLayout.json` |
| Initial Tune Parameters | `SetupInitTune` | `ConfigInitialParams.cs`, `plugins/InitialParamsCalculator.cs` |
| Accel Calibration | `SetupAccel` | `ConfigAccelerometerCalibration.cs`, `Resources/calibration01.jpg` to `calibration07.jpg`, `Resources/*.stl` |
| Compass | `SetupCompass` | `ConfigHWCompass2.cs`, `ConfigHWCompass.cs`, `CompassCalibration.cs` |
| Radio Calibration | `SetupRadio` | `ConfigRadioInput.cs` |
| Motor Setup | `SetupMotor` | `ConfigMotorTest.cs`, `ConfigFixedWingMotorTest.cs` |
| Servo Output | `SetupServo` | `ConfigRadioOutput.cs` |
| Serial Ports | `SetupSerial` | `ConfigSerial.cs`, `SerialOptionRules.json` |
| ESC Calibration | `SetupEsc` | `ConfigESCCalibration.cs` |
| Battery Monitor | `SetupBattery` | `ConfigBatteryMonitoring.cs`, `ConfigBatteryMonitoring2.cs`, `BatteryCard.cs` |
| Flight Modes | `SetupModes` | `ConfigFlightModes.cs` |
| FailSafe | `SetupFailsafe` | `ConfigFailSafe.cs` |
| HW ID | `SetupHwid` | `ConfigHWIDs.cs` |
| ADSB | `SetupAdsb` | `ConfigADSB.cs` |
| Control Surfaces check (new) | `SetupSurfaces`, `SetupSurfacesTilt` | none; uses `SERVOn_FUNCTION`, reversal and live `SERVO_OUTPUT_RAW` |
| **Optional Hardware** | | `ConfigOptional.cs` |
| RTK/GPS Inject | `SetupRtk` | `ConfigSerialInjectGPS.cs` |
| CubeID Update | `SetupCubeId` | `ConfigCubeID.cs` |
| Sik Radio | `SetupSik` | `SikRadio/`, `Radio/` |
| CAN GPS Order | `SetupGpsOrder` | `ConfigGPSOrder.cs` |
| DroneCAN/UAVCAN | `SetupDroneCan` | `ConfigDroneCAN.cs`, `DroneCANModel.cs`, `ConfigHWCAN.cs` |
| Joystick | `SetupJoystick` | `Joystick/`, `ExtLibs/ArduPilot/Joystick/` |
| Compass/Motor Calibration | `SetupCompassMot` | `ConfigCompassMot.cs` |
| Range Finder | `SetupRange` | `ConfigHWRangeFinder.cs` |
| Airspeed | `SetupAirspeed` | `ConfigHWAirspeed.cs` |
| PX4Flow | `SetupPx4Flow` | `ConfigHWPX4Flow.cs` |
| Optical Flow | `SetupOptFlow` | `ConfigHWOptFlow.cs` |
| OSD | `SetupOsd` | `ConfigHWOSD.cs` |
| Camera Gimbal | `SetupGimbal` | `ConfigMount.cs` |
| Antenna Tracker | `SetupTracker` | `ConfigAntennaTracker.cs`, `Antenna/` |
| Bluetooth Setup | `SetupBt` | `ConfigHWBT.cs` |
| Parachute | `SetupChute` | `ConfigHWParachute.cs` |
| ESP8266 Setup | `SetupEsp` | `ConfigHWesp8266.cs` |
| FFT Setup | `SetupFft` | `ConfigFFT.cs` |
| Heli Setup (traditional helicopters) | style of `SetupServo` | `ConfigTradHeli4.cs`, `ConfigTradHeli.cs` |
| **Web Tools** | `SetupWeb` | `ConfigWebTools.cs`, `ConfigWebPage.cs`, `ConfigAM32.cs`, `ConfigTitanLRS.cs`, `ConfigLRSBackpack.cs`, `ConfigEdgeTXBuddy.cs` |
| **Advanced** | `SetupTerminal`, `SetupSecurity` | `ConfigAdvanced.cs`, `ConfigTerminal.cs`, `ConfigREPL.cs`, `ConfigSecure.cs`, `ConfigSecureAP.cs`, `ConfigParamLoading.cs`, `DeviceInfo.cs` |

Pages without a mock follow the nearest mocked page: cards on a scrolling page, live readings at the right of the setting they belong to, a table where there is one row per thing.

### Control Surfaces check (new)

A guided check for fixed wing and VTOL. **Sticks** (`SetupSurfaces`): for each stick input, a top-view diagram of the aircraft shows which way each surface should move, beside the live servo outputs; the user confirms each or reverses the output from the page. One surface is asked about, and marked in the diagram, at a time (by the maintainer). Two ailerons have the same function, so a wrong one reverses one of the two outputs, and the other instead if it is still wrong. A tilt is asked about once its stick's surfaces are right. The mock's "Remove the propellers" is left out (by the maintainer). **Tilting the aircraft** (`SetupSurfacesTilt`): in a stabilising mode, the diagram shows which way each surface should move when the aircraft is rolled and pitched by hand. Surfaces come from the `SERVOn_FUNCTION` parameters (aileron, elevator, rudder, elevon, V-tail, flap, flaperon, differential spoiler). Reversing writes `SERVOn_REVERSED`. Nothing is written without a press.

---

## 4. CONFIG (TP: SoftwareConfig)

**TP source:** `GCSViews/SoftwareConfig.cs`, `GCSViews/ConfigurationView/*`.

| Page | Mock | TP source |
|---|---|---|
| Basic Tuning, Extended Tuning (per vehicle) | `Tuning`, `CfgCopterBasic`, `CfgCopterExt` | `ConfigArduplane.cs`, `ConfigArducopter.cs`, `ConfigArdurover.cs`, `ConfigSimplePids.cs`, `ConfigAteryx.cs`, `ConfigAteryxSensors.cs`, `TuningLayout.cs` |
| Standard Params, Advanced Params | `CfgStdParams` | `ConfigFriendlyParams.cs`, `ConfigFriendlyParamsAdv.cs` |
| GeoFence | `CfgFence` | `ConfigAC_Fence.cs` |
| Onboard OSD | `CfgOsd` | `ConfigOSD.cs`, `Controls/Osd/` |
| MAVFtp | `CfgFtp` | `Controls/MavFTPUI.cs` (find in the file index), `ExtLibs/ArduPilot/Mavlink/MAVFtp.cs` |
| Full Parameter List | `Params`, `WinCompare` | `ConfigRawParams.cs` |
| TitanPlanner (planner settings) | `Planner` | `ConfigPlanner.cs`, `ConfigPlannerAdv.cs` |

### Full Parameter List

- One bar over the groups and the table. Groups (prefix tree) at the left, hidden or shown by the menu button.
- Columns: name, value (edited in place with the parameter's step, range and unit; drop-down for enumerations; tick list for bitmasks), units, what the value stands for, description, default. Changed-not-written values are marked.
- Search with suggest-only autocomplete; resets on leaving the page.
- Buttons: Load from file, Save to file, Compare, Refresh, Write Params (red), Reset to Default (apart, at the right), Commit (Ctrl+Y saves to storage).
- No confirmation after a write; a toast on success; reboot-required and save-failed are shown.
- Loading a file shows calibration, out-of-range and missing parameters in one dialog.
- The mouse wheel scrolls the page past a field instead of changing it.

### Planner settings

Cards: the settings profile with Save and Reset; units; appearance (theme, map follows vehicle, and so on); connection; telemetry rates; speech with its options; video; logging; layout. Every setting in `ConfigPlanner.cs` and `ConfigPlannerAdv.cs` must be present. Named configuration profiles as TP.

---

## 5. SITL (TP: SIMULATION)

**Mock:** `Sitl`. **TP source:** `GCSViews/SITL.cs`.

The screen is its map (a click sets home) beside tiles for the vehicles to start, over cards for home, options and swarm. Download progress with file, size, speed, time left and Cancel. Custom locations; default Apollo XI Field. Home starts at the ground height of the chosen point. See `08` for the platform binaries.

## 6. HELP

**Mock:** `Help`. **TP source:** `GCSViews/Help.cs`. About (version, what it is based on, Copy the Details, open-source licences); Updates (channel, last checked, Check for Updates, change notes); Guides; Keyboard (the list generated from the registered shortcuts); and When something is wrong (open the log folder, show the console, crash reports, write a debug log). Everything TP's Help screen offers must be present.

---

## 7. Windows and tools

| Window | Mock | TP source | Open with |
|---|---|---|---|
| Tools | `Tools` | TP's Ctrl+F window (formerly "temp"), `temp.cs` | Ctrl+F, rail TOOLS |
| Search everything (new) | `Search` | none | Ctrl+K, magnifier |
| Connecting / progress | `Connect` | `ExtLibs/Controls/ProgressReporterDialogue.cs` and the fork's download window | automatic |
| LRH Dashboard | `WinLrh` | `Controls/LRHDashboard.cs`, `Controls/PPS/` | Ctrl+L, Tools |
| EKF Status, Vibration, Link Stats | `WinStatus` | `Controls/EKFStatus.cs`, `Controls/Vibration.cs`, `Controls/ConnectionStats.cs` | HUD labels, connection panel |
| Multi Plot | `WinMultiPlot` | `Controls/MultiPlot.cs`, `Controls/MultiPlotPicker.cs`, `Utilities/MultiPlotGraph.cs` | Live Data tools |
| Compare Parameters | `WinCompare` | `Controls/paramcompare.cs` | Full Parameter List |
| Warning Manager, checklist editor | `WinChecks` | `ExtLibs/Utilities/Warnings/`, `Controls/PreFlight/` | Tools, PreFlight |
| Offline Maps | `WinOffline` | see PLAN | PLAN |
| Survey (Grid) | `WinSurvey` | `Grid/` | PLAN |
| Top bar menus (mode list, GPS details, joystick) | `WinMenus` | `Controls/ToolStripVehicleState.cs`, `Controls/ToolStripJoystickButton.cs` | top bar |
| Connection panel | `ConnOpen`, `ConnNone` | see `03` | connection chip |
| Small link windows: MAVLink Mirror, NMEA, CoT, microdrones, Follow Me, Moving Base, Support Proxy, Connect Another Vehicle, Video Stream | style of `Connect` | see `03` | Tools |
| Log Browse, Log Index, FFT, Spectrogram | `Logs` | `Log/` | Logs tab, Tools, Ctrl+Shift+L |
| Geotag Photos | style of `WinSurvey` | `GeoRef/` | Tools |
| Plugin manager | style of `WinCompare` | `Plugin/PluginUI.cs` | Ctrl+P |
| Joystick setup | `SetupJoystick` | `Joystick/JoystickSetup.cs` | Ctrl+J |
| Gimbal video | see `04` | `Controls/GimbalVideoControl.cs` | map menu |
| Propagation settings | cards | `Controls/PropagationSettings.cs`, `ExtLibs/Maps/Propagation.cs` | Ctrl+W |
| Map cache | | | Ctrl+X |

The Tools window lists its tools as cards by purpose (Vehicle, Firmware & Hardware, Logs, Maps & Terrain, Outputs & Links, Swarm, Video, Planner, Developer) under a search, beside a table of the vehicle's sensors (enabled, present, healthy). The mock shows 41 tools. **The list of tools is whatever TP's window contains at the reference commit; read it from the source and port every one.**

## 8. Keyboard shortcuts

TP registers shortcuts with a `[KeyboardShortcut]` attribute (`Utilities/KeyboardShortcuts.cs`); grep for it to get the full list. Those found at the reference commit:

| Keys | Action | Scope |
|---|---|---|
| F12 | Connect or disconnect | Global |
| F2, F3, F4 | Open FLY, PLAN, CONFIG | Global |
| F5 | Download the parameters again and reload the screen | Global |
| Ctrl+F | Tools window | Global |
| Ctrl+P | Plugin manager | Global |
| Ctrl+G | NMEA output | Global |
| Ctrl+X | Map cache | Global |
| Ctrl+L | LRH Dashboard | Global |
| Ctrl+Shift+L | Spectrogram | Global |
| Ctrl+R | Reboot the autopilot | Global |
| Ctrl+W | Propagation settings | Global |
| Ctrl+Z | Ask the camera for its information and start its video stream | Global (outside PLAN) |
| Ctrl+T | Connect without downloading parameters | Global |
| Ctrl+Y | Have the autopilot save its parameters | Global (outside PLAN) |
| Ctrl+J | Joystick setup | Global |
| Alt+F | Swap the 3D map between FPV and chase | FLY |
| Alt+H | HUD overlay on video | FLY |
| Ctrl+1 … Ctrl+0 | Open the nth FLY tab | FLY |
| Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z | Undo, redo | PLAN |
| Ctrl+O, Ctrl+S | Load, save mission | PLAN |
| Ctrl+Shift+W, Ctrl+Shift+F, Ctrl+Shift+R | Write, write fast, read mission | PLAN |
| Ctrl+M | Take the plan as the vehicle's mission without writing | PLAN |
| Ctrl+N | TP: switch the maps' GDI drawing (no equivalent needed; keep the key free) | PLAN |
| **Ctrl+K** (new) | Search everything | Global |

The `Help` mock's key list is sample content and shows F4 and F5 differently; the table above is from TP's source and is the one to follow. On macOS, Ctrl maps to Cmd. Shortcuts are user-editable if TP's are (check `KeyboardShortcuts.cs`).
