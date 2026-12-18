# PLAN's generators, Autoland, Stacked Orbit and Geotag Photos

Rows P-PLAN-09, 10, 16, 17, 23, P-MAP-20, P-SWARM-02, P-FIX-09, P-FIX-42. The survey's lines, its mission and `.grid` file, the cameras, the autoland pattern and the stack's slots are in `packages/core/src/mission/`: see `mission.md`.

Tests: `grid` is `packages/core/test/grid/`, `geotag` is `packages/core/test/geotag/` and `packages/services/test/geotag/`, `sitl` is `apps/desktop/test/generators.sitl.test.ts` (ArduCopter and ArduPlane), `e2e` is `apps/desktop/tests/plan-generators.spec.ts` and `geotag.spec.ts`.

| Parity | Behavior in TP | Source | Ours | Proof |
|---|---|---|---|---|
| P-PLAN-09 | Survey (Grid) from a polygon or a file: cards beside the map, live lines, photos, footprints, numbers | `Grid/GridUI.cs` | `ui/plan/survey` | e2e "a survey is opened from a file"; by polygon looked at by hand |
| P-PLAN-09 | `.grid` files load and save; all settings remembered under TP's keys | `GridUI.cs`, `GridData.cs` | `core/grid/settings.ts`, `mission/survey-file.ts` | `settings.test.ts`, e2e (file and `grid_alt`) |
| P-PLAN-09 | The mission: takeoff, speed, camera trigger, flights, landing | `GridUI.cs` | `mission/survey-mission.ts` | sitl "a survey is written", "split into flights" |
| P-PLAN-09 | Footprints follow the altitude frame, over the terrain | `GridUI.cs` | `survey/compute.ts` | looked at without terrain; over real terrain not proven |
| P-PLAN-09 | Read a lens from a photo, Save Camera | `GridUI.cs` | `core/geotag/exif.ts`, `survey/cards.tsx` | `exif.test.ts`; the buttons not proven |
| P-PLAN-09 | SimpleGrid | `SimpleGridUI.cs` | Simple Grid tab | `settings.test.ts`; its screen not proven |
| P-PLAN-10 | Face Map: benches, passes, camera pitch, side view, flights, `.facemap` | `Plugins/FaceMap/` | `core/grid/face-map.ts` | `face-map.test.ts`, sitl, e2e |
| P-PLAN-16 | Wp circle, spline circle, circle survey, text | `FlightPlanner.cs`, `CircleSurveyMission.cs` | `core/grid/circles.ts`, `strokes.ts` | `circles.test.ts`; sitl (spline circle, circle survey); e2e (Wp circle, text) |
| P-PLAN-17 | Fixed Wing Autoland: insert, drag, turn, Advanced mode, obstacle, convert, remove, one undo step | `FlightPlanner.Autoland.cs` | `ui/plan/autoland` | `mission/autoland.test.ts`, e2e, sitl "comes back as one"; Advanced, turning and converting by hand |
| P-MAP-20 | Photos taken, their footprints and overlap on FLY's map | `GMapMarkerPhoto.cs`, `GMapMarkerOverlapCount.cs` | `core/grid/photos.ts`, `ui/fly/photos` | `photos.test.ts` (core, ui); the layer on the map not proven |
| P-SWARM-02 | Stacked Orbit: slots, checks, the question, one plane after the other, each answer shown | `Utilities/StackedOrbit.cs` | `ui/fly/stacked-orbit` | `stacked-orbit.test.ts` (ui, core), e2e with 2 demo planes, sitl: one plane went to its slot and circled; several real ones not proven |
| P-PLAN-23 | Geotag: .bin, .log and .tlog; by CAM, TRIG or time; second GPS; altitude choices; Estimate | `GeoRefImageBase.cs` | `core/geotag/match.ts`, `services/geotag/log.ts` | geotag (made-up .log and .tlog); a real flight's log and photos not proven |
| P-PLAN-23 | location.csv, .txt, .tel, .kml, .gpx, .jxl, loglocation.csv | `GeoRefImageBase.cs` | `core/geotag/reports.ts` | all written, first row of location.csv checked; the others' contents against TP not proven |
| P-PLAN-23 | Copies with GPS tags in `geotagged` | `GeoRefImageBase.cs` WriteCoordinatesToImage | `core/geotag/exif.ts` | `exif.test.ts`, geotag, e2e; against TP's own output not proven |
| P-PLAN-23 | Open KML | `georefimage.cs` | `geotag.openKml` | the path given; starting the program not proven, on Windows neither |

