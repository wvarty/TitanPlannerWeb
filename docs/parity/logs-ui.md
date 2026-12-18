# The log screens

Titan Planner (TP) files are under its root; ours under `packages/ui/src` unless said. Reading, graphs, conversions and analysis themselves are the engine's (`packages/core/src/logs`, `packages/services/src/logs`).

Tests: `apps/desktop/tests/logs.spec.ts` (logs.spec), `apps/desktop/tests/logs.sitl.spec.ts` (logs.sitl), `packages/ui/test/log-browse.test.ts` (browse.test), `packages/ui/test/log-tools.test.ts` (tools.test), `packages/services/test/ssh-logs.test.ts` (ssh.test). logs.spec and logs.sitl drive the built app.

## Log Browse (P-LOG-03), `Log/LogBrowse.cs`

| TP | Ours | Proof |
|---|---|---|
| Tree of messages, instances and fields; left press graphs on the left axis, right press on the right | `logs/LogTree.tsx`, `logs/LogBrowse.tsx` | logs.spec |
| What a message and a field are, from ArduPilot's descriptions | tips of the tree | not proven: tests have no internet |
| Scale and offset of a line, "/100 +50" | a double press in the tree, or the line's menu | browse.test; logs.spec |
| Expressions, `sqrt(MAG.MagX**2)` | the field on top; a bad one is said and not drawn | logs.spec |
| Preset graphs (`graphs/mavgraphs.xml`), only those the log has the data for | Preset graphs | logs.spec |
| Own graphs, saved with a name | More, Save this graph | logs.spec |
| Modes as bands; errors, events and messages as marks, each with its tick | same ticks; marks of the same thing within 2 s are one | browse.test; looked at |
| Wheel zoom, drag zoom, pan, Show all | `plots/TimePlot.tsx` | wheel: logs.spec; the rest: the plots' own tests |
| Map with the track; a press on either finds the other and the row of the table | `logs/LogMap.tsx` | logs.spec; browse.test |
| Table with a type filter; Ctrl+G to a line | `logs/LogTable.tsx`, for any number of rows | logs.spec |
| Show Params | Parameters, under the graph, of the log | logs.spec |
| The last graph is there for the next log | settings LB_Graph, LB_GraphTlog | logs.spec; browse.test |
| Export visible CSV | More, Export the graph | logs.spec |
| .bin, .log, .tlog, .ulg | one window for all | .bin, .tlog: logs.sitl; .log, .ulg: the engine's tests only |
| Several logs at once | each log in its own window; More, In a window of its own | logs.spec |
| Big logs | 110 MB with 5 million messages: drawn, zoomed and scrolled to its end; the longest frame while zooming was 10 ms, and its one spike is in the graph | logs.spec fails above 400 ms. Logs of several GB: not proven |

## Logs tab (P-LOG-01), `GCSViews/FlightData.cs`, `Log/LogDownloadMavLink.cs`, `Log/LogDownload.cs`

| TP | Ours | Proof |
|---|---|---|
| Dataflash Logs and Telemetry Logs pages, remembered | `fly/tlogs/index.tsx`, `logs/DataflashLogs.tsx` | logs.spec |
| List, download of those ticked, with progress and Cancel | `logs/vehicle-logs.ts` | logs.sitl |
| A download goes on where it was cut off | the row says "Started" | logs.sitl: cancelled, listed again, finished whole |
| Refused while armed | said, and nothing is sent | logs.sitl |
| Erase, with its question | Erase All Logs | logs.sitl |
| Download All; Download Dataflash log after a flight (`fly/summary`) | same | not proven |
| Altitude of the flight in the downloaded log | | logs.sitl: 20 m takeoff, CTUN.Alt up to 20 m |
| Remote DataFlash Log (`Log/` stream over MAVLink) | `logs/RemoteLog.tsx`: Start, Stop, size and what is missing | not proven in the app |
| Telemetry logs: graph | Graph Log | logs.sitl: the altitude of the same flight |
| The Tools menu | the same tools as the Logs group of the Tools window | tools.spec opens each |

## Log Index (P-LOG-02), `Log/LogIndex.cs`, `Utilities/TelemetryLogIndex.cs`

