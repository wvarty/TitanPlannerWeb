# 02. MAVLink and the vehicle core

Everything here lives in `packages/core`. The TP sources named are the specification. Read them before writing.

## MAVLink codec

| Topic | TP source | Requirement |
|---|---|---|
| Message set | `ExtLibs/Mavlink/message_definitions/*.xml` (TP generates from `all.xml` and `offspec.xml` with pymavlink's C# generator at wire protocol 2.0, per `ExtLibs/Mavlink/regenerate.bat`; `all.xml` includes `ardupilotmega.xml`, `common.xml`, `standard.xml`, `minimal.xml`, `cubepilot.xml`, `uAvionix.xml`, `storm32.xml`, `loweheiser.xml`, `csAirLink.xml`, `icarous.xml`, `ASLUAV.xml`, `AVSSUAS.xml`, `stemstudios.xml`, `marsh.xml`, `development.xml`, `offspec.xml`) | Generate TypeScript from the same XML files at the same revision with a generator in `tools/mavgen`. Copy the XML into the repo; do not fetch a different revision. |
| Generated C# | `ExtLibs/Mavlink/Mavlink.cs` | Use as the oracle: every message ID, CRC extra, field order, array length and enum value in the TypeScript output must match it. Write a test that parses `Mavlink.cs` and compares. |
| Framing and parsing | `ExtLibs/Mavlink/MavlinkParse.cs`, `MAVLinkMessage.cs`, `MavlinkCRC.cs`, `MavlinkUtil.cs` | MAVLink 1 and 2, zero-byte truncation, incompat and compat flags, resynchronising after garbage |
| Signing | `ExtLibs/ArduPilot/Mavlink/MAVAuthKeys.cs`, signing code in `MAVLinkInterface.cs`, `Controls/AuthKeys.cs` | MAVLink 2 signing with stored named keys; same key file |
| System IDs | TP uses 32-bit system IDs internally ("32-bit MAVLink system IDs everywhere"); see `MissionPlannerTests/Mavlink` | Port the tests in that folder first, then the behaviour they pin down. Do not assume 8-bit IDs anywhere in state or UI. |
| Parameter encoding | `ExtLibs/Mavlink/MAVLinkParam.cs`, `MAVLinkParamList.cs` | Value types, REAL32-stored integers (TP fixed a truncation bug in Servo Output's function list here), byte-wise union for PX4-style params |
| Packet loss | `MAVLinkInterface.cs` | Link quality counts reordered packets as received (TP_CHANGES, "Upstream Base") |

Numeric care: MAVLink has `uint64` and `int64` fields. Use `bigint` for those and plain numbers for the rest. Floats are 32-bit on the wire: round-trip parameter values through `Math.fround` so comparisons with the vehicle's value match.

## Link interface

Ports `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`, the largest and most important file in TP. Port it function by function. Its behaviours include:

- opening a link, waiting for heartbeats, choosing the vehicle, requesting data streams at the rates in Planner settings;
- parameter download by `PARAM_REQUEST_LIST` with gap filling, and by MAVFTP (`@PARAM/param.pck`, `parampck.cs`) when the vehicle supports it; background parameter fetch for the other vehicles on a link;
- `doCommand` and `doCommandInt` with acknowledgement, retry and timeout; `doARM`; `setMode` by name for each vehicle type; `setGuidedModeWP`; `setNewWPAlt`; `setPositionTargetGlobalInt`; `setMountControl`; `setDigicamControl`; and the rest;
- mission, fence and rally transfer (`mav_mission.cs`, `missionpck.cs`): always the `_INT` messages with ArduPilot, no extra `MISSION_ACK` after upload, concurrent readers that do not steal each other's replies (TP_CHANGES, "Reliability Fixes Over Upstream");
- status text assembly across chunks (`StatusTextAssembler.cs`);
- log list and download over MAVLink;
- `SERIAL_CONTROL` passthrough as a virtual serial port (`MAVLinkSerialPort.cs`), used by the terminal, the REPL, GPS injection and radio configuration;
- tlog and rlog writing (see Logs);
- subscriptions by message ID (`SubscribeToPacketType`), which pages and plugins use;
- link statistics for the Link Stats window (`Controls/ConnectionStats.cs`);
- timing: TP uses a `RetryTimeout` helper (`ExtLibs/ArduPilot/RetryTimeout.cs`). Port it and keep its counts and intervals.

## Vehicle state

Ports `ExtLibs/ArduPilot/CurrentState.cs`.

- Port **every** public field and property with the same name. The Status tab lists them all; the Dashboard, gauges, Warning Manager, Multi Plot, scripts and plugins address them by name.
- Port the derived values with their formulas (distance to home, time in air, battery remaining, turn rate, glide ratio, wind, `mAh/km`, `Wh/km`, distance travelled counted "as the aircraft's OSD counts it", and so on). Each formula gets a unit test with numbers taken from running TP against a recorded tlog.
- **Units.** TP multiplies into display units inside `CurrentState` (`multiplierdist`, `multiplierspeed`, `multiplieralt` and their unit labels). In Next, hold SI values in state and convert where displayed, because the redesign lets each Dashboard item choose its own unit. The numbers a user sees for a given unit setting must equal TP's. Scripts and plugins that read state by name get values in the globally selected units, as in TP.
- Per-message handlers: port the `switch` over message IDs in `CurrentState.cs` and `MAVLinkInterface.cs` one case at a time. Do not skip messages that look obscure.

Related state to port: `ExtLibs/ArduPilot/Common.cs` (mode lists per firmware and vehicle type), `Firmwares.cs`, `APFirmware.cs`, `ap_product.cs`, `motor_frame_class.cs`, `motor_frame_type.cs`, `PX4_CUSTOM_MAIN_MODE.cs`, `Proximity.cs`, `OpticalFlow.cs`, `AIS.cs`, `OpenDroneID.cs`, `DeviceInfo.cs`, `UserAlert.cs`, `FlightInfo.cs`, `FlightRecord.cs`, `Camera.cs`, `GimbalPoint.cs`, `Fence.cs`, `FenceCircle.cs`, `FencePolygon.cs`, `FenceReturn.cs`, `PolygonTools.cs`, `RemoteLog.cs`, `StreamCombiner.cs`, `PacketInspector.cs`.

## Parameters

| Topic | TP source |
|---|---|
| Store, types, change tracking | `ExtLibs/Mavlink/MAVLinkParamList.cs`, `GCSViews/ConfigurationView/ConfigRawParams.cs` |
| Metadata (names, descriptions, ranges, units, values, bitmasks, increments, reboot-required) | `ExtLibs/Utilities/ParameterMetaDataRepository.cs` and its siblings; loaded asynchronously, about 6000 entries |
| Files | `.param` and `.parm` (`ExtLibs/Utilities/ParamFile.cs`); compare and load dialogs show calibration, out-of-range and missing parameters in tables |
| Writing | Write only changed values; report reboot-required and save-failed; toast on success; never write on opening a page ("Opening a Setup page writes nothing to the vehicle") |
| Friendly groupings | `ConfigFriendlyParams.cs`, `ConfigFriendlyParamsAdv.cs` (Standard and Advanced Params) |

## Missions, fences, rally points

| Topic | TP source |
|---|---|
| Commands and their per-vehicle parameter labels | `mavcmd.xml` in the TP root |
| Editing, undo and redo, table | `GCSViews/FlightPlanner.cs`, `.Table.cs`, `.Plans.cs` |
| Files | `.waypoints` and `.txt` (QGC WPL 110), `.mission` (JSON), `.plan`, `.kml`/`.kmz`, `.shp`, `.fen`, `.ral`, `.poly` (`ExtLibs/Utilities/MissionFile.cs` and the load and save code in `FlightPlanner.cs`) |
| Drawing as flown (loiter circles, splines, arcs, takeoff and land legs) | `ExtLibs/Maps` (WPOverlay2, MissionSegmentizer, GMapRoute, GMapMarkerWP); TP_CHANGES "Mission Planning" |
| Autoland generator | `GCSViews/FlightPlanner.Autoland.cs`, `Controls/Autoland/` |
| Survey grid | `Grid/` |
| Terrain profile | `Controls/TerrainProfile/` |
| Geodesy | `ExtLibs/Utilities/PointLatLngAlt.cs` and helpers; port and test against TP's outputs |

Altitude frames (relative, absolute, terrain) must be handled exactly as TP does in the table, the files, the map and the terrain profile.

## MAVFTP

`ExtLibs/ArduPilot/Mavlink/MAVFtp.cs`: list, read (burst), write, create and remove directories and files, rename, CRC, recursive delete, modification dates. The Dokan drive mount (`MavFtpDokan.cs`) is Windows-only; see `08`.

## Cameras and gimbals

`ExtLibs/ArduPilot/Mavlink/CameraProtocol.cs`, `CameraDefinition.cs`, `CameraDefinitionLoader.cs`, `CameraSettingsSession.cs`, `GimbalManagerProtocol.cs`, `GimbalProtocol.cs`. Includes camera discovery, `VIDEO_STREAM_INFORMATION` handling (feeds `04-video.md`), camera definition XML download and custom settings, capture and record commands, gimbal manager control and the older mount messages.

## Logs

| Kind | TP source | Requirement |
|---|---|---|
| Tlog and rlog writing | `MAVLinkInterface.cs` | Same byte format as TP: readable by TP, MAVProxy and existing tools. Named and foldered as TP does. |
| Tlog playback | `ExtLibs/Comms/CommsFile.cs`, playback controls in `GCSViews/FlightData.cs` | Play, pause, seek, speed; drives the whole interface as a live link does; selects the vehicle, not the recording GCS |
| Dataflash `.bin` and `.log` | `ExtLibs/Utilities/DFLog.cs`, `DFLogBuffer.cs`, `BinaryLog.cs`, `LogMetaData.cs` | Streamed parsing in a worker; logs of several GB must open |
| ULog | `ExtLibs/Utilities/ULog.cs` | As TP |
| Browse and graph | `Log/LogBrowse.cs` | Graph presets from `graphs/mavgraphs.xml`, `mavgraphs2.xml`, `mavgraphsMP.xml`, `ekfGraphs.xml`, `ekf3Graphs.xml`; message descriptions from `dataflashlog.xml`; maps, modes, events, parameters |
| Index | `Log/LogIndex.cs` and related | Folder scan, map thumbnail per flight, no duplicates |
| Analysis | `LogAnalyzer`, `ExtLibs/Utilities/fft.cs`, `Spectrogram.cs`, `Log/MatLabForms.cs`, `ExtLibs/Utilities/MatLab.cs` | Auto analysis, FFT, spectrogram, MATLAB `.mat` export |
| Conversion and export | KML and GPX from tlog, tlog to CSV, bin to log, anonymise (`Plugins/AnonymizeBinlogPlugin.cs`) | As TP |

## Data files to carry over

TP ships data files in its root that drive behaviour. Copy them into `packages/core/data/` unchanged and load them the way TP does:

| File | Drives |
|---|---|
| `mavcmd.xml` | Mission command lists and parameter labels per vehicle type |
| `ParameterMetaDataBackup.xml`, `ParameterFactMetaData.xml` | Offline parameter metadata |
| `APMotorLayout.json` | Motor positions, numbers and directions per frame class and type (Motor Setup, Frame Type) |
| `SerialOptionRules.json` | Serial Ports page options |
| `acsimplepids.xml`, `ArduCopterConfig.xml` | Simple tuning pages |
| `aircraft.xml` | SITL and simulation aircraft |
| `airports.csv` | Airports on the map |
| `camerasBuiltin.xml` | Survey camera list |
| `checklistDefault.xml` | Default preflight checklist |
| `dataflashlog.xml` | Dataflash message descriptions |
| `graphs/*.xml` | Log graph presets |
| `Resources/DefaultQuickViewSettings.csv` | Default Dashboard layout, colours and items |
| `Resources/*.stl` | Vehicle models for the 3D map and calibration pages |

## Tests that gate this package

- Codec: round-trip every message; compare definitions with `Mavlink.cs`; decode TP-recorded tlogs with zero errors.
- Link interface: against SITL for Plane, Copter, Rover and Sub: connect, download parameters both ways, write a parameter, upload and download a mission, fence and rally set, arm, change mode, take off, land.
- State: replay a set of reference tlogs through TP (a small harness around `MissionPlannerLib`) and through `core`; compare every `CurrentState` field at fixed timestamps within tolerance. See `09-testing-and-acceptance.md`.
