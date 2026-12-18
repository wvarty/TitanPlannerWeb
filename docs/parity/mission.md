# Missions: the plan's model, files, drawing and generators

Logic only, in `packages/core/src/mission/`. Nothing here sends anything to a vehicle. Sources read: `GCSViews/FlightPlanner.cs` and its parts (`Polygons`, `PolygonDrawing`, `Autoland`), `Grid/**`, `ExtLibs/SimpleGrid`, `ExtLibs/MissionPlanner.Gridv2`, `ExtLibs/Utilities/{Grid,WaypointFile,MissionFile,PointLatLngAlt,utmpos,ImageProjection}.cs`, `ExtLibs/Maps/WPOverlay2.cs`, `Utilities/{PlanItems,MapPolygons,MissionAltitude,MissionGraph,MissionSegmentizer,MissionEstimate,StackedOrbit,AutolandPattern}.cs`, `Controls/TerrainProfile*.cs`, `mavcmd.xml`.

Tests are in `packages/core/test/mission/`. Those named after a TP test class are its tests.

| Behavior in TP | Source | Ours | Test |
|---|---|---|---|
| Commands and column titles for each vehicle, with units | `mavcmd.xml`, `FlightPlanner.cs` | `commands.ts`, `generated/mavcmd.ts` (from `tools/mavcmd`) | `editor.test.ts` |
| Table: add, insert, move, delete, edit cells, home row, undo, redo, altitude checks, Verify Height | `FlightPlanner.cs` | `editor.ts` (`PlanEditor`) | `editor.test.ts` |
| Altitude modes, plans compared | `MissionAltitude.cs`, `PlanItems.cs` | `items.ts` | `items.test.ts` (MissionAltitudeTests, PlanItemsTests) |
| Polygons: area, offset, fence, several in one file | `MapPolygons.cs`, `FlightPlanner.Polygons.cs` | `polygons.ts`, `offset.ts` | `map-polygons.test.ts` (MapPolygonsTests) |
| `.waypoints`, `.mission`, fence, `.ral`, `.poly` files | `WaypointFile.cs`, `MissionFile.cs`, `FlightPlanner.cs` | `files.ts`, `polygons.ts` | `files.test.ts`, both ways |
| KML, KMZ and SHP import | `FlightPlanner.cs` 5330, `ShapeFile` | `kml.ts`, `shp.ts` | `import.test.ts` |
| Distance, bearing, offset, UTM, MGRS | `PointLatLngAlt.cs`, `utmpos.cs`, GeoUtility | `geodesy.ts` | `geodesy.test.ts` (LocationProjectionTests) |
| Mission as flown: arcs, splines, jumps, return paths, landings | `MissionGraph.cs`, `MissionSegmentizer.cs`, `WPOverlay2.cs` | `flight.ts`, `segments.ts`, `overlay.ts` | `flight.test.ts` (MissionSegmentizerTests, WPOverlay2Tests) |
| Time and distance, progress, Grad %, Angle, Dist and AZ columns | `MissionEstimate.cs`, `FlightPlanner.cs` 6803 | `estimate.ts`, `overlay.ts` | `flight.test.ts` (MissionEstimateTests, MissionProgressTests) |
| Terrain profile, with the fence, curves and its axes | `Controls/TerrainProfile*.cs` | `profile.ts`, `fence-check.ts` | `profile.test.ts` (MissionProfileTests) |
| Stacked orbit | `StackedOrbit.cs` | `stacked-orbit.ts` | `stacked-orbit.test.ts` (StackedOrbitTests) |
| Autoland pattern: made, found again, dragged, converted | `AutolandPattern.cs`, `FlightPlanner.Autoland.cs` | `autoland.ts` | `autoland.test.ts` (AutolandPatternTests) |
| Survey lines: grid, cross grid, corridor, spiral | `ExtLibs/Utilities/Grid.cs` | `survey.ts` | `survey.test.ts`: two areas against the points of TP's own code, plus the cases below |
| Camera, overlap, footprints, the numbers under the map | `Grid/GridUI.cs`, `ImageProjection.cs` | `survey.ts`, `cameras.ts` | `survey.test.ts` |
| Survey as mission rows: triggers, split flights, speed, takeoff and landing; Simple Grid | `GridUI.cs` 1645, `SimpleGridUI.cs` 421 | `survey-mission.ts` | `survey.test.ts` |
| `.grid` and `cameras.xml` | `GridData.cs`, `GridUI.cs` 178, 481 | `survey-file.ts`, `cameras.ts` | `survey.test.ts`, both ways |

The survey grid was also run against `Grid.CreateGrid`, turned statement by statement into JavaScript, over 600 areas of 3 to 9 corners: 597 gave the same points to 1 cm. The other three have two lanes equally far away, where TP's rounding picks one. That comparison was made once and is not in the test suite.