| TP | Ours | Proof |
|---|---|---|
| Vehicle, firmware, date, duration, distance, size, with the track's picture | `logs/LogIndex.tsx`, `logs/thumb.ts` | logs.spec; browse.test |
| Damaged logs flagged | "Can't be read", View Log is off | logs.spec |
| Search, sort, delete with its question, View Log | same | logs.spec |
| Default Folder, Choose Folder | same | logs.spec |

## Analysis (P-LOG-05, 06)

| TP | Ours | Proof |
|---|---|---|
| Auto Analysis | `logs/Analysis.tsx`, results as a table, and the text report to save | logs.spec; saving: not proven |
| FFT (`Controls/fftui.cs`): data, samples, from, magnitude, split axes, Open WAV | `logs/Fft.tsx` | logs.spec finds an 80 Hz tone; tools.test; WAV: the engine's tests only |
| Spectrogram (`Controls/SpectrogramUI.cs`), Ctrl+Shift+L | `logs/Spectrogram.tsx`; pointing at it says time, frequency and dB | logs.spec opens it with the keys, on raw data and on batches; looked at: 80 Hz is a level line, 100 to 300 Hz a rising one |
| Colors from and to | same, dark to light | tools.test |

## Conversions and tools (P-LOG-07 to 09)

`logs/Convert.tsx` makes all of them. TP's Split DataFlash Log, Anonymize Log, Extract RTCM and DashWare Export open it at theirs.

| TP | Ours | Proof |
|---|---|---|
| KML with first person, GPX, CSV, .bin to .log, MATLAB, parameters, anonymized copy, DashWare | same | logs.spec makes each from a flight. That the files are right is the engine's to prove |
| Waypoints, split, RINEX, RTCM, files in a log | same | not proven in the app |
| A log that can't be converted | is named with why; the others go on | logs.spec |
| Re-sort All Logs; Sort TLogs, of a picked folder | both ask first; `logs/run.ts`. A log changed in the last minute is left alone. Logs left in place are named with why, where TP says nothing | logs.spec |
| Mag Offsets from Log (`MagCalib.cs`) | `logs/MagOffsets.tsx`; writes nothing | logs.spec opens it on a flight; looked at: within 3 of the simulator's own |

## Download Logs over SSH (P-LOG-10), `Log/LogDownloadscp.cs`

| TP | Ours | Proof |
|---|---|---|
| user:password@host:/folder/ | fields for each; that line can be pasted in Host | tools.test; logs.spec |
| List, download ticked or all, named after the first GPS fix | `logs/SshLogs.tsx`, `packages/services/src/ssh-logs` | logs.spec and ssh.test, against an SSH server in the test. A real APSync computer: not proven |
| Makes a .log and a KML of each | Convert, once they are there | Convert is proven above |
| Clear logs | with its question, only those in the list | logs.spec; ssh.test |

## Bugs in TP fixed here

- `Log/LogBrowse.cs` 716 and 3820: opening a log, and Show Params, replaced the connected vehicle's parameter list with the log's. Ours is a table of the log's own.
- `Log/LogBrowse.cs` 543 to 671: notes on fields and instances were read from the connected vehicle. Ours come from the log.
- `Log/LogBrowse.cs` 200: Ctrl+G with something that isn't a number crashed. Ours says what it takes.
- `Log/LogBrowse.cs`, map press: the nearest point was found in raw degrees, wrong away from the equator. Ours scales longitude (browse.test).
- `Log/LogDownloadscp.cs` 87: a password with a colon was cut at its last one. Ours is whole (tools.test, ssh.test).
- `Log/LogDownloadscp.cs` 77: the password was written to the settings. Ours is kept while the window is open.
- `Log/LogDownloadscp.cs`: any computer was trusted with the password. Ours remembers the key, and asks when it is another one, before the password is sent (logs.spec, ssh.test).
- `ExtLibs/Utilities/Spectrogram.cs` 256: the weakest and the strongest have the same red. Ours goes from dark to light.
- Remote DataFlash Log said nothing of what came. Ours shows it.

## Not ported

- Line number as the X axis: ours has time of day or time since start. The table has the line numbers.
- TP's View Log opens the UAV Log Viewer website's page: ours opens Log Browse.
- Map Logs, a picture file of each log's track: the Log Index shows them.
- Review Log [Legacy]: Log Browse does it.
