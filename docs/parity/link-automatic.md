# What the link does by itself

Everything Titan Planner sends or answers on a link without a press, once it is open or a vehicle is heard, and where this app does the same. Line numbers are of the reference clone; ours are of this tree. `MI` is `ExtLibs/ArduPilot/Mavlink/MAVLinkInterface.cs`.

Tests named below: `auto` is `packages/core/test/host/link-automatic.test.ts`; `auto-sitl` is `apps/desktop/test/link-automatic.sitl.test.ts` (ArduCopter); `link` is `packages/core/test/link/link.test.ts`.

| Behaviour | TP | Ours | Test |
|---|---|---|---|
| Heartbeat while connecting (one with each wait) | `MI` 1199 (getHeartBeatAsync) | `core/src/link/link.ts` 193, 200 | link (connect) |
| Hello on connect: STATUSTEXT three ways (MAVLink 1, 2, 2 signed), a heartbeat, the version three ways (REQUEST_MESSAGE, REQUEST_AUTOPILOT_CAPABILITIES, AUTOPILOT_VERSION_REQUEST), DO_SEND_BANNER | `MI` 947-972, 6117 | `link.ts` 221-236 | auto, link |
| Parameters on connect (MAVFTP, else by list), in the background or not, and the other vehicles' | `MainV2.cs` 2010-2031, `MI` 974 | `ui/src/stores/after-connect.ts` 26-60; P-CORE-05, 06 | P-CORE-05, 06 |
| Mission on connect (setting `loadwpsonconnect`), rally and fence for the maps, by the link host's list of the vehicle's parameters | `MainV2.cs` doConnect, ReadRallyAndFence | `after-connect.ts` afterConnect | P-CORE-11; `after-connect.test.ts` |
| Heartbeat each second, one per kind of link in use (1, 2, signed) | `MainV2.cs` 3359-3433 | `link.ts` 566-569, 596 | link (connect) |
| Missing parameters polled, two a second, when disarmed and 60 s after connect | `MainV2.cs` 3382 | `link.ts` 576 | link |
| Version asked every 20 s while the vehicle has given no capabilities and no version | `MainV2.cs` 3403 | `link.ts` 573 (the version check added) | auto |
| Stream rates: each of 7 streams, twice, when its rate is off, every 38 s | `CurrentState.cs` 5030-5061, `MI` requestDatastream | `link.ts` 610 | link (connect) |
| Camera message intervals and gimbal manager discovery every 38 s | `CurrentState.cs` 5053-5054 | `core/src/host/camera.ts` 111 | camera.test |
| Camera found: 2 s after a camera or the autopilot is heard, its information and settings asked | `MI` 551-587 | `camera.ts` 81-95 | camera.test, camera.sitl.test |
| Gimbal device heard (154, 171-175): GIMBAL_DEVICE_INFORMATION asked of all, 2 s after | `MI` 589-612, `GimbalProtocol.cs` 26 | `camera.ts` 86 (added) | auto |
| Gimbal manager looked for 2 s after the autopilot, a companion computer or a ground station (190-194) is heard | `MI` 614-637, `GimbalManagerProtocol.cs` 39 | `camera.ts` 89 (added for 190-194), 95 | auto |
| TIMESYNC answered when it carries no time of ours; offset kept when it does | `MI` 6074-6100 | `link.ts` 524 | auto |
| CAN node heard without a heartbeat: UAVCAN_GET_NODE_INFO, once | `MI` 5478-5494 | `link.ts` 425-429 | auto |
| Parameters stored (PREFLIGHT_STORAGE) 10 s after the last write, setting `autoParamCommit` | `MI` 5593-5606 | `link.ts` 578-584 | safety.test |
| TERRAIN_REQUEST answered with TERRAIN_DATA, on every link | `MI` 777, `ExtLibs/Utilities/TerrainFollow.cs` | `packages/outputs/src/terrain.ts` | terrain.test, terrain.sitl.test |
| Home read back as the selected vehicle arms: mission item 0, 5 retries 2.5 s apart, into the home location | `MainV2.cs` 3285-3316, `MI` 3559 (getWPAsync) | `core/src/host/home-on-arm.ts` (added) | auto, auto-sitl |
| Traffic to the vehicle: each second one ADSB_VEHICLE of the 10 nearest within 10 km, not from MAVLink, when ADSB is on | `MainV2.cs` 3559-3617 | `packages/outputs/src/traffic.ts` 104-115 | traffic.test, adsb.test |
| Transponder: once its status is heard (and it is not unavailable), its status asked for each second; again after it was lost | `GCSViews/FlightData.cs` 5824, 8532-8538 | `core/src/host/transponder.ts` 22-28 (added) | auto |
| Joystick: RC_CHANNELS_OVERRIDE or MANUAL_CONTROL while one is enabled | `MainV2.cs` 2691 | `core/src/host/joystick.ts` | joystick.md |
| Mirror, NMEA, tracker and other outputs the user turned on | `MI` ProcessMirrorStream and others | `packages/outputs` | outputs.md |
| "WARNING No Data for N Seconds" when armed and silent 3 s | `MainV2.cs` 3272 | `core/src/host/speech.ts` 144 | speech.test |
| AIS_VESSEL kept by MMSI from every link for 5 minutes, drawn on the FLY map as TP's green boat turned to its heading, tooltip MMSI, speed, turn rate on hover | `ExtLibs/ArduPilot/AIS.cs` 16-50, `GCSViews/FlightData.cs` 5582-5602, `ExtLibs/Maps/GMapMarkerAISBoat.cs` | `core/src/host/ais.ts`, `ui/src/map/airspace/AisLayer.tsx`, `ais.ts` (added) | auto, ui link-automatic.test, `apps/desktop/tests/ais.spec.ts` |
| Newer official firmware named after a connect: newest OFFICIAL per mav-type from ArduPilot's manifest, the first whose vehicletype is in the version string's first word; "New Firmware-<type> <version>", "New firmware available / <type> <version> / Please upgrade", Release Notes link, "Show me again?" kept as `SHOWAGAIN_<title>` per version; quiet when the list can't be had | `MainV2.cs` 2060-2090, `APFirmware.cs` 292, `VersionDetection.cs`, `Common.cs` 291 | `core/src/firmware/newer.ts`, `services/src/firmware/index.ts` (`firmware.newer`), `ui/src/stores/newer-firmware.tsx` (added) | core/test/firmware/newer.test (a local list), ui link-automatic.test |

