# FLY panels: Dashboard, Messages, Status

TP paths are in the Titan Planner source; "Where" is under `packages/ui/src/fly/`. Tests are in `packages/ui/test/`: `D` is `dashboard.test.ts`, `M` is `messages.test.ts`, `S` is `status.test.ts`; `C` is `packages/core/test/dashboard/dashboard.test.ts`, which has every case of TP's `MissionPlannerTests/Utilities/DashboardTests.cs`; `E` is "the dashboard: ..." in `apps/desktop/tests/fly-screen.spec.ts`. "Browser" is a check done once by script in a headless Chromium with a made-up vehicle; it does not run in CI. "None" means that nothing here proves it.

## Dashboard: `Controls/Dashboard.cs`, `DashboardData.cs`, `DashboardTileWindow.cs`, `Utilities/DashboardTiles.cs`, `DashboardValues.cs`, `DashboardUnits.cs`

TP's dashboard as of `eb0ba7f0d` (P-DEV-01, F-40), in place of the Quick tab's rows and columns. Its tiles, values and units are in `packages/core/src/dashboard/`.

| In Titan Planner | Where | Proof |
|---|---|---|
| Tiles in rows that fill the tab, each as near twice as wide as high as their count allows, the last row's sharing its width (`MultiPlotGrid`) | `dashboard/arrange.ts`, core `plots/multi-plot.ts` | D "the tiles fill the room"; E |
| Label and number as large as the smallest tile has room for, alike in all; no label on a tile under 52 px; a number too long for its tile smaller, alone; the unit after it at 42 % | `arrange.ts` measure, fitNumber | D "the texts are alike in every tile"; looked at, wide and narrow |
| The 15 tiles it starts with, and their colors | core `tiles.ts` defaults | C; E |
| `Dashboard_Tiles` as TP writes it; an old `dashboardItemN` layout read once, one left as it started getting the new tiles | `tiles.ts` readTiles, writeTiles, fromOld | C "are read as TP writes them", "a dashboard left as it started gets the new ones", "a changed one is kept as it showed" |
| Values in groups with their units, decimals, and names for states | core `values.ts`, `units.ts` | C "values", "units" |
| Caution and Warning below or above a value: the ground toward the level's color, the triangle | `tiles.ts` levelOf, `look.ts`, `Tile.tsx` | C "levels are cautions and warnings"; D "past a level ..."; E |
| A bar, from zero where its ends are either side of it | `tiles.ts` barPart, `Tile.tsx` | C "a bar goes from its start to its end"; E |
| The last minute's trend behind the number | `trend-line.ts`, `Trend.tsx` | D "the trend"; looked at |
| A tile's color made to read on the card | `tiles.ts` readableOn, `look.ts` | C "a color is made to read"; D "its own color ..." |
| A warning of the Warning Manager is the tile's ground | `look.ts` | D "a warning of the Warning Manager ..."; `fly-extras.spec.ts` "the reading it is about is colored" |
| Dim without data | `Tile.tsx` | E |
| A tile dragged to another's place, those between moving up; Esc puts it back | `index.tsx`, `tiles.ts` moveTile | C "are added, removed and moved"; D "a tile that is dragged"; E, but none for Esc |
| Menu: Edit Tile..., Remove Tile, Add Tile..., Undock, Reset; locked, Undock alone | `index.tsx` | E; none for a locked one |
| Dashboard Tile: value, label, units, decimals, color, trend, bar and its range, alert and its levels; each change shows at once, and Cancel puts the tile back. The unit on a tile is a menu of the others, in every theme (F-40). A tile's color is the same in every theme; Reset takes the theme's colors for it | `EditTile.tsx`, `index.tsx` | C, E; `themes.spec.ts` |
| Add Tile: a list that is searched; the tile comes after the one pressed, in a color no tile has | `ValueList.tsx`, `tiles.ts` colorFor | C "one added takes a color"; E |
| `lockQuickView` of the display configuration | `index.tsx` | None |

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
- Dashboard: from the keyboard, Enter opens a tile's window, the menu key its menu, and Alt with an arrow moves it. TP has the mouse alone.
- Dashboard: the tab strip keeps More for the tabs that don't fit. TP wraps them into a second row.
- Dashboard: this planner's own older settings are read too: a tile's unit and trend (parts 16 and 17 of `dashboardItemN`).
- Dashboard: a tile's trend is drawn at half the strength its colors have, whatever the theme, so that the number over it reads (`dashboard.css`). By the maintainer.

## Bugs in TP fixed here

| TP | What happens there | Here |
|---|---|---|
| `Controls/MessagesList.cs:206`, `:213`, `:321` | One row away from the newest still counts as following, so the list jumps back | Only the very end follows |

## Bugs of ours fixed

| What happened | Now | Proof |
|---|---|---|
| Messages, on a screen scaled by a half (150%): scrolled down, each message that came moved the rest by a third of a pixel, a row in a hundred. A row is 27 px, 40.5 of the screen's dots, and the place was counted on from what the list said it had, which is in whole dots | The place the list was put at is kept, and counted on from (`messages/index.tsx`) | `fly-screen.spec.ts` "Messages: ...", which fails without it on such a screen |
