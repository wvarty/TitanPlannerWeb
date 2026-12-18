# Vehicle state

TP source: `ExtLibs/ArduPilot/CurrentState.cs`, `FlightInfo.cs`, `FlightRecord.cs`, `Common.cs` (mode lists, `speechConversion`), `Mavlink/StatusTextAssembler.cs`, and from `Mavlink/MAVLinkInterface.cs` the status texts and `HOME_POSITION`. Ported to `packages/core/src/state/` (paths below are under it) and `packages/core/src/util/units.ts`. Tests are in `packages/core/test/state/`.

## Behavior

| Behavior in TP | Where | Test |
|---|---|---|
| Every public field and property of `CurrentState`, by name and type | `fields.ts`, `current-state.ts` | `snapshot.test.ts`: has every public member of TP by its name |
| `[DisplayText]`, `[GroupText]`, `GetItemList`, `GetNameandUnit`, `StringCompareTo` | `field-info.ts` | `snapshot.test.ts`: fieldInfo |
| Display units (`MainV2.ChangeUnits`) | `util/units.ts` | `snapshot.test.ts`: units |
| Own packets only, but RADIO and RADIO_STATUS from anyone, and NAMED_VALUE_FLOAT from any component of the vehicle | `handlers.ts` `isForVehicle` | `handlers.test.ts`: whose packets count |
| The vehicle's clock: the wall clock live, the log's in playback | `current-state.ts` `handle` | `handlers.test.ts`: in playback...; `flight-record.test.ts`: EveryVehiclesClockRunsOnALink |
| Attitude, position, GPS 1 and 2 with their unknown values, VFR_HUD, wind, navigation targets, home | `handlers.ts` | `handlers.test.ts`: attitude, position and speed |
| HEARTBEAT: mode, armed, landed, failsafe, "(SAFETY)" | `handlers.ts` | `handlers.test.ts`: mode and arming |
| HIGH_LATENCY, HIGH_LATENCY2 | `handlers.ts` | `handlers.test.ts`: HIGH_LATENCY and HIGH_LATENCY2 |
| Batteries 1 to 9, cells 1 to 14, unknown values | `handlers.ts` | `handlers.test.ts`: battery |
| SYS_STATUS sensor bits, the warning for the first bad one, InternalError | `handlers.ts`, `sensors.ts`, `strings.ts` | `handlers.test.ts`: health |
| EKF_STATUS_REPORT, with ESTIMATOR_STATUS standing in after 5 s without it | `handlers.ts` | `handlers.test.ts`: health |
| RC, servos, ESCs, IMUs, rangefinders, terrain, pressure, hygrometer, EFI, generator, gimbal, PID, transponder, board | `handlers.ts` | `handlers.test.ts`: sensors, the rest |
| NAMED_VALUE_FLOAT into `customfield0` to `customfield19` | `handlers.ts`, `shared.ts` | `handlers.test.ts`: NAMED_VALUE_FLOAT takes the next free custom field |
| `UpdateCurrentSettings`: 20 Hz, link quality, time in the air, wind estimate, stream requests | `current-state.ts` `update` | `update.test.ts`: update |
| Distance traveled: 100 ms steps, standing still, gaps | `current-state.ts` | `update.test.ts`: counts the distance..., a gap in the telemetry... |
| Climb rate, vertical speed and air acceleration from the last values; low airspeed | `current-state.ts`, `handlers.ts` | `update.test.ts`: climb rate..., acceleration... |
| `battery_mahperkm`, `battery_whperkm`, `battery_kmleft` | `current-state.ts` | `current-state.test.ts` (CurrentStateTests); `update.test.ts`: the battery left |
| Distance and direction to home, the tracker and the moving base; turn, QNH, radio range | `current-state.ts` | `update.test.ts`: places |
| `GeoFenceDist` | `fence-distance.ts`, `geo.ts` | `update.test.ts`: GeoFenceDist |
| `ResetInternals` | `current-state.ts` | `update.test.ts`: resetInternals... |
| Status texts in chunks | `statustext.ts` | `statustext.test.ts` (StatusTextChunkTests) |
| Messages (the last 1000), `messageHigh` for 10 s, severity, another component's texts | `current-state.ts` | `statustext.test.ts`: status texts in messageHigh |
| Speech for modes, waypoints and status texts | `current-state.ts`, `speech.ts` | `handlers.test.ts`: speaks the mode...; `update.test.ts`: speechConversion |
| Flights: start, end, samples, summary | `flight-record.ts`, `flight-info.ts`, `current-state.ts` | `flight-record.test.ts` (FlightRecordTests) |
| Mode lists, names, order, VTOL modes | `modes.ts`, `generated/modes.ts` | `modes.test.ts` |

## Kept as TP has it

| What | Effect |
|---|---|
| HIGH_LATENCY2 compares each masked failure bit with 1 | Only a GPS failure is told of |
| PX4 mode numbers are `(AUTO << 16) + sub << 24` | The AUTO modes never match, so a PX4 in one keeps the last mode's name. "Stabalized" is TP's spelling |
| BATTERY_STATUS goes past the `current` setter | A battery without a current sensor reads -0.01 A, and 0 from SYS_STATUS |
| RC_CHANNELS_RAW takes the RSSI over 255, RC_CHANNELS over 254 with 255 unknown | Unknown reads 100 % in the first |
| HIGH_LATENCY2 `eph`, `epv` and `climb_rate` are not taken in their units | They read 10 or 100 times too much |
| RAW_IMU `speedup` starts only within 10 s of the vehicle's boot | It stays 0 on a later connection |
| The time in the air goes up once per `update` at most | It is short in a log played faster than that |

## Different from TP

| What | Why |
|---|---|
| A sub has the modes of ArduSub | TP has no list for one: its mode stays "Unknown", and none can be set |
| Autoland, Turtle, and a rover's Dock and Circle are known from the start | TP has them once the parameter metadata is downloaded, and shows the mode before until then |
| SI units throughout | Converted where shown. TP converts `climbrate` and `verticalspeed` twice when worked out from the altitude, and mixes units in the wind estimate, `QNH` and `horizondist` |
| `targetalt` and `targetairspeed` are rounded in SI | TP rounds the displayed number |
| 64-bit floats | TP stores most as 32-bit |
| `AIRSPEED_MIN`, `SERVOn_*` and `AOA_CRIT` are the vehicle's own | TP reads the selected vehicle's for every one |
| Times that TP takes from the wall clock in playback are the log's | `messageHigh`, message times, flight samples |
| Unset times are `MIN_DATE` in ms; `uid` in a snapshot is decimal text; `xpdr_flight_id` is text | Structured clone and JSON |
| `messages` is not in the snapshot | It has `onStatusText` |
| `onStreamsDue` asks for the streams | The state has no link. TP also calls `Camera.RequestMessageIntervals` and `GimbalManager.Discover` there: the link host's |
| FlightStarted and FlightEnded are per vehicle, not static | No global state |
| RAW_IMU `speedup` skips two packets in the same millisecond | It would divide by zero |
| The Ukrainian field names of `GetFieldDesc` are not ported | Nothing in TP calls it |