## Different on purpose

- The hello says "Titan Planner Web". TP says "Mission Planner " and its version.
- A home that cannot be read on arming is the HUD's warning, "Failed to update home location (sysid)". TP opens a message box, which would stop whoever is flying.
- The version is not asked of another ground station (type GCS) every 20 s. TP asks every component it has heard.
- The transponder's status is asked for by the vehicle it came from, if that one is selected. TP keeps one flag for the app, whichever vehicle is selected.
- Requests wait by subscription, side by side (docs/adr/0003-links-are-event-driven.md). The packets are the same.
- Nothing is sent on a read-only link or in playback.
- The firmware notice waits up to 30 s for the version string, which comes with the banner. TP's connect has it by then because it waits for the parameters.
- A ship's tooltip shows while the pointer is over it, as in TP. It is drawn with the map's markers, not on TP's overlay, so it sits above the planes.

## Bugs in TP fixed here

- `VersionDetection.cs` 44-47: a version ending in one letter ("3.2a") takes the letter from the wrong group and throws, so no notice. Here "a" counts as 1, "b" as 2, as its comment means.
- `MainV2.cs` 3250-3263 and `CurrentState.cs` 5000-5010: with no packet for a second the link quality is to fall by a fifth each second, but UpdateCurrentSettings sets it back from the packet counts many times a second, so it shows 100 with a dip each second until 10 s have passed. Here it falls as meant (`packages/core/test/state/update.test.ts`). It also goes on falling once the link is lost, as TP's SerialReader updates the state with the port closed; ours had stopped, and a vehicle whose cable was pulled kept showing 100% (`packages/core/test/host/link-host.test.ts`).
- `MAVLinkInterface.cs` 5311-5370 (readPacketAsync): the packets received and lost that the link quality comes from are multiplied by 0.8 every 5 s, so a loss stays in it for minutes, and the result is cut down to a whole number, so one lost packet showed 99% for minutes on a link losing nothing (TP's single floats: about 5 minutes). Here they are counted over the last two seconds, and it is 100 only with nothing lost in them, which shows the link as it is now. The Connection panel's link card uses the same two seconds, for all its vehicles (`packages/core/test/link/recent-loss.test.ts`, `packages/core/test/link/link.test.ts`).
- `GCSViews/FlightData.cs` 5597-5600: the ship's speed and turn rate are divided as integers, so 5.99 m/s shows 5. Here they are rounded.

- `MainV2.cs` 3403: TP asks a ground station for its version every 20 s. Ours doesn't (see above).

## Not proven

- The gimbal and transponder requests are tested only against a scripted vehicle. The SITL used has neither a MAVLink gimbal device nor a transponder.
- The newer-firmware dialog has not been opened in an app test. Its wording, key and the check are unit-tested; the services method fetches ArduPilot's real list, which the tests don't reach.
