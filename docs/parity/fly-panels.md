# FLY panels: Dashboard, Messages, Status

TP paths are in the Titan Planner source; "Where" is under `packages/ui/src/fly/`. Tests are in `packages/ui/test/`: `D` is `dashboard.test.ts`, `M` is `messages.test.ts`, `S` is `status.test.ts`. "Browser" is a check done once by script in a headless Chromium with a made-up vehicle; it does not run in CI. "None" means that nothing here proves it.

## Dashboard (TP "Quick"): `ExtLibs/Controls/QuickView.cs`, `Controls/QuickViewOptions.cs`, `GCSViews/FlightData.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| Default layout, colors and formats of `Resources/DefaultQuickViewSettings.csv` | `dashboard/layout.ts` | D "starts as DefaultQuickViewSettings.csv has it" |
| Settings `dashboardRows`, `dashboardCols`, `dashboardItemN` and their 15 parts, read and written | `dashboard/layout.ts` | D "reads what TP writes", "writes what TP reads". The examples were made from the source; none came from a running TP |
| Numbers in .NET formats, custom and standard | `dashboard/format.ts` | D "number formats, as .NET writes them"; the expected texts are from the .NET documentation, not from a run of .NET |
| TimeSpan formats, entered as `m:ss` and kept as `m\:ss` | `dashboard/format.ts` | D "times"; Browser |
| Scale and offset | `dashboard/TileView.tsx` | Browser |
| Color code by the highest threshold reached | levelOf | D "takes the color of the highest threshold reached" |
| Gauge of 270°, blinks at 2 Hz outside its range | `dashboard/Gauge.tsx`, gaugeOf | D "fills the arc ..."; Browser |
| Dimmed without data, but not while a log plays | `dashboard/index.tsx` | Browser |
| Drag onto another item swaps the two | swap, `dashboard/TileView.tsx` | D "moves"; Browser |
| Menu: Set View Count, Pop Out, Move Left/Right/Up/Down, Reset, Reset All; also with Shift+F10 | `dashboard/index.tsx` | Browser, but none for Pop Out |
| Edit dialog: values by category, search, label, color, format, precision, scale, offset, gauge, color code | `dashboard/EditItem.tsx` | Browser |
| `lockQuickView` of the display configuration | `dashboard/index.tsx` | Browser (double-click only) |
| Coloring by the Warning Manager (`MainV2.cs`) | | Not ported: waits for P-FLY-20 |
| New: a unit for one item | `dashboard/units.ts` | D "a tile's unit"; Browser |
| Trend: the last minute behind the number; on from the start for altitude, speeds and voltage (`Controls/Dashboard.cs`, TP `43e057b72`) | `dashboard/trend-line.ts`, `Trend.tsx` | D "a tile's trend"; looked at |
| RC RSSI yellow under 30 %, red under 15 % from the start (TP `43e057b72`) | `dashboard/layout.ts` | D "RC RSSI warns from the start" |
| New: size and width stay as the digits change | `dashboard/TileView.tsx` | Browser |

## Messages: `Controls/MessagesList.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| Follows new messages at the newest end; elsewhere the same messages stay in sight, also when the source is full at 1000 | keepPlace in `messages/list.ts` | M, TP's `MessagesListTests` by name; Browser |
| Clear Messages hides what is shown; the vehicle's own list stays, for the HUD reads it | afterClear | M, TP's `MessagesListTests`; Browser |
| Copy Message, Copy All Messages | `messages/index.tsx` | M for the text; none for the clipboard |
| Only the rows in sight are drawn | `messages/index.tsx` | Browser |

## Status: `Controls/StatusControl.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| Every field, in TP's order | `status/values.ts` | S "lists every field once ...", "has a text for every field ..." |
| Search in names | search | S "finds by name and by description"; Browser |
| Values as `ToString` writes them, in the chosen units | valueText | S "writes values as TP does ..." |

With all 511 fields changing at 5 Hz, the page took 33 to 51 ms of each second in three runs (development build of React, headless, on an Apple silicon Mac).

## Differences on purpose

- Messages: the newest is at the top, as in the mock. This TP version has it at the bottom.
- Status: the mock's columns, read across and scrolled down. TP fills them downward and scrolls sideways. The search also looks in descriptions. Places, dates and the sensors are written out; TP shows what their `ToString` gives.
- Dashboard: an item's own unit is a 16th part of its setting, which TP ignores and drops when it saves.
- Dashboard: a cell for which the CSV has no color is white. TP picks one at random.
- Dashboard: the default layout is not written to the settings until something is changed.
- Dashboard: "Show as Gauge" and "Show as Number" are in the menu, and the gauge has its minimum and maximum written at its ends.
- Dashboard: at most 20 rows and 20 columns. A panel narrower than 560 px shows fewer columns and keeps the saved layout.
- Dashboard: in the light theme, colors too pale to read are darkened on the screen, not in the settings.

## Bugs in TP fixed here

| TP | What happens there | Here |
|---|---|---|
| `GCSViews/FlightData.cs:1215`, `:6924` | Only 30 items are read and cleared, though all are saved: a larger grid loses the rest | All are read |
| `FlightData.cs:6606`, `:6702` | Set View Count empties every item until TP is started again, and a change before that saves the empty ones | Items stay at their row and column |
| `FlightData.cs:6701` | Set View Count accepts "2.5", on which `int.Parse` (`:6608`) throws | Whole numbers only |
| `FlightData.cs:1225`-`1235` | A damaged item throws and ends the loading | That item alone is passed over |
| `FlightData.cs:6944`, `:1262` | A label made from the field's name is saved as text, so it says "(m)" after the units have changed to feet | Such labels follow the units |
| `FlightData.cs:6943`, `:1258` | A custom field chosen by name is saved as `customfieldN`, a number that may be another field's next time | Saved by its name, where the name is known |
| `FlightData.cs:6959` | A `\|` in a label moves every part after it | Written as `/` |
| `FlightData.cs:7105`-`7158` | Reset and Reset All leave color coding on, and Edit then brings the old color back | Both are reset |
| `FlightData.cs:8272`-`8285` | The popped-out copy has no color coding, and does not follow edits | It is the same panel on the same settings |
| `Controls/QuickViewOptions.cs:381` | Opening and closing the list of values resets label, scale and offset | Only another value does |
| `Controls/QuickViewOptions.cs:400` | The dialog applies its changes however it is closed | OK and Cancel |
| `Controls/QuickViewOptions.Designer.cs:310` | The tooltip says "180-degree gauge with needle"; it is an arc of 270° | The right text |
| `Controls/MessagesList.cs:206`, `:213`, `:321` | One row away from the newest still counts as following, so the list jumps back | Only the very end follows |