## Bugs in TP fixed here

| TP | What goes wrong | Ours |
|---|---|---|
| `FlightPlanner.cs` 3718 | A UTM zone with N is read as south: `ToLower().Contains("N")` is never true | N is north |
| `FlightPlanner.cs` 4711 | `.ral` positions go through a float: up to a meter off | Read as doubles |
| `ExtLibs/Utilities/MissionFile.cs` 114, 203 | `.mission` files are written without an item type, so TP skips its own items when it reads them | `SimpleItem` is written; files without a type are read |
| `FlightPlanner.cs` 662, 1358 | Undo after a map click keeps a list without the selected row | Each step keeps the whole plan |
| `FlightPlanner.cs` 5347 | A placemark that names a Style, not a StyleMap, loses its color | Drawn in its style |
| `FlightPlanner.cs` 6803, `WPOverlay2.cs` 535 | With no home the first leg is measured from 0,0; unknown terrain counts as -999 m | Blank where it isn't known |
| `Grid.cs` 508 | A line through a corner can cross an odd number of times: it runs on far outside the area, or is lost | Each line crosses an even number of times |
| `Grid.cs` 613, 632, 679, 698 | With a lead in or overshoot below 0, photos are placed before SM and after ME, so the line doubles back | Photos only from SM to ME. A line too short for both isn't flown. |
| `Grid.cs` 198 | A spiral has no photos and no line ends: with "Only along the lines", the default, the camera never fires | One line with photos round its corners, a new one where the area comes apart |
| `Grid.cs` 109 | A corridor of two points gives nothing | One straight leg works |
| `Grid.cs` 806, 834 | A corridor corner that is straight on gives a waypoint at 0,0; a sharp one a spike of any length | Corners sharper than 120 degrees are cut off |
| `Grid.cs` 145, 168, 59 | Corridor photos are whole meters apart and never under 4 m | As far apart as set |
| `Grid.cs` 226, 565 | Home in the next UTM zone is compared with another zone's coordinates | Everything in the area's zone |
| `Grid.cs` CreateGrid, CreateRotary, CreateCorridor | No limit: 0.1 m over a large area hangs the window | Refused over 5000 lines or 50000 points, with `SurveyTooLargeError`, whose message is for the user |
| `GridUI.cs` 1659, 1668 | A split survey loses its last line when the count rounds down, and one more where a cut falls on a line's end. A split spiral starts over in each flight. | Each flight starts where the last one stopped |
| `GridUI.cs` 941, 945 | Waypoint altitudes are cut to whole units: 52.7 m is flown at 52 m, and some heights in feet (57, 58, 114) lose a whole foot | Kept as set |
| `GridUI.cs` 1682, 1879 | In Absolute, takeoff is to 30 m and landing at 0 m above the sea | Both count from home |
| `GridUI.cs` 747 | Footprints of a cross grid's second lines are turned by 90 degrees | Along the way flown |
| `GridUI.cs` 1114 | Overlap has a decimal that isn't used | Used |
| `GridUI.cs` 273 | `.grid` leaves out the corridor, its width and the "optimize" tick | Three more elements, only where set; TP passes over them |
| `ImageProjection.cs` 245 | A footprint under 10 m across, or over ground below the sea, shrinks to a point | Found from under the camera on |
| `SimpleGridUI.cs` 430 | The speed is cut to whole m/s | Kept as set |

## Differences from TP

- `.waypoints` is always in SI units, with the shortest number that reads back the same.
- `.mission` keeps each item's own altitude frame.
- Appending a file always leaves out its home.
- DO_JUMP targets can be renumbered as rows move. It is off by default, as TP never does it.
- Undo has one step for each operation, and a history of its own for mission, fence and rally.
- A SHP without altitudes leaves them undefined. One in a projection that isn't known is refused.
- A photo at the very place of a waypoint doesn't add a second waypoint.
- TP's numbers are kept where they disagree with each other: `newpos` uses an earth radius of 6378100 m, distances 6371000 m.

## Not ported

- `KmlFileTests`: they test TP's own KML library, which `fast-xml-parser` replaces.
- The half of `ArcLegsFollowTheMapsCurveAndTheirAngle` about `ProfileInput.Signature`, TP's cache key.
- `MapFitTests` (map zoom) and `MissionAnswersTests` (the link) belong to other parts.
- `ExtLibs/MissionPlanner.Gridv2`: its window isn't ported. Survey with the distance trigger and "Only along the lines" off makes the same kind of mission.
- WP circle, spline circle, circle survey, text to waypoints and Face Map are in `packages/core/src/grid`, with their own notes.

## Not proven

- No comparison with files written by a running TP: there is no .NET here. Formats are from TP's code and the sample files in its tree.
- No mission from here has been flown in SITL by these tests.