Where we add to TP: `location.geo` (OpenDroneMap), and the survey's corridor, its width and optimizing are remembered.

## Bugs in TP fixed here

- `GridUI.cs` (P-FIX-09): a held heading follows the lines, and servo triggers are remembered. Simple Grid loads its settings.
- `SimpleGridUI.cs` 430: the speed was cut to whole numbers, and the distance had the area's closing side in it.
- `Plugins/FaceMap/FaceMap.cs`: extra toe passes were counted once for all benches, and put the later benches' lanes under their own toe. Each bench now has its own. A toe line of two corners gave nothing. 101: without a camera the passes were 0.1 m apart; the lens' numbers are always used.
- `Plugins/FaceMap/FaceMapUI.cs` 1319-1324: the takeoff altitude grew with each flight of a split one. 1344: each flight started at the first flight's start. 1286-1413: toe pitches started again in split flights. 1349: speeds cut to whole numbers. The distance from the face was taken as meters in feet; Absolute ignored home's altitude; the first pass had no heading; photos at each point were never taken unless "only along the lines" was on; "wait for each" was always 3 s; the side view's slope mixed degrees and radians; distance and the path home were not in the file. DO_MOUNT_CONTROL's mode was passed as the row's tag: it is now its seventh parameter.
- `FlightPlanner.cs` 3306-3410, spline circle: the start angle and units did nothing, and a step under 4 never ended. 3412-3498, WP circle: the radius was cut to whole meters, and 0 points never ended.
- `CircleSurveyMission.cs` 34: 360 / photos in whole numbers made 52 photos of 50, and never ended above 360. A separation of 0 never ended. Cancel was ignored. It is now one undo step.
- `FlightPlanner.cs` 7050-7102: text needed a font installed (1CamBam_Stick_3). We draw our own strokes.
- `AutolandPattern.cs` 522: an autoland read back from ArduPlane was no longer known as one, as the vehicle keeps three of its parameters in another way. Found in SITL.
- `GMapMarkerOverlapCount.cs`: went over the whole area for each photo. `ImageProjection.cs`: tilted photos by a small-angle rule; ours are exact.
- `georefimage.cs` 282: deleted the whole `geotagged` folder. Ours replaces only the copies of this folder's photos.
- `georefimage.cs` (P-FIX-42): the altitude of home is added to heights above home, in the reports too.
- `GeoRefImageBase.cs` 500: Estimate used the log read before, even after another was chosen, and failed under four photos. 141: positions of a .tlog from before there was a fix were kept. Heights above home were 0 in logs since ArduPilot 3.3; they come from POS.
- `Georefimage.Designer.cs` 235: the camera's default view across was 200 degrees, whose footprint is inside out. Ours starts from the last survey's camera, with its top ahead where TP has it turned by 90.

## Differences from TP

- The cameras added are kept as `cameras.xml`'s text in the setting `survey_cameras`.
- Open KML opens the folder's `location.kml`; TP opens a link to its own web server. `HttpServerGeoRefPathTests` is about that server's paths, so it is not ported here.
- Photos' footprints on FLY's map use `camera_fovh` and `camera_fovv`, written when a survey with a camera is accepted.

## Not ported

- A .tif photo is tagged but not shown in the window.
- Gridv2: see `mission.md`.
