# PLAN screen

Ours: `packages/ui/src/plan/*` (without `survey`, `autoland` and `generators`), `packages/core/src/api/plan.ts`, `core/src/host/plan.ts`, `core/src/link/mission-{fast,ftp,legacy}.ts`, `services/src/geocode.ts`. The plan's logic itself is in [mission.md](mission.md).

Tests, by the short names below:

| Name | File | What runs |
|---|---|---|
| unit | `packages/ui/test/plan.test.ts` | the screen's logic |
| link | `packages/core/test/link/plan.test.ts` | the transfers against a scripted vehicle |
| sitl | `apps/desktop/test/plan.sitl.test.ts` | the transfers against ArduCopter and ArduPlane |
| e2e | `apps/desktop/tests/plan.spec.ts` | the app with a made-up vehicle, offline |
| e2e-sitl | `apps/desktop/tests/plan.sitl.spec.ts` | the app against ArduCopter and ArduPlane |

## Behavior

TP files are in `GCSViews/` unless they name a folder.

| Parity | Behavior | TP | Proof |
|---|---|---|---|
| P-PLAN-01 | Table: command, P1 to P4, place, Alt, Frame, Grad, Angle, Dist, AZ; headings are the current row's parameters; faded zeros; current row | `FlightPlanner.Table.cs` | unit "the table"; e2e 1 |
| P-PLAN-01 | Tick column, the heading's box ticks all | `FlightPlanner.Table.cs` | unit "puts the ticked rows"; the boxes by hand only: not proven |
| P-PLAN-01 | Up, down and delete on each row; a row is dragged by its number; its menu | `FlightPlanner.cs` Commands_CellContentClick | e2e 1 (up), 3 (dragging); the menu: not proven |
| P-PLAN-01 | Add Above and Add Below in a row's menu: halfway to the neighbor, or on from the last leg | `Utilities/NewWaypoint.cs` (TP `43e057b72`) | `packages/core/test/mission/new-waypoint.test.ts` (TP's tests); e2e 3 |
| P-PLAN-02 | Command list and labels for each vehicle, own commands from `PlannerExtraCommand`, UNKNOWN asks for the number | `mavcmd.xml`, `FlightPlanner.cs` readCMDXML | `packages/core/test/mission`; unit "own commands"; asking for the number: not proven |
| P-PLAN-03 | Read asks before it replaces, Write checks home, Alt Warn, Absolute and zero altitudes in TP's words | BUT_read_Click, BUT_write_Click, checkZeroAlts | unit "read and write"; e2e 6 |
| P-PLAN-03 | Standard, Fast, MAVFTP; items done of how many, method, link, time; the x or Escape cancels | `Controls/MissionTransferDialog.cs` | link; sitl; e2e 6 |
| P-PLAN-03 | After a mission: home is read, and the radii the vehicle has are set where they differ | saveWPs | unit "sets only the radii"; against ArduPilot: not proven |
| P-PLAN-04 | Loads `.waypoints .txt .plan .mission .kml .kmz .shp .fen .ral .poly`, by button or dropped on the map; append; a KML's marks become POIs; home from the file is offered | BUT_loadwpfile_Click, LoadKMLFile, LoadSHPFile | unit "files"; e2e 1, 4; `apps/desktop/test/files.test.ts` (a shape's sidecars) |
| P-PLAN-04 | Saves `.waypoints`, `.txt`, `.mission` | SaveFile_Click | e2e 1 (`.waypoints`); the rest by the core's tests |
| P-PLAN-05 | Mission, Fence and Rally each with undo and redo, kept as the screen is left | `FlightPlanner.Plans.cs` | e2e 1, 2, 3 |
| P-PLAN-06 | Home typed, from the vehicle, picked on the map, dragged; kept under TP's `TXT_home*`; the pointer's place, ground, distance and bearing from the last waypoint and home; GEO, UTM, MGRS, which the columns follow | `Controls/HomeEditor.cs`, `FlightPlanner.MapOverlay.cs` | unit "home as it is typed"; e2e 5 (typed) |
| P-PLAN-07 | Distance, time and how the mission ends | `FlightPlanner.MapOverlay.cs` | `packages/core/test/mission`; unit "writes a time"; e2e 1 |
| P-PLAN-08 | The menu: Delete, Insert, POI, Polygon, Map Tool, Modify Alt, Enter UTM Coord, Tracker Home, Set Home Here, Clear | contextMenuStrip1 | e2e 3, 5 (RTL, Modify Alt, Measure, Edit Style); the other items: not proven one by one |
| P-PLAN-08 | Click adds, + adds on a leg, Ctrl-click and a Ctrl-drag box pick waypoints, the group moves or goes as one step; a drag shows its distances; a click that closes a menu does only that | MainMap_MouseUp, MouseMove | e2e 1, 3 |
| P-PLAN-11 | Polygons drawn with length and area; ended on the first corner, by right or double click, Done or Escape; selected by the outline; corners, sides, offset, delete; `.poly` and shape files; from waypoints | `FlightPlanner.Polygons.cs`, `FlightPlanner.PolygonDrawing.cs`, `Controls/PolygonPanel.cs` | unit "drawing", "deleting on the map"; e2e 2, 5 |
| P-PLAN-12 | Inclusion, exclusion, circles, one around home, the return point; the hint for an empty fence; Clear keeps polygons made a fence here | `FlightPlanner.Polygons.cs` | unit "the fence"; e2e 2; sitl; e2e-sitl |
| P-PLAN-13 | Rally points | `FlightPlanner.cs` | e2e 2; sitl; e2e-sitl |
| P-PLAN-12, 13 | A vehicle from before the fence and rally lists gets them by its old messages, with the same buttons | `FlightPlanner.cs` GeoFence*, saveRallyPoints | link only: no such vehicle was tried |
| P-PLAN-14 | Terrain profile: ground, peak, clearance, below terrain in red, rally points, the vehicle's ceiling, floor and circle, what is outside; zoom by box and wheel, pan, undo zoom, height; linked both ways with the map's pointer | `Controls/TerrainProfile/` | `packages/core/test/mission`; unit "keeps a stretch"; e2e 5 (box zoom, fold); looked at with the made-up quad, without terrain; with terrain: not proven |
| P-PLAN-14 | The profile's head: each of its texts at its own width, what warns before what tells, and the row cut with a fade where the window is too narrow for all of it. Squeezed, they were written over one another | `plan/TerrainProfile.tsx`, `plan/plan.css` `.reads`; measured in the app, wide and narrow |
| P-PLAN-15 | Relative, Absolute, Terrain; Verify Height; Verify WP Height for ticked rows; Alt Warn | but_verifyheight_Click, TryVerifyHeight | unit "puts the ticked rows"; e2e 6 (Alt Warn) |
| P-PLAN-18 | Find Location | but_Find_Click | `packages/services/test/geocode.test.ts`; the button online: not proven |
| P-PLAN-19 | Mission Style: rules, order, presets, files, Preview, asks before changes are dropped (P-FIX-33); the older overlay | `Controls/MissionStyleEditor.cs`, `ExtLibs/Maps/WPOverlay.cs` | unit "moves a style's rule", "the legacy overlay"; e2e 5 |
| P-PLAN-20 | Zoom to the mission, the vehicle, home, in the clear part of the map | `FlightPlanner.MapOverlay.cs` ZoomToFit | e2e 6 and its picture |
| P-PLAN-21 | Ctrl+O, S, Z, Y, Shift+Z, M, Shift+W, Shift+F, Shift+R, Delete, Escape | ProcessCmdKey | e2e 1, 3, 5 (Z, Delete, Escape); the others: not proven |
| P-PLAN-22 | Load waypoints on connect, without the screen changing | `MainV2.cs` doConnect | `ui/src/stores/after-connect.ts`, another part's; the plan takes what it reads: e2e 6 |
| P-CORE-11, P-FIX-23, 24, P-UP-11 | `_INT` messages, no acknowledgement of our own, reads at the same time | `MAVLinkInterface.cs` | link; sitl |
| P-FIX-22 | The fence and rally points are read in the background after a connect, for the maps of FLY and PLAN, with TP's warning of rally points further apart than `RALLY_LIMIT_KM` | `MainV2.cs` ReadRallyAndFence, WarnOfDistantRallyPoints | `after-connect.ts`: `after-connect.test.ts`. A bug of ours fixed: whether the vehicle has any was asked of this window's list of its parameters, which comes a moment after the connect, so neither was ever read and the maps had no fence and no rally points. It is asked of the link host now. Not seen with a vehicle since |
| P-FIX-30, 32 | The mission as ArduPilot flies it; ROIs aren't in the distances | WPOverlay2 | `packages/core/test/mission` |
| P-FIX-35 | Guided altitude | `FlightData.cs` | the FLY map's, see [fly-map.md](fly-map.md) |
| P-FIX-41 | Both maps stay where the other was left | `FlightPlanner.cs` | by `maplast_*`; not proven |
| P-UP-12 | Ctrl on the map in Fence and Rally does nothing | `FlightPlanner.cs` | e2e 2 |
| P-UP-13 | Fence and rally writes leave the radii alone | `FlightPlanner.cs` | `writePlan`; not proven |
| P-UP-16 | POIs | `Utilities/POI.cs` | `map/poi`, another part's |
| P-UP-17 | Home's altitude in display units | `FlightPlanner.cs` | unit "what was read, with its home" |
| P-UP-20 | Tick column, Verify WP Height, Fence Circle Around Home | `FlightPlanner.cs` | unit; the circle's menu item: not proven |

