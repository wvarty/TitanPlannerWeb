# PreFlight, Live Data, Multi Plot, Gauges, Transponder, flight summary, Warning Manager

Rows P-FLY-12, P-FLY-15, P-FLY-16, P-FLY-17, P-FLY-19 and P-FLY-20.

TP source: `GCSViews/FlightData.cs` and its `Designer.cs`, `Controls/PreFlight/*`, `checklistDefault.xml`, `Controls/MAVLinkFieldGraph.cs`, `Controls/MultiPlot*.cs`, `Controls/DisplayThisForm.cs`, `Utilities/MultiPlotGraph.cs`, `Utilities/FlightTracking.cs`, `ExtLibs/Utilities/Warnings/*`, `Warnings/*`.

Tests named below: `warnings`, `checklist` and `multi-plot` are in `packages/core/test/{warnings,preflight,plots}`; `host` is `packages/core/test/host/fly-extras.test.ts`; `ui` is `packages/ui/test/fly-extras.test.ts`; `plots` is `packages/ui/test/plots.test.ts`; `e2e` is `apps/desktop/tests/fly-extras.spec.ts` (a made-up vehicle); `sitl` is `apps/desktop/test/fly-extras.sitl.test.ts` (ArduCopter).

## Behavior

| Behavior in TP | TP source | Test |
|---|---|---|
| **PreFlight**: the default list of 12 checks; reads and writes `checklist.xml` as TP has it, further conditions too | `CheckListControl.cs`, `checklistDefault.xml` | `checklist`: reads TP's default list, writes the same file, keeps a further condition |
| A check with a condition ticks itself by its reading in the units shown; one without is ticked by hand | `CheckListItem.cs`, `CheckListInput.cs` | `checklist`: is ticked by its reading, by hand is never...; `e2e`: PreFlight |
| `{trigger}`, `{value}`, `{name}` in its text; a parameter as `PARAM` with its name in braces | `CheckListItem.cs` | `checklist`: shows text and flags..., reads the parameter... |
| The editor: add, edit, delete, reorder, a further condition, two colors | `CheckListEditor.cs` | `e2e`: PreFlight (edit and delete); the rest not proven |
| Import and export of the file | TP's file in its data folder | not proven: the parsing and writing are, the file dialogs are not |
| **Live Data**: the values chosen, kept in `Tuning_Graph_Selected` with custom fields' names; roll, pitch, nav_roll, nav_pitch at first | `FlightData.cs` `AddLiveData` | `multi-plot`: keeps the values of Live Data as TP does; `e2e`: Live Data |
| At most 20 ("Max 20 at a time.") | `FlightData.cs` `chk_box_tunningCheckedChanged` | not proven |
| Choosing: every number under its group, with search and its value now | `DisplayThisForm.cs` | `e2e`: Live Data |
| Sampled 20 times a second, drawn 10 times; a gap where there is no reading; the scale held | `MAVLinkFieldGraph.cs` `SampleStatus` | `ui`: the recorder; `plots`; `inspector.test.ts`: SeriesAnalysisTests. The rates are not measured |
| Smooth, best fit, derivative, points (shared with the Inspector's graphs); low, high and mean | `MAVLinkFieldGraph.cs` | `inspector.test.ts`: graph, SeriesAnalysisTests; `e2e`: Live Data (best fit) |
| Save Data As CSV | `MAVLinkFieldGraph.cs` | not proven with several values |
| **Multi Plot**: the layout | `MultiPlotGraph.cs` | `multi-plot`: MultiPlotTests, all under their names |
| Its list kept in `MultiPlot_Graphs`, the derivative with each | `MultiPlotGraph.cs` | `multi-plot`: AStatusGraphIsRemembered and those after it |
| Add Data: Status values, then the fields heard; every word must match; Ctrl and Shift; Enter adds | `MultiPlotPicker.cs` | `ui`: Multi Plot; `e2e`: Multi Plot |
| Another system is named in the title; units; Remove, Remove All with a question | `MultiPlot.cs` | `ui`: says the system...; `e2e`: Multi Plot (Remove All) |
| **Gauges**: speed with ground speed, altitude in hundreds and thousands with the target, climb, heading with the bearing to fly | `FlightData.Designer.cs` | `ui`: Gauges; `e2e`: Gauges |
| `GspeedMAX` by double click ("Enter Max Speed") | `FlightData.cs` `Gspeed_DoubleClick` | `e2e`: Gauges |
| Two by two, four or three in a row by the pane's shape | `FlightData.cs` `tabPage1_Resize` | `ui`: is laid out as TP |
| **Transponder**: connect, its four texts, "Timeout..." | `FlightData.cs` `XPDRConnect_btn_Click` | `host`: asks for the status...; `e2e`: Transponder. The two timeouts are not proven |
| STBY, ON, ALT, IDENT, the modes, squawk, flight ID, all in one UAVIONIX_ADSB_OUT_CONTROL | `FlightData.cs`, `MAVLinkInterface.cs` `uAvionixADSBControl` | `host`: sends everything at once; `ui`: Transponder; `e2e`: Transponder |
| Octal steps of the squawk | `FlightData.cs` `Squawk_nud_ValueChanged` | `ui`: steps a code in octal |
| NIC, NACp, temperature, faults; the status is lost after 5 s | `FlightData.cs` `updateTransponder` | `host`: notices when it stops; `ui`: has text for every accuracy |
| **Flight summary**: after a flight of 60 s and 100 m that ended by disarming, once for a vehicle on two links, never in playback | `FlightTracking.cs` | `host`: flights; `sitl`: both tests; `e2e`: the summary comes after a flight |
| Its facts, in the units shown; "(Vehicle N)" with several | `FlightInfo.cs` `SummaryText` | `ui`: the flight summary; `core/test/state` FlightInfoTests |
| "Show me again" (`SHOWAGAIN_FlightSummary`) | `Common.MessageShowAgain` | `e2e`: the summary comes after a flight, until it is told not to |
| **Warnings**: every comparison and a second condition, in the units shown; reads and writes `warnings.xml` | `CustomWarning.cs`, `WarningEngine.cs` | `warnings` |
| Spoken by `speechenable`, shown on the HUD (`messageHigh`), again after their time | `WarningEngine.cs`, `MainV2.cs` `WarningEngine_WarningMessage` | `warnings`: says it, and again...; `host`: warnings. That sound comes out is not proven |
| Coloring of a dashboard reading, black or white on it | `FlightData.cs` | `host`: tells a color once...; `sitl`; `e2e`: with a warning |
| They run whatever screen is open | `WarningEngine.cs` `MainLoop` | `host`, `sitl`: they run in the link host |
| Warning Manager, opened from Tools | `WarningsManager.cs`, `temp.Layout.cs` | `e2e`: Warning Manager |

Added to what TP has: the flight summary shows where it flew, the time in each mode and the times of the alerts; "View Log" opens the Logs tab when the connection has a telemetry log. The transponder says when its status does not take what was sent.

## Not proven

- A real transponder, and a second autopilot that answers `SET_MESSAGE_INTERVAL` for its status: only a scripted vehicle.
- Windows and Linux: everything here was run on macOS only.
- The windows popped out into windows of their own.
- The mock's "Download Dataflash log" is not in the summary: there was no window to open for it when this was written.

## Bugs in TP fixed here

| TP | What it does | Ours |
|---|---|---|
| `WarningEngine.cs` 95 to 126 | One warning that throws stops all those after it | Each on its own |
| `CustomWarning.cs` 219 | A first condition that holds uses up the repeat time though the second does not | The time starts when all hold |
| `WarningEngine.cs` | Waits in a loop for speech to end | Does not wait; a warning does not speak over itself |
| `WarningEngine.cs` 121 | Several colorings of one reading clear each other, and one with a repeat time flickers | The last that holds colors it, for as long as it holds |
| `CustomWarning.cs` 9, `MainV2.cs` 1140, `WarningsManager.cs` 25 | Goes on watching the vehicle that was selected when it was set | Watches the selected one; another starts anew |
| `WarningEngine.cs` | Warns of the zeros there are with no vehicle | Nothing until one is heard |
| `CustomWarning.cs` 190 | Compares a float as a double, so "= 22.2" never holds | Compares as it is shown |
| `checklistDefault.xml` 6 | "Veryify GPS" | "Verify GPS" |
| `checklistDefault.xml` | "Check Altitude" says m when feet are shown | No fixed unit |
| `CheckListItem.cs` 176 | `PARAM` in a further condition throws | Takes the name from the check it belongs to |
| `CheckListControl.cs` | What was ticked by hand stays ticked for another vehicle | Kept for each vehicle |
| `FlightData.cs` 8333, 8354 | Sends to the transponder with every key | On Enter, or on leaving the field |
| `FlightData.cs` 8595, 8596 | NIC or NACp over 11 throws | "Reserved (N)" |
| `FlightData.cs` 8488 | Freezes the window for up to 3 s | Waits in the link host |
| `CurrentState.cs` 4390 | The bit that MAVLink calls ON_GROUND is kept as `xpdr_airborne_status`, so Status says "Airborne" on the ground. The tab has it right ("On Ground") | The tab says "On ground"; the Status name is not changed here |
| `FlightData.cs` `AddLiveData` | The lines go on from one vehicle to another | They start over |
