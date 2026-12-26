# 07. Parity matrix

The contract for "no regressions". Every row is something Titan Planner does at commit `8beccac` that Titan Planner Web must do, or one of the agreed additions.

## How to use it

- **Before starting a phase**, expand each of its rows into sub-items by reading the TP source and the matching section of `reference/TP_CHANGES.md`. A row here is a feature area, not a single assertion. Commit the expanded list as `docs/parity/<area>.md` in the build repo.
- **A row is done** when its proof passes in CI, or its hardware or manual check is recorded with date, build and tester.
- **Add a Status column** in the build repo (`todo`, `in progress`, `done`, `blocked: D-nn`). Do not edit the other columns except to correct a TP source path.
- **If TP has something that is not in this matrix, it is still in scope.** Add a row. The matrix was built from `TP_CHANGES.md`, the folder structure and a read of the main files; it has not been checked against every menu item in every form.

**Proof codes:** U unit test · S SITL integration test · E end-to-end test driving the app · V screenshot comparison in both themes · H hardware checklist · M manual check with a written result.

**TP source** paths are relative to the TP clone. A trailing `/` is a folder. Where two files are named, start with the first.

## P-CORE. Vehicle core

Details in `02-mavlink-and-vehicle-core.md`.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-CORE-01 | MAVLink 1 and 2 codec for every message in TP's dialect set | `ExtLibs/Mavlink/Mavlink.cs`, `ExtLibs/Mavlink/MavlinkParse.cs` |  | `core/mavlink` | U: definitions equal `Mavlink.cs`; round-trip; decode reference tlogs | 1 |<!--s--> done | core/test/mavlink |
| P-CORE-02 | MAVLink 2 signing with stored keys | `ExtLibs/ArduPilot/Mavlink/MAVAuthKeys.cs`, `Controls/AuthKeys.cs` |  | `core/mavlink/signing` | U; S: signed link to SITL | 1 |<!--s--> done | core/test/mavlink, outputs.sitl.test: a signed link |
| P-CORE-03 | 32-bit system IDs | `MissionPlannerTests/Mavlink` |  | `core/vehicle` | U: ported tests | 1 |<!--s--> done | core/test/mavlink, core/test/link |
| P-CORE-04 | Link open, heartbeat wait, vehicle selection, stream rates | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` | `Connect` | `core/link` | S | 1 |<!--s--> done | transports/test SITL, link-tools.sitl.spec |
| P-CORE-05 | Parameter download by list with gap fill, and by MAVFTP | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`, `ExtLibs/ArduPilot/parampck.cs` | `Connect` | `core/params` | S: both paths, lossy link | 1 |<!--s--> done | transports/test SITL: both ways and a lossy link |
| P-CORE-06 | Background parameter fetch for other vehicles on the link | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` | `ConnOpen` | `core/params` | S: swarm | 1 |<!--s--> done | swarm.sitl.test, vehicles.sitl.spec |
| P-CORE-07 | Commands with ack, retry, timeout; refused commands reported | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`, `ExtLibs/ArduPilot/RetryTimeout.cs` |  | `core/commands` | U; S | 1 |<!--s--> done | core/test/link, actions.sitl.spec |
| P-CORE-08 | Mode lists and mode changes by name per vehicle type | `ExtLibs/ArduPilot/Common.cs` | `WinMenus` | `core/modes` | U; S: every mode on Plane, Copter, Rover, Sub | 1 |<!--s--> done | modes.sitl.test: every mode of copter, plane, quadplane, rover and sub, taken or its refusal shown |
| P-CORE-09 | Vehicle state: every `CurrentState` field and derived value | `ExtLibs/ArduPilot/CurrentState.cs` | `FlyStatus` | `core/state` | U: replay comparison with TP | 1 |<!--s--> in progress: U missing | core/test/state against the C# as read; a replay comparison needs Titan Planner running |
| P-CORE-10 | Units: speed, distance, altitude, and per-item units | `ExtLibs/ArduPilot/CurrentState.cs` | `Planner`, `Main` | `core/units` | U | 2 |<!--s--> done | core/test/units |
| P-CORE-11 | Mission, fence, rally transfer (always `_INT`; no extra ack; concurrent reads) | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`, `ExtLibs/ArduPilot/mav_mission.cs`, `ExtLibs/ArduPilot/missionpck.cs` | `Plan` | `core/mission` | S | 3 |<!--s--> done | plan.sitl.test, plan.sitl.spec |
| P-CORE-12 | Status text assembly and severity | `ExtLibs/ArduPilot/Mavlink/StatusTextAssembler.cs` | `Main` | `core/statustext` | U | 1 |<!--s--> done | core/test/state |
| P-CORE-13 | Tlog and rlog writing in TP's format | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` |  | `core/tlog` | U: TP and MAVProxy read our logs | 1 |<!--s--> in progress: U missing | our logs are read back by us; not yet opened by Titan Planner or MAVProxy |
| P-CORE-14 | MAVFTP client | `ExtLibs/ArduPilot/Mavlink/MAVFtp.cs` | `CfgFtp` | `core/mavftp` | S | 4 |<!--s--> done | config-pages.sitl.test, config-pages.sitl.spec |
| P-CORE-15 | Camera and gimbal protocols | `ExtLibs/ArduPilot/Mavlink/CameraProtocol.cs`, `ExtLibs/ArduPilot/Mavlink/GimbalManagerProtocol.cs` | `FlyVideo` | `core/camera` | U; S with simulated camera | 6 |<!--s--> done | core/test/camera, camera.sitl.test |
| P-CORE-16 | Parameter metadata, offline fallback, async load | `ExtLibs/Utilities/ParameterMetaDataRepository.cs`, `ParameterMetaDataBackup.xml` | `Params` | `core/params/meta` | U | 4 |<!--s--> done | services/test/params, core/test/params |
| P-CORE-17 | Link quality counting reordered packets as received | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` | `WinStatus` | `core/link/stats` | U | 1 |<!--s--> done | core/test/link |
| P-CORE-18 | Packet loss, link statistics | `Controls/ConnectionStats.cs` | `WinStatus` | `core/link/stats` | U | 2 |<!--s--> done | ui/test/windows |
| P-CORE-19 | Terrain data for the vehicle: `TERRAIN_REQUEST` answered with `TERRAIN_DATA` from the elevation data, on every link (added: missing from this matrix) | `ExtLibs/Utilities/TerrainFollow.cs`, `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` |  | `outputs/terrain` | U; S: a plane's terrain healthy | 1 |<!--s--> done | outputs/test/terrain.test, terrain.sitl.test: ArduPlane loads every block and reports terrain healthy |
| P-CORE-20 | Home read back from the selected vehicle as it arms: mission item 0 into the home location (added: missing from this matrix) | `MainV2.cs` (SerialReader, "Arm State change"), `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` (getWP) |  | `core/host/home-on-arm` | U; S: copter arms | 1 |<!--s--> done | core/test/host/link-automatic.test, link-automatic.sitl.test: ArduCopter arms and its home is read back as item 0 |
| P-CORE-21 | Gimbals found by themselves: `GIMBAL_DEVICE_INFORMATION` asked of a gimbal device, the gimbal manager looked for when a companion computer or ground station is heard (added: missing from this matrix) | `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs` (OnMAVDetected), `ExtLibs/ArduPilot/Mavlink/GimbalProtocol.cs`, `ExtLibs/ArduPilot/Mavlink/GimbalManagerProtocol.cs` |  | `core/host/camera` | U | 6 |<!--s--> done | core/test/host/link-automatic.test |
| P-CORE-22 | Transponder status asked for each second once a status is heard, and again after it was lost (added: missing from this matrix) | `GCSViews/FlightData.cs` (updateTransponder) |  | `core/host/transponder` | U | 6 |<!--s--> done | core/test/host/link-automatic.test |
| P-CORE-23 | The autopilot's version asked for every 20 s only while it has given neither capabilities nor a version (added: missing from this matrix) | `MainV2.cs` (SerialReader) |  | `core/link` | U | 1 |<!--s--> done | core/test/host/link-automatic.test, core/test/link |
| P-CORE-24 | Newer official firmware than the vehicle's named after a connect, with release notes link (added: missing from this matrix) | `MainV2.cs` (doConnect, GetReleaseNewest) |  | `core/firmware/newer`, `ui/stores/newer-firmware` | U | 4 |<!--s--> done | core/test/firmware/newer.test against a local list, ui/test/link-automatic.test; the dialog itself not opened in a test |
| P-CORE-25 | AIS vessels from `AIS_VESSEL` kept and drawn on the FLY map (added: missing from this matrix) | `ExtLibs/ArduPilot/AIS.cs`, `GCSViews/FlightData.cs` |  | `core/host/ais`, `ui/map/airspace/AisLayer` | U; E | 6 |<!--s--> done | core/test/host/link-automatic.test (scripted AIS_VESSEL), ui/test/link-automatic.test, ais.spec: the ship on the FLY map with its tooltip |

## P-CONN. Connections

Full table in `03-connections.md`; IDs P-CONN-01 to 20 are defined there.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-CONN-01 | Serial port | `ExtLibs/Comms/CommsSerialPort.cs` | `ConnOpen`, `ConnNone` | `transports` | S over virtual pair; H | 1 |<!--s--> in progress: H missing | no board was attached |
| P-CONN-02 | Serial without resetting ESP32 and ELRS | `MainV2.cs` | `ConnOpen`, `ConnNone` | `transports` | H | 2 |<!--s--> in progress: H missing | no board was attached |
| P-CONN-03 | TCP client | `ExtLibs/Comms/CommsTCPSerial.cs` | `ConnOpen`, `ConnNone` | `transports` | S | 1 |<!--s--> done | every SITL test |
| P-CONN-04 | UDP listen | `ExtLibs/Comms/CommsUdpSerial.cs` | `ConnOpen`, `ConnNone` | `transports` | S | 1 |<!--s--> done | transports/test SITL, connections.spec |
| P-CONN-05 | UDP client | `ExtLibs/Comms/CommsUDPSerialConnect.cs` | `ConnOpen`, `ConnNone` | `transports` | S | 1 |<!--s--> done | transports/test SITL |
| P-CONN-06 | WebSocket | `ExtLibs/Comms/CommsWebSocket.cs` | `ConnOpen`, `ConnNone` | `transports` | S | 1 |<!--s--> done | transports/test SITL |
| P-CONN-07 | AUTO scan | `ExtLibs/Utilities/CommsSerialScan.cs` | `ConnOpen`, `ConnNone` | `transports` | U; H | 2 |<!--s--> in progress: H missing | unit tests; no board was attached |
| P-CONN-08 | Bluetooth LE | `ExtLibs/Comms/CommsBLE.cs` | `ConnOpen`, `ConnNone` | `transports` | H | 9 |<!--s--> in progress: H missing | connections.spec with a made-up radio |
| P-CONN-09 | WinUSB | `ExtLibs/Comms/CommsWinUSB.cs` | `ConnOpen`, `ConnNone` | `transports` | H | 9 |<!--s--> in progress: H missing | unit tests |
| P-CONN-10 | Zero-configuration discovery | `ExtLibs/Utilities/ZeroConf.cs` | `ConnOpen`, `ConnNone` | `transports` | E with mDNS responder | 9 |<!--s--> done | around.spec |
| P-CONN-11 | USB auto-connect with toast | `Utilities/USBAutoConnect.cs` | `ConnOpen`, `ConnNone` | `transports` | U; H | 2 |<!--s--> in progress: H missing | unit tests |
| P-CONN-12 | Network auto-connect list | `ExtLibs/Utilities/AutoConnect.cs` | `ConnOpen`, `ConnNone` | `transports` | S | 2 |<!--s--> done | connections.spec and its tests |
| P-CONN-13 | Tlog as a link | `ExtLibs/Comms/CommsFile.cs` |  | `transports` | E | 1 |<!--s--> done | actions.sitl.spec |
| P-CONN-14 | Command-line connect | `MainV2.cs` | `ConnOpen`, `ConnNone` | `core/link` | E | 2 |<!--s--> done | connections.spec, packaged.spec |
| P-CONN-15 | Connect without parameters (Ctrl+T) | `MainV2.cs` | `ConnOpen`, `ConnNone` | `core/link` | E | 2 |<!--s--> done | connections.spec |
| P-CONN-16 | Several links at once | `Controls/ConnectionOptions.cs` | `ConnOpen`, `ConnNone` | `core/link` | S | 1 |<!--s--> done | vehicles.sitl.spec |
| P-CONN-17 | Several vehicles on one link; switch vehicle | `ExtLibs/ArduPilot/Mavlink/MAVList.cs` | `ConnOpen`, `ConnNone` | `core/link` | S | 1 |<!--s--> done | swarm.sitl.test |
| P-CONN-18 | MAVLink `SERIAL_CONTROL` virtual port | `ExtLibs/ArduPilot/Mavlink/MAVLinkSerialPort.cs` | `ConnOpen`, `ConnNone` | `core/link` | S | 9 |<!--s--> done | serial-control.sitl.test: a made-up radio on TELEM1, and the GPS, through the vehicle |
| P-CONN-19 | SSH terminal, SCP and SFTP | `Utilities/SSHTerminal.cs`, `Log/LogDownloadscp.cs` |  | `core/link` | E with local sshd | 9 |<!--s--> done | outputs.spec and logs.spec with SSH servers of their own |
| P-CONN-20 | Signing set-up window | `Controls/AuthKeys.cs` |  | `core/link` | E | 9 |<!--s--> done | outputs.spec, outputs.sitl.test |

## P-OUT. Outputs and auxiliary links

IDs P-OUT-01 to 14 are defined in `03-connections.md`.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-OUT-01 | MAVLink Mirror | `Controls/SerialOutputPass.cs` |  | `services/outputs` | S: second GCS through the mirror | 9 |<!--s--> done | outputs.sitl.test; a serial port is not proven |
| P-OUT-02 | NMEA output | `Controls/SerialOutputNMEA.cs` |  | `services/outputs` | U: bytes equal TP for a reference tlog | 9 |<!--s--> in progress: U missing | bytes by the C# as read; no reference from Titan Planner was to be had |
| P-OUT-03 | Cursor on Target, five transports | `Controls/CotTransports.cs`, `Controls/CotSender.cs` |  | `services/outputs` | U; E on loopback | 9 |<!--s--> done | outputs/test on loopback, outputs.spec; TAK itself is not proven |
| P-OUT-04 | microdrones output | `Controls/SerialOutputMD.cs` |  | `services/outputs` | U | 9 |<!--s--> done | outputs/test |
| P-OUT-05 | Support Proxy | `Controls/SerialSupportProxy.cs` |  | `services/outputs` | M | 9 |<!--s--> in progress: M missing | outputs.spec opens it; ArduPilot's server was not used |
| P-OUT-06 | Follow Me | `Controls/FollowMe.cs` |  | `services/outputs` | S with NMEA source | 9 |<!--s--> done | outputs.sitl.test |
| P-OUT-07 | Moving Base | `Controls/MovingBase.cs` |  | `services/outputs` | S | 9 |<!--s--> done | outputs.sitl.test |
| P-OUT-08 | RTK and GPS inject incl. NTRIP | `GCSViews/ConfigurationView/ConfigSerialInjectGPS.cs`, `ExtLibs/Comms/CommsNTRIP.cs` |  | `core + ui/setup` | U: RTCM parse; E with NTRIP test caster; H | 5 |<!--s--> in progress: H missing | rtk.spec with a made-up caster, core tests |
| P-OUT-09 | Built-in HTTP server | `Utilities/httpserver.cs` |  | `services/outputs` | E: every endpoint; security tests | 9 |<!--s--> done | outputs/test/web, outputs.sitl.test, outputs.spec |
| P-OUT-10 | ADS-B feeds and endpoint | `ExtLibs/Utilities/adsb.cs` |  | `services/outputs` | U; E with recorded feed | 9 |<!--s--> in progress: E missing | outputs/test, outputs.spec, around.spec, from a made-up feed; with a made-up feed, the row asks for a recorded one |
| P-OUT-11 | Antenna tracker | `Antenna/` |  | `services/outputs` | U; H | 9 |<!--s--> in progress: H missing | outputs/test |
| P-OUT-12 | SiK and RFD radios | `SikRadio/`, `Radio/` |  | `core + ui/setup` | U: AT parser, XModem; H | 5 |<!--s--> in progress: H missing | core/test/sik, radios.spec with simulated modules |
| P-OUT-13 | DroneCAN and SLCAN | `GCSViews/ConfigurationView/ConfigDroneCAN.cs` |  | `core + ui/setup` | S with DroneCAN SITL peripheral; H | 5 |<!--s--> in progress: H missing | dronecan.sitl.spec |
| P-OUT-14 | Remote ID | `ExtLibs/ArduPilot/OpenDroneID.cs` |  | `services/outputs` | S | 9 |<!--s--> done | remoteid.sitl.test: ArduPilot's OpenDroneID passes it on and arms only with it; the transmitter is made up |

## P-VID. Video

IDs P-VID-01 to 26 are defined in `04-video.md`.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-VID-01 | Capture device | `Controls/FlightPlannerVideoOptions.cs` | `FlyVideo` | `services/video` | E with virtual camera; H | 6 |<!--s--> in progress: H missing | video.spec with Chromium's own camera |
| P-VID-02 | RTSP | `ExtLibs/Utilities/GStreamer.cs` | `FlyVideo` | `services/video` | E with test RTSP server; H | 6 |<!--s--> in progress: H missing | unit tests, and by hand against GStreamer's RTSP server |
| P-VID-03 | HereLink preset | `Controls/FlightPlannerVideoOptions.cs` | `FlyVideo` | `services/video` | U: URL built; H | 6 |<!--s--> in progress: H missing | services/test/video |
| P-VID-04 | MJPEG with retry | `ExtLibs/Utilities/CaptureMJPEG.cs` | `FlyVideo` | `services/video` | E with test server | 6 |<!--s--> done | video.spec |
| P-VID-05 | Raw GStreamer pipeline | `ExtLibs/Utilities/GStreamer.cs` | `FlyVideo` | `services/video` | E: `videotestsrc` | 6 |<!--s--> done | video.spec |
| P-VID-06 | UDP RTP H.264 on 5000, 5100, 5600 | `ExtLibs/Utilities/AutoConnect.cs` | `FlyVideo` | `services/video` | E | 6 |<!--s--> done | video.spec |
| P-VID-07 | UDP RTP H.265 on 5601 | `ExtLibs/Utilities/AutoConnect.cs` | `FlyVideo` | `services/video` | E | 6 |<!--s--> done | video.spec |
| P-VID-08 | SkyViper entry | `ExtLibs/Utilities/AutoConnect.cs` | `FlyVideo` | `services/video` | U | 6 |<!--s--> done | services/test/video |
| P-VID-09 | HereLink Wi-Fi and ground station entries | `ExtLibs/Utilities/AutoConnect.cs` | `FlyVideo` | `services/video` | U; H | 6 |<!--s--> in progress: H missing | services/test/video |
| P-VID-10 | MAVLink camera streams, selector, Ctrl+Z | `ExtLibs/ArduPilot/Mavlink/CameraProtocol.cs`, `Controls/VideoStreamSelector.cs` | `FlyVideo` | `services/video` | U; S with simulated camera | 6 |<!--s--> done | core/test/camera, camera.sitl.test |
| P-VID-11 | Zero-configuration RTSP | `ExtLibs/Utilities/ZeroConf.cs` | `FlyVideo` | `services/video` | E | 6 |<!--s--> done | around.spec |
| P-VID-12 | Gimbal video window and controls | `Controls/GimbalVideoControl.cs` | `FlyVideo` | `services/video` | S; M | 6 |<!--s--> done | camera.sitl.test, video.spec; by hand on a real gimbal is open |
| P-VID-13 | Anything reachable only through the LibVLC and legacy paths | `ExtLibs/Utilities/vlcrender.cs`, `Controls/OSDVideo.cs` | `FlyVideo` | `services/video` | M: audit, then E | 6 |<!--s--> in progress: M missing | docs/parity/video.md lists what was found |
| P-VID-20 | Video behind the HUD | `ExtLibs/Controls/HUD.cs` | `FlyVideo` | `services/video` | V | 6 |<!--s--> in progress: V missing | video.spec plays behind the HUD; looked at |
| P-VID-21 | HUD Overlay on or off (Alt+H) | `Controls/FlightPlannerVideoOptions.cs` | `FlyVideo` | `services/video` | E | 6 |<!--s--> done | video.spec |
| P-VID-22 | OSD colour | `Controls/FlightPlannerVideoOptions.cs` | `FlyVideo` | `services/video` | V | 6 |<!--s--> in progress: V missing | looked at |
| P-VID-23 | Record HUD with video; Open Folder | `ExtLibs/Utilities/AviWriter.cs` | `FlyVideo` | `services/video` | E | 6 |<!--s--> done | video.spec |
| P-VID-24 | One source, Start/Stop, status, remembered | `Controls/FlightPlannerVideoOptions.cs` | `FlyVideo` | `services/video` | E: start and stop races | 6 |<!--s--> done | video.spec, services/test/video |
| P-VID-25 | HUD image over the built-in HTTP server | `Utilities/httpserver.cs` |  | `services/video` | E | 9 |<!--s--> done | outputs.sitl.spec decodes the pictures |
| P-VID-26 | HUD over the 3D map | `Controls/Map3D/Map3D.cs` |  | `services/video` | V | 7 |<!--s--> in progress: V missing | map3d.spec; looked at |

## P-SHELL. Shell, top bar and common behaviour

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-SHELL-01 | Screens FLY, PLAN, SETUP, CONFIG, SITL, HELP; active one highlighted | `MainV2.cs` | `Main` | `ui/shell` | E | 2 |<!--s--> done | shell.spec |
| P-SHELL-02 | Arm state chip: red edge disarmed, red fill armed | `Controls/ToolStripVehicleState.cs` | `Main`, `ConnNone` | `ui/shell/TopBar` | V; S | 2 |<!--s--> done | shell.spec, flight.sitl.spec; looked at |
| P-SHELL-03 | Mode selector with pinned modes (setting `ModeSelectorPinned`) | `Controls/ToolStripVehicleState.cs` | `Main`, `WinMenus` | `ui/shell/TopBar` | E; S | 2 |<!--s--> done | shell.spec, flight.sitl.spec |
| P-SHELL-04 | GPS chip: fix type, satellites, dual GPS | `Controls/ToolStripVehicleState.cs` | `Main` | `ui/shell/TopBar` | V; S | 2 |<!--s--> done | shell.spec; looked at |
| P-SHELL-05 | Joystick chip, green when enabled | `Controls/ToolStripJoystickButton.cs` | `Main`, `Colour` | `ui/shell/TopBar` | V | 9 |<!--s--> done | joystick.spec; looked at |
| P-SHELL-06 | Connection chip and panel (new) | `MainV2.cs`, `Controls/ConnectionControl.cs` | `ConnOpen`, `ConnNone`, `Size1024Conn` | `ui/connection` | E; S | 2 |<!--s--> done | shell.spec, vehicles.sitl.spec |
| P-SHELL-07 | Search everything, Ctrl+K (new) | none | `Search` | `ui/search` | E | 4 |<!--s--> done | search-help.spec |
| P-SHELL-08 | Dark and light themes; switch in the rail (new) | `Controls/Look.cs`, `TitanDynamics.mpsystheme` | every board | `ui/theme` | V: every screen in both themes | 2 |<!--s--> done | screens.spec: every screen in dark and light, held to no overflow and no cut text; themes.spec and core/test/theme: the themes (docs/themes.md) |
| P-SHELL-09 | Responsive layout 800 to 1920 px and wider (new) | none | `Size1920`, `Size1366`, `Size1024`, `Size800` | `ui/shell` | V at each width | 2 |<!--s--> done | screens.spec at 800, 1024, 1366 and 1920 wide; looked at |
| P-SHELL-10 | Pop-out windows for HUD, map, tabs, tools | `GCSViews/FlightData.cs` |  | `desktop/windows` | E | 2 |<!--s--> done | shell.spec, link-tools.sitl.spec |
| P-SHELL-11 | Split positions persist; start maximised by default | `GCSViews/FlightData.cs` | `Main` | `ui/layout` | E | 2 |<!--s--> done | platform.spec, shell.spec |
| P-SHELL-12 | One drop-down and menu component everywhere | `Controls/Look.cs` | `WinMenus` | `ui/components` | V | 2 |<!--s--> done | components.spec, screens.spec; looked at in both themes |
| P-SHELL-13 | Message and question dialogs; Ctrl+C copies; "Don't show again" | `ExtLibs/Controls/CustomMessageBox.cs` |  | `ui/components` | E | 2 |<!--s--> done | components.spec, enter-key.spec |
| P-SHELL-14 | Error dialog with Copy (error and build version) | `MainV2.cs` |  | `ui/components` | E | 2 |<!--s--> done | components.spec, shell.spec |
| P-SHELL-15 | Toasts: parameter written, auto-connected | `Controls/ParamWriteToast.cs` | `Params` | `ui/components` | E | 2 |<!--s--> done | components.spec, params.sitl.spec |
| P-SHELL-16 | Progress window shared by parameters, missions, logs, updates | `ExtLibs/Controls/ProgressReporterDialogue.cs` | `Connect` | `ui/components` | E | 2 |<!--s--> done | components.spec, params.spec |
| P-SHELL-17 | Keyboard shortcuts (see `06-screens.md`, section 8) | `Utilities/KeyboardShortcuts.cs` | `Help` | `ui/shortcuts` | E: each shortcut | 2 |<!--s--> done | shortcuts.spec, connections.spec, video.spec, map3d.spec |
| P-SHELL-18 | Mouse wheel scrolls past fields instead of changing them | `Controls/Look.cs` |  | `ui/components` | E | 2 |<!--s--> done | components.spec |
| P-SHELL-19 | Localisation: TP's languages carried over | MainV2.resx and the other resource files |  | `i18n` | U: key coverage per language | 10 |<!--s--> todo |  |
| P-SHELL-20 | Speech: all TP speech options and call-outs | `Utilities/Speech.cs`, `GCSViews/ConfigurationView/ConfigPlanner.cs` | `Planner` | `services/speech` | U; M per OS | 9 |<!--s--> in progress: M missing | core/test/host/speech, ui tests; nobody has listened |
| P-SHELL-21 | Titan Dynamics branding: icon, splash, tab icons, vehicle icons (Tornado, Proton, custom) | `Resources/` | `Main` | `ui/assets` | V | 2 |<!--s--> in progress: V missing | looked at |

## P-HUD. HUD

Spec in `06-screens.md`, section 1.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-HUD-01 | Attitude: horizon, pitch ladder, roll scale, slip | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V at four sizes; U: geometry | 2 |<!--s--> done | ui/test HUD geometry, screens.spec; looked at in both themes |
| P-HUD-02 | Heading scale with readout, waypoint bearing, home "H" marker | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; U | 2 |<!--s--> done | ui/test HUD geometry, screens.spec; looked at in both themes |
| P-HUD-03 | Airspeed and altitude tapes with target bugs; ground speed; vertical speed | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; U | 2 |<!--s--> done | ui/test HUD geometry, screens.spec; looked at in both themes |
| P-HUD-04 | Low airspeed warning; rate-of-change-of-airspeed bar; low ground speed warning | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; S | 2 |<!--s--> done | hud-states.spec: failsafe, low speed, AOA, pre-arm, two batteries and the three shapes, on a quad and a plane in both themes; looked at |
| P-HUD-05 | AOA, SSA and critical AOA gauge | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; S | 2 |<!--s--> done | hud-states.spec: failsafe, low speed, AOA, pre-arm, two batteries and the three shapes, on a quad and a plane in both themes; looked at |
| P-HUD-06 | Waypoint and wind arrows with distance and speed | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; S | 2 |<!--s--> done | ui/test HUD geometry, screens.spec; looked at in both themes |
| P-HUD-07 | Battery, dual battery | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; S | 2 |<!--s--> done | ui/test HUD geometry, screens.spec; looked at in both themes |
| P-HUD-08 | EKF, VIBE, GPS1, GPS2 indicators; open their windows | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | E; S | 2 |<!--s--> done | fly-screen.spec |
| P-HUD-09 | Arming state, pre-arm text, failsafe, status messages | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V; S | 2 |<!--s--> done | hud-states.spec: failsafe, low speed, AOA, pre-arm, two batteries and the three shapes, on a quad and a plane in both themes; looked at |
| P-HUD-10 | Aspect ratio 4:3, 16:9, Freeform; redraw at any size | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V | 2 |<!--s--> done | hud-states.spec: failsafe, low speed, AOA, pre-arm, two batteries and the three shapes, on a quad and a plane in both themes; looked at |
| P-HUD-11 | Right-click menu, user items, swap with map, double-click pop-out | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | E | 2 |<!--s--> done | fly-screen.spec |
| P-HUD-12 | Plugin drawing and icon slots | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | E with sample plugin | 10 |<!--s--> todo |  |
| P-HUD-13 | Characters always draw correctly ("FAILSAFE", altitudes) | `ExtLibs/Controls/HUD.cs` | `Main`, `Caution`, `Size*` | `ui/hud` | V | 2 |<!--s--> done | hud-states.spec: failsafe, low speed, AOA, pre-arm, two batteries and the three shapes, on a quad and a plane in both themes; looked at |
| P-HUD-14 | Grid on the ground under the horizon, fixed to the ground and sliding by in flight | `ExtLibs/Controls/TitanHud/HudPainter.cs` |  | `ui/hud` | U; V | 2 |<!--s--> in progress: U, V missing | tests written in ui/test HUD geometry and HUD data, not run yet |

## P-FLY. FLY tabs and panes

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-FLY-01 | Tab strip: order, hide, add with "+", Ctrl+1…0, pop-out | `GCSViews/FlightData.cs` | `Main` | `ui/fly` | E | 2 |<!--s--> done | shell.spec, fly tests |
| P-FLY-02 | Dashboard: TP default layout and colours; drag reorder; edit dialog with categories and search; reset | `ExtLibs/Controls/QuickView.cs`, `Resources/DefaultQuickViewSettings.csv` | `Main` | `ui/fly/dashboard` | V; E | 2 |<!--s--> done | fly-screen.spec (with screenshots in both themes) |
| P-FLY-03 | Dashboard: gauge mode (270°, blink out of range); dim when no data | `ExtLibs/Controls/QuickView.cs` | `FlyGauges` | `ui/fly/dashboard` | V; E | 2 |<!--s--> done | fly-screen.spec (with screenshots in both themes) |
| P-FLY-04 | Dashboard: per-item unit switch (new) | none | `Main` | `ui/fly/dashboard` | E; U | 2 |<!--s--> done | fly-screen.spec |
| P-FLY-05 | Dashboard metrics: Wh used, mAh/km, Wh/km | `ExtLibs/ArduPilot/CurrentState.cs` | `Main` | `core/state` | U | 2 |<!--s--> done | ui/test/dashboard, core/test/state |
| P-FLY-06 | Actions: all cards and commands; scrolls | `GCSViews/FlightData.cs` | `FlyMenu`, `FlyActions2` | `ui/fly/actions` | S: each command; V | 2 |<!--s--> done | commands.sitl.spec: each command of the list and its answer; actions.sitl.spec |
| P-FLY-07 | Actions: servos, relays, aux functions | `GCSViews/FlightData.cs` | `FlyActions2` | `ui/fly/actions` | S | 2 |<!--s--> done | actions.sitl.spec (servo), actions.test |
| P-FLY-08 | Actions: plugin-added actions | `Plugin/Plugin.cs` | `FlyMenu` | `plugins` | E | 10 |<!--s--> todo |  |
| P-FLY-09 | Messages with severity chips; keeps place; Clear | `GCSViews/FlightData.cs` | `Main` | `ui/fly/messages` | E; long-run test | 2 |<!--s--> done | fly-screen.spec |
| P-FLY-10 | Status: every field, searchable | `GCSViews/FlightData.cs` | `FlyStatus` | `ui/fly/status` | E | 2 |<!--s--> done | fly-screen.spec |
| P-FLY-11 | Inspector: per system and component, rates, graph a field | `Controls/MAVLinkInspector.cs` | `Fly3D` | `ui/inspector` | E | 2 |<!--s--> done | inspector.test, link-tools.sitl.spec |
| P-FLY-12 | PreFlight checklist and editor | `Controls/PreFlight/`, `checklistDefault.xml` | `FlyPreflight`, `WinChecks` | `ui/fly/preflight` | E; U | 9 |<!--s--> done | fly-extras.spec and its unit tests |
| P-FLY-13 | Tuning tab (vehicle-aware) | `GCSViews/ConfigurationView/TuningLayout.cs` | `Tuning` | `ui/tuning` | S | 4 |<!--s--> done | config-pages.sitl.test |
| P-FLY-14 | Params tab under the map | `GCSViews/ConfigurationView/ConfigRawParams.cs` | `FlyPreflight` | `ui/params` | E | 4 |<!--s--> done | params.spec |
| P-FLY-15 | Live Data and Multi Plot | `Controls/MultiPlot.cs`, `Utilities/MultiPlotGraph.cs` | `FlyStatus`, `WinMultiPlot` | `ui/plots` | E; U: ported `MultiPlotTests` | 9 |<!--s--> done | fly-extras.spec, ported MultiPlotTests |
| P-FLY-16 | Gauges tab | `GCSViews/FlightData.cs` | `FlyGauges` | `ui/fly/gauges` | V | 9 |<!--s--> done | fly-extras.spec, screens.spec; looked at in both themes |
| P-FLY-17 | Transponder tab | `GCSViews/FlightData.cs` | `FlyTransponder` | `ui/fly/transponder` | S | 9 |<!--s--> in progress: S missing | fly-extras.spec and a scripted vehicle; SITL has no such transponder |
| P-FLY-18 | Scripts tab | `Script.cs`, `Controls/ScriptConsole.cs` | `FlyScripts` | `plugins/scripts` | see D-04 | 10 |<!--s--> todo |  |
| P-FLY-19 | Flight summary after disarm | `GCSViews/FlightData.cs` | `Summary` | `ui/fly/summary` | S | 9 |<!--s--> done | fly-extras.sitl.test |
| P-FLY-20 | Warning Manager | `ExtLibs/Utilities/Warnings/WarningEngine.cs` | `WinChecks` | `core/warnings` | U; E | 9 |<!--s--> done | fly-extras.sitl.test, fly-extras.spec |
| P-FLY-21 | EKF Status, Vibration windows | `Controls/EKFStatus.cs`, `Controls/Vibration.cs` | `WinStatus` | `ui/windows` | V; long-run test | 2 |<!--s--> done | windows.test, screens.spec; looked at in both themes |
| P-FLY-22 | Link Stats window, content and graph as TP | `Controls/ConnectionStats.cs` | `WinStatus` | `ui/windows` | V | 2 |<!--s--> done | windows.test, link-tools.sitl.spec, screens.spec; looked at in both themes |
| P-FLY-23 | Tlog playback controls | `GCSViews/FlightData.cs` | `FlyTlogs` | `ui/fly/logs` | E | 2 |<!--s--> done | actions.sitl.spec |

## P-MAP. 2D map

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-MAP-01 | Every TP map provider, plus custom, WMS, WMTS | `ExtLibs/Maps/`, `ExtLibs/GMap.NET.Core/` | `Main` | `services/tiles, ui/map` | E: a tile from each; see D-05 | 2 |<!--s--> in progress: E missing | maps.spec with a local server; a tile from each of the 90 was not fetched |
| P-MAP-02 | Shared disk tile cache; prefetch; map cache window (Ctrl+X) | `ExtLibs/GMap.NET.Core/` | `WinOffline` | `services/tiles` | U; E | 2 |<!--s--> done | services/test/tiles, maps.spec |
| P-MAP-03 | Vehicle icon and lines; legend and toggles in 2D Map Settings | `GCSViews/FlightData.cs` | `Main` | `ui/map` | V; S | 2 |<!--s--> in progress: V missing | ui/test/fly-map, flight.sitl.spec; looked at |
| P-MAP-04 | Follow that glides; drag stops it; smooth drag; animated zoom | `GCSViews/FlightData.cs` | `Main` | `ui/map` | E | 2 |<!--s--> done | fly-screen.spec |
| P-MAP-05 | Floating pills and discs; pointer coordinates; HDOP, VDOP, satellites | `GCSViews/FlightData.cs` | `Main` | `ui/map` | V | 2 |<!--s--> done | fly-screen.spec (with screenshots in both themes) |
| P-MAP-06 | Right-click menu and every item in it | `GCSViews/FlightData.cs` | `FlyMenu` | `ui/map` | S: each command | 2 |<!--s--> done | commands.sitl.spec: each item of the menu; generators.sitl.test (Stacked Orbit); modes.sitl.test (EKF origin without a GPS) |
| P-MAP-07 | Fly To Here, with altitude, to coordinates; guided target follows Set Alt | `GCSViews/FlightData.cs` | `FlyTo` | `ui/map` | S | 2 |<!--s--> done | flight.sitl.spec, actions.sitl.spec |
| P-MAP-08 | Double-click to go there; click a waypoint to make it current | `GCSViews/FlightData.cs` | `Main` | `ui/map` | S | 2 |<!--s--> done | commands.sitl.spec: a press on a waypoint; flight.sitl.spec |
| P-MAP-09 | Mission drawn as ArduPilot flies it; progress per leg | `ExtLibs/Maps/` | `Main`, `Plan` | `ui/map/mission` | U: geometry; V | 3 |<!--s--> done | fly-screen.spec (with screenshots in both themes) |
| P-MAP-10 | Flown track; clear track | `GCSViews/FlightData.cs` | `Main` | `ui/map` | E | 2 |<!--s--> done | fly-screen.spec |
| P-MAP-11 | POIs: add, name, colour, delete, save and load without duplicates | `Controls/PoiMenu.cs`, `Controls/PoiDialog.cs` | `FlyMenu`, `PlanMenu` | `core/poi` | U; E | 3 |<!--s--> done | fly-screen.spec |
| P-MAP-12 | ADS-B traffic: sprites, tooltip, range rings, speech, smooth motion | `ExtLibs/Utilities/adsb.cs` | `Main` | `ui/map/adsb` | E with recorded feed | 9 |<!--s--> in progress: E missing | around.spec, from a made-up feed; with a made-up feed, the row asks for a recorded one |
| P-MAP-13 | No-fly zones near the view; KMZ zones | `NoFly/NoFly.cs` |  | `ui/map/nofly` | U; E | 9 |<!--s--> done | around.spec |
| P-MAP-14 | US TFRs from the FAA | `NoFly/TfrLayer.cs` |  | `ui/map/nofly` | U with recorded data | 9 |<!--s--> done | outputs/test, with Titan Planner's own tests |
| P-MAP-15 | Airports | `airports.csv` |  | `ui/map` | V | 9 |<!--s--> done | around.spec (with screenshots in both themes) |
| P-MAP-16 | Other vehicles at half opacity; show their lines (setting) | `GCSViews/FlightData.cs` | `Swarm` | `ui/map` | S | 9 |<!--s--> done | swarm.sitl.test, tools.spec |
| P-MAP-17 | Propagation and RF map (Ctrl+W) | `Controls/PropagationSettings.cs`, `ExtLibs/Maps/Propagation.cs` |  | `ui/map/propagation` | U; V | 9 |<!--s--> in progress: V missing | core/test/propagation, maps.spec; looked at |
| P-MAP-18 | Elevation: SRTM, DTED, GeoTiff; thread-safe; downloads | `ExtLibs/Utilities/srtm.cs` | `Plan` | `services/elevation` | U: values equal TP at sample points | 3 |<!--s--> in progress: U missing | services/test/elevation, geotiff; values of Titan Planner itself were not to be had |
| P-MAP-19 | Custom GDAL imagery; import map tiles; loaded DEMs | `ExtLibs/GDAL/` | `Tools` | `services/tiles` | E; see D-10 | 9 |<!--s--> done | maps.spec; formats: F-16 |
| P-MAP-20 | Photo overlap, camera footprints | `GCSViews/FlightData.cs` | `FlyMenu` | `ui/map` | V | 9 |<!--s--> in progress: V missing | core/test/grid |

## P-3D. 3D map

TP_CHANGES "3D Map (Map3D)" is the specification.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-3D-01 | Terrain streaming: quadtree, level of detail, ordering, no holes, grid floor, off the UI thread | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | U: tile selection; V; performance budget | 7 |<!--s--> in progress: V missing | core/test/map3d, map3d.spec; 144 fps on an M4; looked at |
| P-3D-02 | Imagery through the shared tile cache; offline from `.mappack` | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E offline | 7 |<!--s--> done | map3d.spec |
| P-3D-03 | Elevation always arrives; tiles re-meshed | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | U | 7 |<!--s--> done | core/test/map3d |
| P-3D-04 | Vehicle models per MAV type; tailsitter attitude; other vehicles | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | V; S | 7 |<!--s--> in progress: V, S missing | core/test/map3d; plane and quad looked at |
| P-3D-05 | Chase and FPV (Alt+F) cameras; camera saved on close | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E | 7 |<!--s--> done | map3d.spec |
| P-3D-06 | Trail, heading and nav-bearing lines, waypoints at frame height, marker fade | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | V; S | 7 |<!--s--> in progress: V missing | map3d.sitl.spec; looked at |
| P-3D-07 | ADS-B with correct depth | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | V | 7 |<!--s--> in progress: V missing | map3d.spec |
| P-3D-08 | Clouds, haze, sky gradient | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | V | 7 |<!--s--> in progress: V missing | looked at |
| P-3D-09 | HUD Overlay; Smooth Movement; marker size; settings dialog with persistence | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E | 7 |<!--s--> done | map3d.spec |
| P-3D-10 | Tlog playback in 3D | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E | 7 |<!--s--> done | map3d.sitl.spec |
| P-3D-11 | Stats For Nerds | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E | 7 |<!--s--> done | map3d.spec |
| P-3D-12 | Idle rendering; light when hidden; clean stop on disconnect | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | performance test | 7 |<!--s--> done | map3d.spec, map3d.sitl.spec |
| P-3D-13 | 2D and 3D waypoint and position sync | `Controls/Map3D/Map3D.cs` | `Fly3D` | `ui/map3d` | E | 7 |<!--s--> done | map3d.spec |

## P-PLAN. PLAN

TP_CHANGES "Mission Planning": every bullet is a requirement.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-PLAN-01 | Waypoint table: all columns, tick column, reorder, delete, faded zeros, current row | `GCSViews/FlightPlanner.Table.cs` | `Plan` | `ui/plan, core/mission` | E | 3 |<!--s--> done | plan.spec |
| P-PLAN-02 | Command list and parameter labels per vehicle | `mavcmd.xml` | `Plan` | `ui/plan, core/mission` | U | 3 |<!--s--> done | core/test/mission |
| P-PLAN-03 | Read, Write, Write Fast with progress | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | S | 3 |<!--s--> done | plan.sitl.test, plan.sitl.spec, mission-flight.sitl.spec |
| P-PLAN-04 | Load and save: `.waypoints`, `.txt`, `.mission`, `.plan`, `.kml`, `.kmz`, `.shp` | `ExtLibs/Utilities/MissionFile.cs` | `Plan` | `ui/plan, core/mission` | U: round-trip TP's files | 3 |<!--s--> done | core/test/mission; plan.spec |
| P-PLAN-05 | Mission, Fence and Rally kept separately with own undo and redo | `GCSViews/FlightPlanner.Plans.cs` | `Plan` | `ui/plan, core/mission` | E; U | 3 |<!--s--> done | plan.spec, core/test/mission/editor |
| P-PLAN-06 | Home: type, from vehicle, pick on map; pointer readout | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | E | 3 |<!--s--> done | plan.spec |
| P-PLAN-07 | Distance and time estimate | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | U | 3 |<!--s--> done | core/test/mission |
| P-PLAN-08 | Right-click menu; Insert with everything to add | `GCSViews/FlightPlanner.cs` | `PlanMenu` | `ui/plan, core/mission` | E | 3 |<!--s--> done | plan-menu.spec |
| P-PLAN-09 | Generators: WP circle, spline circle, text, circle survey, corridor and the rest | `GCSViews/FlightPlanner.cs` | `PlanMenu` | `ui/plan, core/mission` | U: outputs equal TP | 3 |<!--s--> in progress: U missing | generators.test, generators.sitl.test; compared with the C# as read, not with its output |
| P-PLAN-10 | Fixed wing autoland: generate, edit as a unit, recognise again | `GCSViews/FlightPlanner.Autoland.cs`, `Controls/Autoland/` | `PlanAutoland` | `ui/plan, core/mission` | U; E | 3 |<!--s--> done | core/test/mission/autoland, generators.sitl.test, plan-generators.spec |
| P-PLAN-11 | Polygons: draw with live lengths and area, select, edit, load, save `.poly` | `GCSViews/FlightPlanner.Polygons.cs`, `GCSViews/FlightPlanner.PolygonDrawing.cs` | `PlanMenu` | `ui/plan, core/mission` | E; U | 3 |<!--s--> done | plan.spec, core/test/mission |
| P-PLAN-12 | Fences: inclusion, exclusion, circles, return point; `.fen` | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | S; U | 3 |<!--s--> done | plan.sitl.spec, core/test/mission |
| P-PLAN-13 | Rally points; `.ral` | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | S; U | 3 |<!--s--> done | plan.sitl.spec, core/test/mission |
| P-PLAN-14 | Terrain profile: mission, rally, fence ceiling and floor, zoom, pan, resize | `Controls/TerrainProfile/` | `Plan` | `ui/plan, core/mission` | U; V | 3 |<!--s--> in progress: V missing | core/test/mission, plan.spec; looked at without terrain (no internet in the test) |
| P-PLAN-15 | Altitude frames: relative, absolute, terrain; Verify Height; Alt Warn | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | U | 3 |<!--s--> done | core/test/mission |
| P-PLAN-16 | Survey (Grid): three tabs, footprints, camera list, triggers | `Grid/GridUI.cs`, `camerasBuiltin.xml` | `WinSurvey` | `ui/plan, core/mission` | U: lines equal TP for sample polygons | 3 |<!--s--> in progress: U missing | matches a transcription of the C# on 597 of 600 areas; not Titan Planner's own output |
| P-PLAN-17 | Simple Grid and the other grid plugins | `Grid/` | `WinSurvey` | `ui/plan, core/mission` | U | 3 |<!--s--> done | core/test/grid |
| P-PLAN-18 | Find Location | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | E | 3 |<!--s--> done | shortcuts.spec (Find Location), geocode.test |
| P-PLAN-19 | Mission style editor; legacy overlay | `ExtLibs/Maps/` |  | `ui/plan, core/mission` | E | 3 |<!--s--> done | plan.spec |
| P-PLAN-20 | Zoom to mission, vehicle, home using the clear part of the map | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | E | 3 |<!--s--> done | plan.spec, plan.sitl.spec |
| P-PLAN-21 | Shortcuts: Ctrl+O, S, Z, Y, M, Shift+W, Shift+F, Shift+R | `GCSViews/FlightPlanner.cs` | `Plan` | `ui/plan, core/mission` | E | 3 |<!--s--> done | shortcuts.spec |
| P-PLAN-22 | Load waypoints on connect without switching screen | `MainV2.cs` |  | `ui/plan, core/mission` | S | 3 |<!--s--> done | plan.sitl.test |
| P-PLAN-23 | Geotag Photos | `GeoRef/` |  | `ui/plan, core/mission` | U: tags equal TP for a sample set | 3 |<!--s--> in progress: U missing | geotag.spec, services/test/geotag; a sample set tagged by Titan Planner is needed |

## P-OFF. Offline maps

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-OFF-01 | Areas list with coverage; preview; Show on Map; Rename; Delete | `Utilities/OfflineMapPack.cs`, `Utilities/OfflineMapRegistry.cs` | `WinOffline` | `services/tiles/offline` | E | 3 |<!--s--> done | maps.spec |
| P-OFF-02 | Download current view or Alt-selected area; prefetch recorded as an area | `Utilities/OfflineMapPack.cs`, `Utilities/OfflineMapRegistry.cs` | `WinOffline` | `services/tiles/offline` | E | 3 |<!--s--> done | maps.spec |
| P-OFF-03 | `.mappack` export and import, TP-compatible, path-validated | `Utilities/OfflineMapPack.cs`, `Utilities/OfflineMapRegistry.cs` | `WinOffline` | `services/tiles/offline` | U: packs made by TP import; ours import into TP; malicious pack rejected | 3 |<!--s--> in progress: U missing | services/test/offline; no pack made by Titan Planner was to hand |
| P-OFF-04 | Whole app usable with no network | `Utilities/OfflineMapPack.cs`, `Utilities/OfflineMapRegistry.cs` | `WinOffline` | `services/tiles/offline` | E: network disabled | 3 |<!--s--> done | platform.spec; every app test runs offline |

## P-SETUP. SETUP pages

One row per page. Mock and source per page in `06-screens.md`, section 3. Rule for all: writes on change, never on open.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-SETUP-01 | Install Firmware: manifest, channels, tiles per vehicle and frame, custom file, bootloader, board detect, progress | `GCSViews/ConfigurationView/ConfigFirmwareManifest.cs`, `Utilities/Firmware.cs`, `Utilities/BoardDetect.cs` | `SetupFirmware` | `ui/setup` | U: manifest; H: flash each board family | 5 |<!--s--> in progress: H missing | services/test/firmware, firmware.spec |
| P-SETUP-02 | Firmware upload protocols: PX4 bootloader, DFU, signed firmware | `ExtLibs/px4uploader/Uploader.cs` | `SetupFirmware` | `ui/setup` | U: protocol against a simulated bootloader; H | 5 |<!--s--> in progress: H missing | core/test/firmware against simulated bootloaders |
| P-SETUP-03 | Frame Type | `GCSViews/ConfigurationView/ConfigFrameClassType.cs`, `APMotorLayout.json` | `SetupFrame` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-04 | Initial Tune Parameters | `GCSViews/ConfigurationView/ConfigInitialParams.cs` | `SetupInitTune` | `ui/setup` | U: values equal TP | 5 |<!--s--> done | core/test/setup |
| P-SETUP-05 | Accel Calibration, Level, simple cal, with models | `GCSViews/ConfigurationView/ConfigAccelerometerCalibration.cs` | `SetupAccel` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-06 | Compass: list, order, onboard calibration, large-vehicle cal | `GCSViews/ConfigurationView/ConfigHWCompass2.cs` | `SetupCompass` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-07 | Radio Calibration | `GCSViews/ConfigurationView/ConfigRadioInput.cs` | `SetupRadio` | `ui/setup` | S | 5 |<!--s--> done | setup-pages.sitl.spec, with the simulator's RC input as the transmitter |
| P-SETUP-08 | Motor Setup: table, test, Identify, fixed wing motors, motors 9 to 12 and outputs 17 to 32 | `GCSViews/ConfigurationView/ConfigMotorTest.cs`, `GCSViews/ConfigurationView/ConfigFixedWingMotorTest.cs` | `SetupMotor` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test, setup-mandatory.spec |
| P-SETUP-09 | Servo Output: table, trim slider, reverse, function list with correct values | `GCSViews/ConfigurationView/ConfigRadioOutput.cs` | `SetupServo` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-10 | Serial Ports | `GCSViews/ConfigurationView/ConfigSerial.cs`, `SerialOptionRules.json` | `SetupSerial` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-11 | ESC Calibration | `GCSViews/ConfigurationView/ConfigESCCalibration.cs` | `SetupEsc` | `ui/setup` | S | 5 |<!--s--> in progress: S missing | core/test/setup; needs real ESCs |
| P-SETUP-12 | Battery Monitor: card per battery; battery 2 works | `GCSViews/ConfigurationView/ConfigBatteryMonitoring.cs`, `GCSViews/ConfigurationView/BatteryCard.cs` | `SetupBattery` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-13 | Flight Modes | `GCSViews/ConfigurationView/ConfigFlightModes.cs` | `SetupModes` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-14 | FailSafe | `GCSViews/ConfigurationView/ConfigFailSafe.cs` | `SetupFailsafe`, `SetupFailsafe-1024` | `ui/setup` | S | 5 |<!--s--> done | setup.sitl.test |
| P-SETUP-15 | HW ID | `GCSViews/ConfigurationView/ConfigHWIDs.cs` | `SetupHwid` | `ui/setup` | S | 5 |<!--s--> done | core/test/setup, setup-mandatory.spec |
| P-SETUP-16 | ADSB | `GCSViews/ConfigurationView/ConfigADSB.cs` | `SetupAdsb` | `ui/setup` | S | 5 |<!--s--> done | setup-pages.sitl.spec, setup.sitl.test; a transponder's own answer needs hardware |
| P-SETUP-17 | Control Surfaces check (new) | none | `SetupSurfaces`, `SetupSurfacesTilt` | `ui/setup` | S: Plane, elevon, V-tail | 5 |<!--s--> done | setup-pages.sitl.spec: ailerons, elevons and V-tail from start to finish |
| P-SETUP-18 | RTK/GPS Inject | `GCSViews/ConfigurationView/ConfigSerialInjectGPS.cs` | `SetupRtk` | `ui/setup` | see P-OUT-08 | 5 |<!--s--> in progress: H missing | as P-OUT-08 |
| P-SETUP-19 | CubeID Update | `GCSViews/ConfigurationView/ConfigCubeID.cs` | `SetupCubeId` | `ui/setup` | H | 5 |<!--s--> in progress: H missing | unit tests |
| P-SETUP-20 | Sik Radio | `GCSViews/ConfigurationView/ConfigHWBT.cs`, `SikRadio/Config.cs` | `SetupSik` | `ui/setup` | see P-OUT-12 | 5 |<!--s--> in progress: H missing | as P-OUT-12 |
| P-SETUP-21 | CAN GPS Order | `GCSViews/ConfigurationView/ConfigGPSOrder.cs` | `SetupGpsOrder` | `ui/setup` | S | 5 |<!--s--> in progress: S missing | ui tests; no CAN GPS |
| P-SETUP-22 | DroneCAN/UAVCAN | `GCSViews/ConfigurationView/ConfigDroneCAN.cs` | `SetupDroneCan` | `ui/setup` | see P-OUT-13 | 5 |<!--s--> in progress: H missing | as P-OUT-13 |
| P-SETUP-23 | Joystick | `Joystick/JoystickSetup.cs` | `SetupJoystick` | `ui/setup` | see P-JOY | 9 |<!--s--> in progress: H missing | as P-JOY |
| P-SETUP-24 | Compass/Motor Calibration | `GCSViews/ConfigurationView/ConfigCompassMot.cs` | `SetupCompassMot` | `ui/setup` | S | 5 |<!--s--> done | setup-optional.sitl.test |
| P-SETUP-25 | Range Finder, Airspeed, PX4Flow, Optical Flow, Parachute (only the chosen type's settings; live readings) | `GCSViews/ConfigurationView/ConfigHWRangeFinder.cs`, `GCSViews/ConfigurationView/ConfigHWAirspeed.cs` | `SetupRange`, `SetupAirspeed`, `SetupPx4Flow`, `SetupOptFlow`, `SetupChute` | `ui/setup` | S | 5 |<!--s--> done | setup-optional.sitl.test, joystick and setup specs |
| P-SETUP-26 | OSD (telemetry rates) | `GCSViews/ConfigurationView/ConfigHWOSD.cs` | `SetupOsd` | `ui/setup` | S | 5 |<!--s--> done | setup-pages.sitl.spec: the rates are on the vehicle |
| P-SETUP-27 | Camera Gimbal | `GCSViews/ConfigurationView/ConfigMount.cs` | `SetupGimbal` | `ui/setup` | S | 5 |<!--s--> done | setup-pages.sitl.spec: the gimbal's output moves |
| P-SETUP-28 | Antenna Tracker | `GCSViews/ConfigurationView/ConfigAntennaTracker.cs` | `SetupTracker` | `ui/setup` | S: Tracker SITL | 5 |<!--s--> done | setup-pages.sitl.spec on an antenna tracker |
| P-SETUP-29 | Bluetooth Setup, ESP8266 Setup | `GCSViews/ConfigurationView/ConfigHWBT.cs`, `GCSViews/ConfigurationView/ConfigHWesp8266.cs` | `SetupBt`, `SetupEsp` | `ui/setup` | H | 5 |<!--s--> in progress: H missing | radios.spec with simulated modules |
| P-SETUP-30 | FFT Setup | `GCSViews/ConfigurationView/ConfigFFT.cs` | `SetupFft` | `ui/setup` | S | 5 |<!--s--> done | setup-pages.sitl.spec: its settings are on the vehicle |
| P-SETUP-31 | Heli Setup | `GCSViews/ConfigurationView/ConfigTradHeli4.cs` |  | `ui/setup` | S: Heli SITL | 5 |<!--s--> done | setup-pages.sitl.spec on a helicopter; setup.sitl.test |
| P-SETUP-32 | Web Tools: AM32, TitanLRS, Backpack, EdgeTX Buddy | `GCSViews/ConfigurationView/ConfigWebTools.cs`, `GCSViews/ConfigurationView/ConfigTitanLRS.cs` | `SetupWeb` | `ui/setup` | E; see D-11 | 5 |<!--s--> done | platform.spec, with sites of the test's own |
| P-SETUP-33 | Advanced: Terminal, REPL, Security (secure boot), param loading, device info | `GCSViews/ConfigurationView/ConfigTerminal.cs`, `GCSViews/ConfigurationView/ConfigREPL.cs`, `GCSViews/ConfigurationView/ConfigSecure.cs` | `SetupTerminal`, `SetupSecurity` | `ui/setup` | S; H | 5 |<!--s--> in progress: H missing | radios.spec, core tests |
| P-SETUP-34 | Setup navigation: sections, greyed until connected | `GCSViews/InitialSetup.cs` | `SetupFailsafe` | `ui/setup` | E | 5 |<!--s--> done | setup-mandatory.spec, firmware.spec |

## P-CFG. CONFIG pages

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-CFG-01 | Full Parameter List: table, groups, search, in-place edit, enumerations, bitmasks | `GCSViews/ConfigurationView/ConfigRawParams.cs` | `Params` | `ui/config` | S; E | 4 |<!--s--> done | params.sitl.spec, params.spec |
| P-CFG-02 | Write Params, Refresh, Load, Save, Compare, Reset to Default, Commit | `GCSViews/ConfigurationView/ConfigRawParams.cs`, `Controls/paramcompare.cs` | `Params`, `WinCompare` | `ui/config` | S | 4 |<!--s--> done | params.sitl.spec: Commit, and the value there after a reboot |
| P-CFG-03 | Load-file dialog with calibration, out-of-range and missing tables | `ExtLibs/Utilities/ParamFile.cs` | `WinCompare` | `ui/config` | U: ported `ParamFileLoadTests` | 4 |<!--s--> done | core/test/params/files, params.sitl.spec |
| P-CFG-04 | Standard and Advanced Params | `GCSViews/ConfigurationView/ConfigFriendlyParams.cs` | `CfgStdParams` | `ui/config` | S | 4 |<!--s--> left out: F-11 | by the maintainer; TP hides them |
| P-CFG-05 | Basic and Extended Tuning for Plane, Copter, Rover; rover and RC9/RC10 fixes | `GCSViews/ConfigurationView/ConfigArduplane.cs`, `GCSViews/ConfigurationView/ConfigArducopter.cs`, `GCSViews/ConfigurationView/ConfigArdurover.cs` | `Tuning`, `CfgCopterBasic`, `CfgCopterExt` | `ui/config` | S | 4 |<!--s--> done | config-pages.sitl.test on copter, plane, quadplane and rover: each row written and read back |
| P-CFG-06 | GeoFence | `GCSViews/ConfigurationView/ConfigAC_Fence.cs` | `CfgFence` | `ui/config` | S | 4 |<!--s--> done | config-pages.sitl.test, config-pages.sitl.spec |
| P-CFG-07 | Onboard OSD: settings table, screens with drag layout | `GCSViews/ConfigurationView/ConfigOSD.cs` | `CfgOsd` | `ui/config` | S | 4 |<!--s--> done | config-pages.sitl.spec |
| P-CFG-08 | MAVFtp browser | `Controls/MavFTPUI.cs` | `CfgFtp` | `ui/config` | S | 4 |<!--s--> done | config-pages.sitl.spec |
| P-CFG-09 | Planner settings: every setting; named profiles | `GCSViews/ConfigurationView/ConfigPlanner.cs`, `GCSViews/ConfigurationView/ConfigPlannerAdv.cs`, `ExtLibs/Utilities/Settings.cs` | `Planner` | `ui/config` | E: each setting persists and takes effect | 4 |<!--s--> in progress: E missing | planner-restart.spec changes each and restarts (language.spec the language); the voice not changed, and the effect of these not proven: track length, full screen at start, flight summary, USB auto-connect, Dev updates |

## P-SIM. SITL

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-SIM-01 | Start Plane, Copter, Rover, Sub, Heli, QuadPlane and the rest of TP's tiles | `GCSViews/SITL.cs` | `Sitl` | `services/sitl` | E per OS | 4 |<!--s--> in progress: E missing | sitl-screen.sitl.spec and 34 models on macOS; not on Windows |
| P-SIM-02 | Binary download with progress and Cancel; reuse of downloaded files | `GCSViews/SITL.cs` | `Sitl` | `services/sitl` | E | 4 |<!--s--> done | services/test/sitl |
| P-SIM-03 | Home by map click; custom locations; ground height at home | `GCSViews/SITL.cs` | `Sitl` | `services/sitl` | S | 4 |<!--s--> done | sitl-screen.sitl.spec |
| P-SIM-04 | Swarm start on one link | `GCSViews/SITL.cs` | `Sitl` | `services/sitl` | S | 9 |<!--s--> done | swarm.sitl.test |

## P-LOG. Logs and analysis

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-LOG-01 | Logs tab: Dataflash list, download, Telemetry Logs list by vehicle type | `Log/LogDownloadMavLink.cs`, `GCSViews/FlightData.cs` | `Logs`, `FlyTlogs` | `core/logs, ui/logs` | S | 8 |<!--s--> done | logs.sitl.spec |
| P-LOG-02 | Log Index with map thumbnails; no duplicates; damaged logs flagged | `Log/LogIndex.cs`, `Utilities/TelemetryLogIndex.cs` | `Logs` | `core/logs, ui/logs` | U: ported index tests | 8 |<!--s--> done | services/test logs, logs.spec |
| P-LOG-03 | Log Browse: graph any field, presets, map, modes, events, parameters | `Log/LogBrowse.cs`, `graphs/mavgraphs.xml` | `Logs` | `core/logs, ui/logs` | E; U | 8 |<!--s--> done | logs.spec, logs.sitl.spec |
| P-LOG-04 | Dataflash, text log and ULog readers; multi-GB logs | `ExtLibs/Utilities/DFLog.cs`, `ExtLibs/Utilities/BinaryLog.cs`, `ExtLibs/Utilities/ULog.cs` |  | `core/logs, ui/logs` | U: field values equal TP; performance budget | 8 |<!--s--> in progress: U missing | core/test/logs, 110 MB in the app and 2 GB in a test; values not compared with Titan Planner |
| P-LOG-05 | Auto analysis | `LogAnalyzer/` | `Logs` | `core/logs, ui/logs` | U: output equal TP for reference logs; see D-10 | 8 |<!--s--> in progress: U missing | core tests; not compared with Titan Planner's program |
| P-LOG-06 | FFT, Spectrogram (Ctrl+Shift+L), with the fork's corrections | `ExtLibs/Utilities/fft.cs`, `ExtLibs/Utilities/Spectrogram.cs` |  | `core/logs, ui/logs` | U: numeric comparison with TP | 8 |<!--s--> done | core/test FFT, logs.spec |
| P-LOG-07 | Tlog tools: graph, KML and GPX, CSV, sort, map logs, extract parameters and waypoints | `Log/MavlinkLog.cs` | `FlyTlogs` | `core/logs, ui/logs` | U | 8 |<!--s--> done | services/test logs, logs.spec |
| P-LOG-08 | MATLAB export | `ExtLibs/Utilities/MatLab.cs` |  | `core/logs, ui/logs` | U | 8 |<!--s--> done | core tests |
| P-LOG-09 | Anonymise log; mag offsets from log | `Plugins/AnonymizeBinlogPlugin.cs` | `Tools` | `core/logs, ui/logs` | U | 8 |<!--s--> done | core tests, logs.spec |
| P-LOG-10 | Log download over SCP and SFTP | `Log/LogDownloadscp.cs` |  | `core/logs, ui/logs` | E | 8 |<!--s--> done | logs.spec with an SSH server of its own |

## P-TOOL. Tools window

Every tool in TP's Ctrl+F window. The mock lists 41; the source is authoritative.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-TOOL-01 | Tools window: cards by purpose, search, sensors table; Ctrl+F brings it forward | `temp.cs` | `Tools` | `ui/tools` | E | 9 |<!--s--> done | tools.spec |
| P-TOOL-02 | Vehicle: LRH Dashboard, Reboot, Safety Switch, QNH, Baro Height, Message Intervals, Signing, Restore Parameters, Force Accel and Compass Calibration, Proximity | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | tools-use.spec, tools.spec, outputs.spec (Signing) |
| P-TOOL-03 | Firmware & Hardware: Bootloader Upgrade, DFU Mode, APJ Tool, Decode Device IDs | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | tools-use.spec, firmware tests |
| P-TOOL-04 | Logs: Log Index, Sort TLogs, Map Logs, Anonymize Log, Mag Offsets from Log, Geotag Images | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | logs.spec, geotag.spec, tools.spec |
| P-TOOL-05 | Maps & Terrain: Custom GDAL Imagery, Import Map Tiles, Loaded DEMs, 3D Map Window | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | maps.spec, map3d.spec, tools.spec |
| P-TOOL-06 | Outputs & Links: MAVLink Mirror, NMEA, Cursor on Target, Follow Me, Moving Base | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | outputs.spec, outputs.sitl.test |
| P-TOOL-07 | Swarm: Formation, Follow the Leader, Follow Swarm | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | tools-use.spec, tools.spec (Formation), swarm.sitl.test |
| P-TOOL-08 | Video: OSD Video, VLC Stream | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | video.spec |
| P-TOOL-09 | Planner: Warning Manager, Mission Command List, Parameter Descriptions | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | tools.spec, fly-extras.spec |
| P-TOOL-10 | Developer: MAVLink Inspector, Decode Hex Packet, FFT | `temp.cs` | `Tools` | `ui/tools` | E: each opens and works | 9 |<!--s--> done | tools.spec, logs.spec |

## P-SWARM. Multiple aircraft

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-SWARM-01 | Swarm tab: list across links, commands to ticked aircraft, results per aircraft | `Swarm/` | `Swarm` | `ui/swarm` | S: three planes | 9 |<!--s--> done | swarm.sitl.test: three planes |
| P-SWARM-02 | Stacked Orbit: slots, confirmation, refusals | `Utilities/StackedOrbit.cs` | `Swarm` | `core/swarm` | U: ported `StackedOrbitTests`; S | 9 |<!--s--> done | core/test ported StackedOrbitTests, generators.sitl.test |
| P-SWARM-03 | Formation, Follow the Leader, Follow Path, Sequence | `Swarm/` | `Tools` | `core/swarm` | S | 9 |<!--s--> done | swarm.sitl.test: formation with three planes; the ground master, the path and the sequence with three copters |

## P-LRH. Long Range Hooligans dashboard

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-LRH-01 | Live tab: 60 s charts, range left, distance home, margin, amber and red banner; logo | `Controls/LRHDashboard.cs` | `WinLrh` | `ui/lrh` | U; V; S | 9 |<!--s--> done | setup-pages.sitl.spec: on a flying plane, with range enough, close and short |
| P-LRH-02 | Bingo tab: per-waypoint prediction, pack voltage by chemistry, margin | `Controls/PPS/BingoPlan.cs`, `Controls/PPS/BatteryModel.cs` | `WinLrh` | `core/lrh` | U: ported `PpsTests` | 9 |<!--s--> done | ported PpsTests |
| P-LRH-03 | PPS tab: load export, compare with prediction in steady flight | `Controls/PPS/PpsPerformance.cs`, `Controls/PPS/PpsDelta.cs` | `WinLrh` | `core/lrh` | U | 9 |<!--s--> done | core/test/lrh, tools.spec |

## P-JOY. Joystick

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-JOY-01 | Device list, axes, buttons, expo, reverse, deadzone, per-button functions and settings | `Joystick/JoystickSetup.cs`, `ExtLibs/ArduPilot/Joystick/JoystickBase.cs` | `SetupJoystick` | `services/joystick` | U; H: two controller types per OS | 9 |<!--s--> in progress: H missing | core/test/joystick, joystick.spec with a made-up gamepad |
| P-JOY-02 | RC override and `MANUAL_CONTROL` output at TP's rate; enable and disable; failsafe on loss | `ExtLibs/ArduPilot/Joystick/JoystickBase.cs` | `Main` | `core/joystick` | S | 9 |<!--s--> done | setup-optional.sitl.test: MANUAL_CONTROL drives a sub's thrusters |
| P-JOY-03 | Works while the window is not focused | `ExtLibs/ArduPilot/Joystick/JoystickWindows.cs` |  | `services/joystick` | H; see D-10 | 9 |<!--s--> in progress: H missing | macOS kept polling unfocused, without a joystick |

## P-PLG. Plugins and scripting

Blocked on D-03 and D-04.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-PLG-01 | Plugin host with TP's lifecycle and hooks | `Plugin/Plugin.cs`, `Plugin/PluginLoader.cs` |  | `plugins` | U; E | 10 |<!--s--> in progress: E missing | plugins.test (20); plugins.spec: lifecycle, Actions entry, FLY tab, CONFIG page, HUD drawing, markers, HUD menu; plugins.sitl.spec: a map menu command on two SITL vehicles. SETUP page, EKF slot, map layers: unit only |
| P-PLG-02 | Plugin manager (Ctrl+P) | `Plugin/PluginUI.cs` |  | `ui/plugins` | E | 10 |<!--s--> done | plugins.spec: Ctrl+P, enable and disable at once, errors, fresh-install defaults |
| P-PLG-03 | Bundled plugins ported: Shortcuts, Dowding, FaceMap, Initial Params Calculator, OpenDroneID, Terrain Maker, Anonymise Binlog, and the rest | `plugins/`, `Plugins/` |  | `plugins/bundled` | E per plugin | 10 |<!--s--> in progress: E missing | per plugin in docs/parity/plugins.md. e2e: HUD Items, Dowding and Make Terrain DAT (plugins-tools.spec), mass (plugins.sitl.spec, two vehicles); Terrain DAT bytes equal TP's code (terrain-dat.test); Dowding against a local server (outputs dowding.test). The other ported samples unit only; herelink, CAN, DTLS and profiler samples not ported |
| P-PLG-04 | Scripts: run, abort, console; TP's script API | `Script.cs`, `Scripts/` | `FlyScripts` | `plugins/scripts` | E: TP's sample scripts | 10 |<!--s--> done | scripts.sitl.test: TP's sample scripts on SITL; scripts.spec: select, run, abort, edit, console; abort.test |

## P-SYS. Install, update, data

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-SYS-01 | Installers per OS as a product of its own | `Msi/` |  | `desktop/packaging` | M per OS | 10 |<!--s--> todo |  |
| P-SYS-02 | Updater: stable and Dev channels; progress; checksums | `Utilities/Update.cs`, `Utilities/UpdateDownload.cs` | `Help` | `services/update` | U: ported `UpdateDownloadTests`; E | 10 |<!--s--> todo |  |
| P-SYS-03 | Own data folders; import of TP settings and files | `ExtLibs/Utilities/DataFolderMigration.cs`, `ExtLibs/Utilities/Settings.cs` |  | `services/storage` | U; E | 10 |<!--s--> todo |  |
| P-SYS-04 | App logs capped at 100 MB of each kind | `MainV2.cs` |  | `desktop/logging` | U | 2 |<!--s--> todo |  |
| P-SYS-05 | Usage statistics with opt-out | `ExtLibs/Utilities/Tracking.cs` | `Planner` | `services/telemetry` | U; see D-09 | 10 |<!--s--> todo |  |
| P-SYS-06 | Start-up: window appears whole and soon | `MainV2.cs` |  | `desktop` | performance budget | 2 |<!--s--> todo |  |
| P-SYS-07 | CI: build, test, package, checksums, release notes | `.github/workflows/main.yml` |  | `ci` | CI green | 0 |<!--s--> todo |  |

## P-MOB. Phone and tablet

Not in TP: an agreed addition (D-15). The phases are those of `13-mobile.md`, M0 to M7, and the mocks are in `reference/mobile/`.

| ID | Feature | TP source | Mock | Module | Proof | Phase | Status | Proven by |
|---|---|---|---|---|---|---|---|---|
| P-MOB-01 | The base: the app in a browser, on `development`, with the desktop app as it was |  |  | `web` | U; E: `check`, `test:e2e`, `test:web` | M0 |<!--s--> in progress: E missing | web.spec and check pass; the desktop app's pictures were not compared with those from before |
| P-MOB-02 | A TitanLRS TX module on the phone's USB: found, woken, connected at its speed, and again after the cable was out |  | `Connect`, `Found`, `Link` | `mobile`, `core/link` | U; H on a phone, with a handset and without | M1 |<!--s--> in progress: H missing | native.test: a made-up module is woken and its speed found. The Android project has not been compiled |
| P-MOB-03 | Parameters in the background: flying never waits for them |  | `Ready` | `core/params`, `ui` | E; H on a phone | M1 |<!--s--> in progress: H missing | Params_BG is on for touch; no phone was tried |
| P-MOB-04 | Layout by the device: desktop, phone or tablet, with a setting over it; every screen of the rail and every FLY tab within reach |  | `More`, `AllTabs`, `Tools` | `ui` | E at five sizes; V: the desktop unchanged | M2 |<!--s--> in progress: V missing | touch.test; touch.spec |
| P-MOB-05 | Shared parts for touch: sheets, stepper, number pad, safe areas, the least sizes |  | `TouchRules`, `Altitude` | `ui/components` | E: every screen at five sizes, no target under 44 | M2 |<!--s--> in progress: E missing | touch.spec covers the frame and FLY, not every screen; docs/parity/mobile.md has the gaps |
| P-MOB-06 | The slide: sends at 90% of its way, and nothing when let go sooner or canceled |  | `Slide`, `Arm`, `Modes` | `ui/components` | U; E | M2 |<!--s--> done | touch.test: 90% of the way; touch.spec: sent at the end, and nothing when let go sooner or canceled |
| P-MOB-07 | FLY on a phone, upright and on its side: top bar, HUD, map, panel, commands, the ring, Go here |  | `Fly`, `Dashboard`, `Tile`, `Actions`, `PressAndHold`, `GoHere`, `LandscapeFly`, `LandscapeVideo` | `ui/fly` | S: a flight with touch alone; H over the module | M3 |<!--s--> in progress: H missing | touch.sitl.spec: armed, taken off, sent to a point, brought home and disarmed with touch alone; touch.spec |
| P-MOB-08 | What shows when the cable, the aircraft or the laptop is lost; no heartbeats once the app has stopped |  | `CableOut`, `NoAircraft`, `NoLaptop` | `ui/fly`, `mobile` | S; H on a phone | M3 |<!--s--> in progress: S, H missing | NoLaptop seen with the server stopped; the direction to the aircraft is built and not tested |
| P-MOB-09 | FLY and video on a tablet, both ways up, and at 8 inches |  | `TabletFly`, `TabletUpright`, `TabletVideo`, `Tablet8` | `ui/fly` | S at three sizes; H | M4 |<!--s--> in progress: S, H missing | touch.spec at two tablet sizes, with a made-up vehicle |
| P-MOB-10 | PLAN with touch: a waypoint under the crosshair, the list, Read and Write, Offline Maps |  | `Plan`, `PlanAdd`, `OfflineMaps`, `TabletPlan` | `ui/plan` | S: made, written, read back and flown | M5 |<!--s--> in progress: S missing | seen with a made-up vehicle |
| P-MOB-11 | SETUP, TOOLS, PreFlight, the surface check read out loud, Search and parameters with touch |  | `Setup`, `Tools`, `PreFlight`, `Surfaces`, `Search`, `Param`, `TabletParams` | `ui` | S: a parameter found, changed and written | M5 |<!--s--> in progress: S missing | seen with a made-up vehicle; the surface check read out loud is built and not tested |
| P-MOB-12 | Joined to a laptop: view or control, one in control at a time, and what a viewer may call decided by the server |  | `LaptopConnection`, `Join`, `Joined` | `desktop`, `ui` | U: a viewer refused by the server; S with the Wi-Fi cut | M6 |<!--s--> done | share.test: a viewer and a tampered message refused by the server; share.sitl.test: flown by the device, which then drops off; share.spec: the code read from the screen, handed over, taken back |
| P-MOB-13 | In the field: sun, gloves, heat, battery, an hour's flight, a phone that goes to sleep |  |  | `mobile` | H | M7 |<!--s--> todo |  |

## P-FIX. Fixes the fork made over upstream

Each line below is behaviour TP corrected. A rewrite can reintroduce any of them. **Write one regression test per line**, in the phase that builds the feature it concerns. The text is from `reference/TP_CHANGES.md`.

- **P-FIX-01** Tuning: a rover's Write Params writes its changes, which went to the vehicle as they were typed (RC9 and RC10 on a copter's too); the pitch and roll lock works from Copter 3.4 on and on quadplanes; Refresh reads planes and rovers; a plane's roll and pitch I max isn't shown a hundredth of what it is; and Copter Basic Tuning has its settings on current firmware
- **P-FIX-02** A number field keeps its parameter's step each time its page opens, and goes back to the vehicle's value when the vehicle doesn't take one
- **P-FIX-03** Camera Gimbal doesn't set an output to the camera trigger just by being opened (`CAM_TRIGG_TYPE` 2 or 3), and antenna tracker tuning sets the servo outputs' limits, not the radio channels'
- **P-FIX-04** A downward range finder's distance keeps its centimeters; OSD doesn't lower telemetry streams that are faster than it needs
- **P-FIX-05** Sik Radio keeps a value that isn't in its lists and saves settings with "/" in their names; RTK/GPS Inject's Survey Again forgets the saved position, saved positions load where a comma is the decimal point, and NTRIP doesn't overwrite the serial port's speed
- **P-FIX-06** FFT and the spectrogram have the right frequencies and levels for short logs and newer logs with several IMUs, and a joystick's repeated servo waits in seconds, as ArduPilot takes it
- **P-FIX-07** DroneCAN: a silent node shows as silent, the right-click menu acts on the node clicked, a failed connect doesn't leave Disconnect showing, and letters typed for a parameter aren't taken as 0
- **P-FIX-08** NMEA output's date is in UTC and its rates are read the same in any language; Moving Base opens a serial port again after a TCP server was used
- **P-FIX-09** Survey: a held heading follows the lines and servo triggers are remembered; Simple Grid loads its settings; Geotag Photos adds the altitude base to heights above home
- **P-FIX-10** The 3D map doesn't hit the intermittent `Destination array was not long enough` crash
- **P-FIX-11** Connecting or loading params doesn't crash when the progress dialog closes before it finishes
- **P-FIX-12** HUD text always draws the right characters; upstream's OpenGL HUD can show "FAILSAFE" as "FAI AFE" or an altitude as "SS"
- **P-FIX-13** SITL starts with home at the ground height of the chosen point, so terrain readings match
- **P-FIX-14** The Messages tab keeps updating on long flights, keeps your place when scrolled up, and has a right-click **Clear Messages**
- **P-FIX-15** Battery 2's pins, readings and calibration work, and its amps per volt is written where current firmware has it
- **P-FIX-16** Opening a Setup page writes nothing to the vehicle
- **P-FIX-17** Motor Setup puts motors 9 to 12 on their own output functions (82 to 85) and finds motors on outputs 17 to 32
- **P-FIX-18** The Actions tab's speed starts at the vehicle's cruise speed, and a command the vehicle refuses says so
- **P-FIX-19** ADSB shows every setting of the receiver and of avoidance, and its flight ID and registration are sent
- **P-FIX-20** Telemetry shows the latest reading: battery 1 and 2 voltages (as batteries 3 to 9), vertical speed, the HUD's target altitude and airspeed, and the SiK radio SNR, on the Dashboard, the HUD, the gauges and the Battery Monitor page; upstream blends each reading with the ones before
- **P-FIX-21** The app's own logs are kept to 100 MB of each kind, where they grew without end, and the zips of downloaded elevation data and GStreamer go once they are unpacked
- **P-FIX-22** Connecting reads the rally points and the fence in the background, so a slow link doesn't freeze the window
- **P-FIX-23** Home, the mission, the fence and the rally points can be read at the same time without one taking another's answer: connecting to an armed vehicle doesn't put home at its first rally point
- **P-FIX-24** Mission transfers with ArduPilot always use the `_INT` messages (`MISSION_REQUEST_INT`, `MISSION_ITEM_INT`), so connecting to an armed vehicle doesn't draw its "got MISSION_REQUEST; use MISSION_REQUEST_INT!" warning
- **P-FIX-25** Distance traveled is counted as the aircraft's OSD counts it: the ground speed over time while armed, every 100 ms, ignoring speeds under 0.18 m/s
- **P-FIX-26** The EKF status window keeps working on long sessions instead of failing with a GDI+ error
- **P-FIX-27** SSH (terminal, SCP/SFTP log download, Solo tools) uses SSH.NET 2026, with current key exchanges and ciphers and the `ScpClient` security fixes (upstream PR #3729)
- **P-FIX-28** **TFRs** in the 2D Map Settings shows the US temporary flight restrictions on the DATA map, from the FAA: red while in effect (daily hours too), orange while scheduled. They refresh every 15 minutes, stay for a day without internet, and the settings say how old they are (upstream PR #3957, with the FAA in place of its feed)
- **P-FIX-29** The Log Index lists each log once however often its folder is scanned, a damaged log as one that can't be read, and distances in meters whatever the planner's unit (upstream PR #3945, with fixes)
- **P-FIX-30** The mission on the maps is drawn as ArduPilot flies it: every plane loiter's circle (at `WP_LOITER_RAD` where it has no radius of its own), a copter's circles, the return home, takeoffs from where the vehicle last landed, jumps that lead to other jumps, and tight splines and arcs on their real curve (upstream PR #3668, with fixes)
- **P-FIX-31** The DATA map's mission progress counts each leg from the waypoint before it, in the mission's order
- **P-FIX-32** The PLAN tab's distances and gradients, and the 3D map's mission line, leave out ROIs, which aren't flown to
- **P-FIX-33** The mission style editor asks before dropping unsaved changes and keeps a style saved in any folder
- **P-FIX-34** The map pictures beside logs are square around the flight, with the track where it was flown, and leave out the positions from before the GPS fix, which stretched some across an ocean (those are made again)
- **P-FIX-35** On Plane, the guided target's altitude on the map follows a **Set Alt** from the Actions tab
- **P-FIX-36** ADS-B from adsb.lol works (it requires a User-Agent) and stays within its rate limit
- **P-FIX-37** Elevation (SRTM) lookups are thread-safe and never block the UI behind a slow load
- **P-FIX-38** The Full Parameter List opens without crashing, and Flight Modes populates its `RCx_OPTION` lists on load
- **P-FIX-39** Starting a camera that another program holds open fails gracefully instead of crashing
- **P-FIX-40** Dashboard items repaint after context-menu edits, the panel never outgrows its tab, and the default layout has no duplicate "distance to home"
- **P-FIX-41** The 3D map's nav-bearing line points at the actual waypoint, and the PLAN and DATA maps stay in sync
- **P-FIX-42** Survey (Grid) camera footprints follow the PLAN altitude mode: in Terrain they keep their size over rising ground, in Absolute they are taken from the altitude above sea level, and none is drawn where the camera would be at or under the ground; upstream always takes the altitude as relative to home
- **P-FIX-43** Aborting a script when none is running is a no-op rather than a crash
- **P-FIX-44** With Bluetooth on, the scan for Bluetooth telemetry radios doesn't crash the app as it finishes
- **P-FIX-45** Servo Output's function dropdown shows the real value for REAL32-stored integer params such as `SERVOn_FUNCTION`; upstream truncates and can show the option below (Gripper for LandingGear)
- **P-FIX-46** Firmware flashing and the installer/release zip work on current .NET builds
- **P-FIX-47** Builds cleanly in Visual Studio 2022 and with `dotnet build` / `dotnet test`

## P-UP. Behaviour inherited from upstream that the fork calls out

From the "Upstream Base" section of `reference/TP_CHANGES.md`. Same rule: one test per line.

- **P-UP-01** 32-bit MAVLink system IDs everywhere (GCS id, vehicle lists, map markers)
- **P-UP-02** Plugins can add actions to the Actions tab dropdown and draw on the HUD (`OnCustomPaint`)
- **P-UP-03** MAVFtp: recursive folder delete, file modification dates, and a Dokan driver check before mounting
- **P-UP-04** A hardened built-in HTTP server: connection limits, no path traversal, guided-mode endpoint limited to localhost; `[link;...]` markup only opens http(s) targets
- **P-UP-05** NTRIP GGA sent from the live vehicle position
- **P-UP-06** Packaged Linux builds (`Linux/build.sh`, `run.sh`) and a touch-friendly main menu on Linux
- **P-UP-07** The WPOverlay2 mission pipeline, `MissionSegmentizer` arcs, and `ThemeManager` theming of ListBox/PropertyGrid
- **P-UP-08** Correct behaviour on Turkish-locale systems for `.BIN` log detection, KMZ export and mode changes by name; MSI requires .NET Framework 4.7.2
- **P-UP-09** Link quality counts reordered MAVLink packets (UDP over LTE, Starlink, VPNs) as received, so the HUD shows the real loss
- **P-UP-10** The RF Map outline (Ctrl+W) shows the real line-of-sight range at the aircraft's current height
- **P-UP-11** Mission, fence and rally uploads don't send the vehicle an extra MISSION_ACK
- **P-UP-12** Ctrl-click and Ctrl-drag on the PLAN map, which select waypoints, don't give an error on the Fence and Rally tabs
- **P-UP-13** Writing a fence or rally points leaves the vehicle's waypoint and loiter radius alone; only writing a mission sets them
- **P-UP-14** A WinForms firmware picker with filters for platform, vehicle type, release and version
- **P-UP-15** MAVLink mirrors (MAVLink Output) can be added and stopped safely while connected, and a TCP listener accepts a new client without crashing
- **P-UP-16** Saved POIs load once, without duplicates, and are never overwritten by a failed read
- **P-UP-17** tlog playback selects the vehicle rather than the recording GCS; the PLAN home box shows altitude in display units
- **P-UP-18** COM port lists survive misbehaving Bluetooth drivers; signed driver for Pixhawk 6C
- **P-UP-19** SkiaSharp 3 on the desktop and faster drawing on Linux/Mono; Altitude Angel is removed
- **P-UP-20** PLAN: a tick column and, with any ticked, **Verify WP Height** to set the ticked waypoints' altitudes from the terrain, and a **Fence Circle Around Home** map menu item
- **P-UP-21** Long status messages sent in chunks show as one message
- **P-UP-22** MAVLink cameras: custom camera settings from the gimbal video window, and their photos marked on the map
- **P-UP-23** EKF status and position accuracy from `ESTIMATOR_STATUS` (PX4)
- **P-UP-24** CoT output keeps sending after its window closes and marks its tracks stale on exit
- **P-UP-25** Battery capacity and calibration boxes take '.' or ',' as the decimal separator; Copter 4.7 tuning names and IMAX scaling
- **P-UP-26** Signing keys survive network changes; OpenDroneID never sends the operator ID's private key; vehicle text can't add links to message boxes
- **P-UP-27** Pinch to zoom the map on touch screens; GDAL 3.12, IronPython 3.4.2, and plugins compiled with Roslyn only

## Count

350 rows at the time of writing: 276 feature areas in the tables, 47 fork fixes, 27 upstream behaviours.