Map Tool also has Rotate Map, Prefetch (what is on the screen, or an area dragged over with Alt), Prefetch WP Path, KML Overlay (also on the FLY map where asked for) and Reverse WPs; the Map button has the UTM grid and Inject Custom Map; Offline Maps opens that window. Of these only the grid's lines have a test (unit "draws the UTM grid").

## On the map

Everything drawn on a map is in TP's colors (F-49). Where they are from, and where they are here (`packages/ui/src/`):

| What | TP | Here |
|---|---|---|
| The mission's lines and markers: yellow 3 px with an arrow, dashed for jumps and takeoff, red for unknown commands, orange from a bookmark, light sky blue for the return path, `#B4FF00` for the landing sequence; a marker's circle white at a quarter | `ExtLibs/Utilities/Mission/MissionStyle.cs` CreateDefault | core `mission/overlay.ts` DEFAULT_STYLE, `map/MissionLayer.tsx` |
| The older look (`UseWPOverlay2` off): yellow 4 px, the legs to and from home dashed 2 px; circles white, light blue for a loiter, green for a spline | `ExtLibs/Maps/WPOverlay.cs` | `overlay.ts` LEGACY_STYLE |
| A marker's fill | the pictures of `ExtLibs/GMap.NET.Drawing/Resources` (green `#00E13C`, red `#FC6355`, orange `#FF9900`, ...) | `overlay.ts` markerColor |
| The waypoint picked: red behind it | `GMapMarkerWP.cs` | `map/MapView.css` .wpm.picked |
| Fence: an inclusion pink, an exclusion red 2 px with a red fill (80 of 255), circles dashed, an inclusion's blue; the circle round home blue, the vehicle's own red | `WPOverlay.cs`, `FlightPlanner.cs` FenceCirclePen | `MissionLayer.tsx` FenceLayer, `plan/PlanLayers.tsx` |
| A fence's and a polygon's corners: a dot in the theme's accent with a white ring; a polygon in the accent, 2 px, 3 px selected; the one drawn filled at 50 of 255 | `Controls/GMapMarkerCorner.cs`, `FlightPlanner.Polygons.cs`, `FlightPlanner.PolygonDrawing.cs` | `plan/plan.css` .wpm.corner, `PlanLayers.tsx` |
| A rally point: a purple disc (`#9C27B0`) with a white R | `GMapMarkerRallyPt.cs` | `MapView.css` .wpm.rally |
| A POI: a disc in its color, the accent without one | `GMapMarkerPOI.cs` | `map/poi/PoiLayer.tsx` |
| The box that picks waypoints, and a marked area: blue 2 px, royal blue fill at 33 of 255 | GMap.NET `GMapControl.cs` SelectionPen | `plan.css` .plan-box, `PlanLayers.tsx`, `map/AreaSelect.tsx` |
| Measure Distance: green 5 px between red pins | `FlightPlanner.cs` ContextMeasure_Click | `plan/map-tools.tsx` |
| The UTM grid in the theme's background | `FlightPlanner.cs` MainMap_Paint | `PlanLayers.tsx` Grid |
| Autoland's box: green, amber when the approach is steep | `FlightPlanner.Autoland.cs` | `plan/autoland/AutolandLayer.tsx` |
| The survey: yellow 4 px lines, the area red 2 px with red pins, each photo's ground in a color of its own | `Grid/GridUI.cs` | `plan/survey/SurveyMap.tsx` |

