# Logs: readers, analysis, exports, index, download

Rows P-LOG-01 to P-LOG-09 (what is not a screen), P-FIX-06, 21 (zips), 25, 29, 34, P-UP-08 and the log parts of P-TOOL-04.
Code: `packages/core/src/logs`, `packages/core/src/host/logs.ts`, `packages/services/src/logs`, `apps/desktop/src/linkhost/log-files.ts`.
Methods: `packages/core/src/api/services-logs.ts` (`logs.*`) and `packages/core/src/api/logs.ts` (`dataflash.*`). The screens have their own file.

Tests, in `packages/core/test/logs` unless a path is given: D `dataflash.test.ts`, G `graph.test.ts`, F `fft.test.ts`, A `analysis.test.ts`,
E `export.test.ts`, S `summary.test.ts`, L `download.test.ts`, V `packages/services/test/log-service.test.ts`, I `apps/desktop/test/logs.sitl.test.ts` (ArduPilot SITL).

| In Titan Planner | Where | Proof |
|---|---|---|
| .bin and .log readers, instances, units, multipliers, times, noise between messages | `ExtLibs/Utilities/DFLog.cs`, `DFLogBuffer.cs`, `BinaryLog.cs` | D: TP's DataFlashLogTests under their names. By hand: every numeric field of a SITL flight (76 types, 274,417 messages) summed equal to pymavlink's DFReader |
| ULog reader | `ExtLibs/Utilities/ULog.cs` | G, on a synthetic log made by PX4's format description. No real PX4 log was read |
| Telemetry logs as a log with types | `Log/MavlinkLog.cs` | S, E |
| Logs of gigabytes | `DFLogBuffer.cs` | By hand: 1.07 GB, 25 million messages: opens in 0.46 s with 438 MB in use, a first graph in 0.13 s, a page of the table in 26 ms at most |
| Graph a field, its modifiers, min/max/mean | `Log/LogBrowse.cs` GraphItem, DataModifer | G, V |
| Ready-made graphs and the functions they use | `mavgraph.cs`, `graphs/*.xml` | G: all 363 are there and parse, but for 8 expressions with functions TP doesn't have either. Not proven: each function's values against MAVExplorer's |
| Modes, events, errors, messages, parameters, GPS tracks, photos, missions | `Log/LogBrowse.cs` | D, G, S, V |
| Notes on fields and instances from parameters | `LogBrowse.get_extra_info`, `get_instance_info` | Not proven by a test |
| Descriptions of messages from LogMessages.xml | `LogMetaData` | V |
| FFT of batches, ACC/GYR, IMU; of a WAV; magnitude and dB | `fft.cs`, `Controls/fftui.cs` | F: known sines. By hand: equal to numpy's on a flight's 73 batches |
| Spectrogram and its colors | `Utilities/Spectrogram.cs`, `Controls/SpectrogramUI.cs` | F |
| Auto Analysis: 17 checks and the report | `LogAnalyzer/py2exe`, `Utilities/LogAnalyzer.cs` | A: a test for each check. Not proven: equal to the Python program, which needs Python 2 and was not run |
| KML/KMZ with a color for each mode, missions, planes, first person tour; GPX | `LogOutput.cs`, `Log/MavlinkLogBase.cs` | E, V. Not opened in Google Earth |
| Bin to Log | `BinaryLog.ConvertBin` | D, E |
| CSV, telemetry log as text and CSV, DashWare | `LogBrowse.cs`, `MavlinkLog.cs`, `DashWare.cs` | E |
| Parameters and waypoints out of a log, rally points | `LogOutput.cs`, `MavlinkLog.cs` | E: LogExportsUseInvariantDecimals |
| RINEX of raw GPS | `LogOutput.writeRinex` | E: the same test. Not read by a RINEX program |
| MATLAB | `MatLab.cs` | E. By hand: scipy's loadmat gives all 98 matrices of a SITL flight equal to pymavlink's values. Not opened in MATLAB |
| Anonymize | `Plugins/AnonymizeBinlogPlugin.cs`, `Privacy.cs` | E. By hand: pymavlink finds all of a flight's positions moved by one distance and nothing else changed |
| Files out of FILE messages; corrections out of a telemetry log; splitting a log | `LogBrowse.cs`, `temp.cs`, `DFLogBuffer.SplitLog` | E |
| Mag offsets from a log | `MagCalib.cs` | E: a made sphere. Not proven on a real flight |
| Log Index: each log once, damaged ones marked, flight time, distance, track for the picture | `Log/LogIndex.cs`, `LogIndexList.cs`, `TelemetryLogIndex.cs` | S: TP's FlightTotalsTests, LogIndexTextTests, TelemetryLogIndexTests; V |
| Another folder for the index, for deleting and for sorting | `LogIndex.cs` Choose Folder, `temp.cs` Sort TLogs | V; `packages/services/test/logs.test.ts` |
| Sort TLogs: by vehicle type and system id, dataflash logs too | `ExtLibs/Utilities/LogSort.cs` | `packages/services/test/logs.test.ts`, with a 2 GB .bin and a telemetry log whose heartbeats come late |
| List, download and erase the vehicle's logs | `Log/LogDownloadMavLink.cs`, `MAVLinkInterface.GetLog` | L; I: a log stopped, gone on with and compared is the vehicle's file to the byte |

Conversions of the 1.07 GB log, by hand: anonymized in 9 s (454 MB in use), CSV 81 s (497 MB), KMZ 2 s (649 MB), MATLAB 56 s (2.7 GB), analysis 7 s (1.7 GB).

P-FIX-21: `services/src/elevation/srtm.ts` deletes its zips once unpacked; no GStreamer is downloaded. P-FIX-25: the index counts distance with `summary.ts`; the one shown in flight is in `state/flight-record.ts`.
P-UP-08: names are compared without regard to case and not by the system's language.

## Bugs in TP fixed here

| TP | What ours does |
|---|---|
| `LogBrowse.cs`: a plain type mixes the values of all its instances in one line | The first instance |
| `mavgraph.cs`: all alternatives of a ready-made graph are drawn at once | The first that the log has all of |
| `mavextra`: filters keep their state from one graph to the next; `mag_yaw` uses a declination that isn't set | Each graph starts anew; the declination is looked up |
| `LogBrowse.get_extra_info`: describes a log by the parameters of the vehicle that is connected; GPS_TYPE is off by two | The log's own parameters |
| `DFLog.cs`: messages of a text log end at their first comma; GPS week 0 dates a log 1980; leap seconds are today's | Whole texts; a fix is waited for; those of the log's date |
| `DFLogBuffer.cs`: a message cut short at the end is shown | Left out |
| `LogBrowse.cs`: a division by 0 as a modifier puts infinity on the graph | Refused |
| `ULog.cs`: int8 read as unsigned, formats kept over logs, appended data not read | Read as PX4 describes it |
| `MAVLinkInterface.GetLog`: the second half never gives up; a whole number of packets waits 3 s; no LOG_REQUEST_END; Cancel deletes what came | Gives up after 10 s of silence, knows the end, ends the request, keeps the part and goes on from it |
| `LogSort.cs`: a log that can't be sorted stays without a word | Read a piece at a time, so size doesn't matter; each log left behind is answered with the reason |
| `fft.cs` FreqTable: whole-number division gives wrong frequencies | `i * rate / size` |
| `LogOutput.cs`: more than 200 modes fail; the .kmz gets a lower-case name; the path has a hole at each change of mode; the tour takes 0.1 s for each point whatever the time between | None of these |
| `LogOutput.writeGPX`: the mode is empty, waypoints come after the track, which GPX 1.1 doesn't allow | Filled in; in order |
| `LogOutput.writeRinex`: satellites counted that aren't written; BeiDou and QZSS without their header line | Counted as written; with it |
| `MatLab.cs`: a mode is 0 as it is text; dates from March of the year before a leap year to its February are a day off; arrays of a telemetry log are left out | Its number; right; columns of the matrix |
| `MavlinkLog.cs` CSV: numbers of an array end at the first 0 | All |
| `AnonymizeBinlogPlugin.cs`: leaves the place in origin parameters, in raw satellite ranges and in the stored mission (`@SYS/storage.bin`) | Moved, or left out of the new log |
| `Privacy.cs`: misses mission items, AHRS2, SIMSTATE and a base's corrections; moves an antenna's offset | Moved or left out; not touched |
| `MagCalib.cs`: the ellipsoid's error is worked out without offsets; newer logs' compasses, all in MAG, are taken for one | Fitted with them; one result for each |
| `LogAnalyzer`: newer logs fail checks by what they no longer have (MAG_ENABLE, THR_MID, IMU2, CURR, ThrOut of 0 to 1000), by NaN for "none" (CTUN.DSAlt) and by having no optical flow; only whole numbers in Python 2 | Takes both old and new logs |

## Not ported

| What | Why, and what there is |
|---|---|
| `-cs.txt`, all of CurrentState as JSON at each heartbeat (`MavlinkLog.cs`) | A dump of TP's own object, with names that only it has. The CSV has every message's fields |
| The DXF picture of compass points (`MagCalib.doDXF`) | A debugging file beside the log. The points' number and the error are answered |
| LogAnalyzer's XML output and Flow calibration PDF | TP reads the XML itself; the PDF was never shown. The values are in the report |
| The gyro drift check | Switched off in LogAnalyzer itself |