Not TP's: its markers are pins that stand on their point; here they are discs on it, with the waypoint's number at every zoom. On the FLY map, in Auto, the waypoint being flown to is marked and a dashed magenta line goes to it from the vehicle itself, wherever the vehicle is; the mission's own lines stay as they are, and the legs before that waypoint's are gray. In any other mode nothing is drawn by the waypoint's number, which the vehicle still says. TP marks none of this (`map/MissionLayer.tsx` ActiveLine, `map/path.ts` goingTo; `packages/ui/test/map.test.ts`).

Proof: looked at (PLAN with a mission, a fence and a polygon; the FLY map). Tests have the styles' rules: `packages/core/test/mission/flight.test.ts`.

## Bugs in TP fixed here

| TP | What ours does |
|---|---|
| `FlightPlanner.cs` ~6770, Write Fast gives every item the altitude frame chosen now, whatever its row says | Each item keeps its own |
| `FlightPlanner.cs` saveWPsFast doesn't wait for the vehicle's acknowledgement | It is waited for, and a refusal is shown with its reason |
| A MAVFTP upload isn't checked | It is read back and compared |
| `MAVLinkInterface.cs` 6773, a rally point is compared in the wrong units after it is sent; 6680 and 6708 ask again with the fence's message | Compared in its own units, asked for with its own message |
| getRallyPoints leaves out the last point | All are read |
| A count the vehicle refuses is followed by the items all the same | It stops and says why |
| Enter UTM Coord takes every zone as a southern one | The letter counts: 50S, 11N |
| `FlightPlanner.cs` 7422, the planned home's altitude is in display units where the rest are meters | Meters |
| `FlightPlanner.cs` 1597, opening PLAN puts the vehicle's home over one that was placed there | A home that was placed, typed or loaded stays until the vehicle arms or another is chosen (`homeFollower`) |
| `FlightPlanner.cs` 7000, a takeoff altitude that isn't a whole number is "Bad Alt" | Any number |

## Not ported

| What | Why, and what there is |
|---|---|
| View KML (`http://127.0.0.1:56781/network.kml`) | The app's HTTP server doesn't have the address yet. The button is left out until it has |
| KML Overlay of `.dxf` and `.gpkg` | TP reads them with GDAL. KML and KMZ are read |
| GDAL Opacity | Goes with the imagery of Maps, not here |
| Ctrl+N, GDI+ on or off | Only for TP's own drawing |
| The Geo-Fence and Rally Points menus of old vehicles | Read and Write do it by themselves |
| Setting home from a file or the vehicle without a step to undo | `PlanEditor.setHome` always makes one: the first Ctrl+Z may take back a home the vehicle gave |
| Use Legacy Overlay on the FLY map | PLAN draws it (`map/legacy.ts`). `fly/map/MissionOnMap.tsx` doesn't read `UseWPOverlay2` yet |
