# The 3D map

Sources read: `Controls/Map3D/**` (TP), the section "3D Map (Map3D)" of `spec/reference/TP_CHANGES.md`, the mock `Fly3D`.

Ours: `packages/core/src/map3d/` (what can be computed without a screen), `packages/core/src/host/map3d.ts` (which vehicles have a position, their model, the tailsitter's frame), `packages/ui/src/map3d/` (the picture, the settings, the window).

Tests: **U** `packages/core/test/map3d/{terrain,scene}.test.ts` (TP's Map3DTerrainTests, TailsitterFrameTests and VehiclePositionTests are among them) and `packages/core/test/host/map3d.test.ts`; **E** `apps/desktop/tests/map3d.spec.ts` (the real app with made-up vehicles, tiles and heights, offline); **S** `apps/desktop/tests/map3d.sitl.spec.ts` (ArduCopter in SITL); **L** looked at in the pictures those make.

| Row | What | TP | Proof |
|---|---|---|---|
| P-3D-01 | Quadtree, level of detail, order of loading, no holes or overlaps, skirts, coarse ground fading, antimeridian | `Terrain/` | U |
| P-3D-01 | Grid floor of 10, 100 and 1000 m where there is no ground | `Rendering/` | L (S) |
| P-3D-01 | Tiles are fetched, decoded and meshed in workers (up to 14) | `Terrain/` | E: frame rate below |
| P-3D-02 | The 2D map's tiles and cache; works offline | `Terrain/` | E. A `.mappack` fills the same cache; not tried in 3D |
| P-3D-03 | Heights from the elevation service; a tile waits with its parent's or its known heights and is meshed again | `Terrain/` | U; seen over the Alps while SRTM cells came |
| P-3D-04 | A model for each type; a quadplane by `Q_ENABLE` too | `Map3D.Vehicles.cs` | U; plane and copter L. Quadplane, helicopter, rover, boat and sub not looked at |
| P-3D-04 | Tailsitter attitude, through both transitions | `Scene/TailsitterModel.cs` | U. Not flown in SITL |
| P-3D-04 | Other vehicles, half transparent, with rings | `Map3D.Vehicles.cs` | U (rings); L, from afar only |
| P-3D-04 | Own STL file | `Rendering/STLModelLoader.cs` | U (reading). Choosing one in the dialog: not proven |
| P-3D-05 | Chase, FPV, Alt+F; drag, wheel | `Map3D.Input.cs` | U, E |
| P-3D-05 | The camera's place kept when the map closes | `Map3D.cs` | not proven |
| P-3D-06, P-FIX-10 | Trail, its length, its end at the vehicle | `Overlays/` | U, L |
| P-3D-06, P-FIX-41 | Heading, GPS heading and bearing lines, turn arc | `Overlays/` | U; lines L, arc not looked at |
| P-3D-06 | Waypoints at their frame's height, legs that follow the ground, fading, yellow dots | `Overlays/MissionOverlay.cs` | U, L |
| F-78 | Waypoints, home and where Guided goes as the 2D map's too, not TP's 3D pictures of them: the same shapes, colors by kind or the theme's, the states of the one flown to and of those done, and only in Auto | `map3d/engine.ts` #drawMission, `gl/atlas.ts`, a tint on each picture (`gl/shaders.ts`); `core/test/map3d/scene.test.ts` (each point's command); by eye beside the 2D map |
| P-3D-07 | ADS-B, hidden by terrain, facts under the mouse | `Overlays/AdsbOverlay.cs` | U; E with one made-up aircraft. One behind a hill: not looked at |
| P-3D-08 | Three cloud layers, haze, sky | `Rendering/` | U (clouds), L |
| | Not TP's: the ground's pictures in the theme's `map.imagery` tone, as the 2D maps' | | U `packages/ui/test/map.test.ts`; E "in the Recon theme" |
| P-3D-09, P-VID-26 | HUD Overlay, Alt+H | `Map3D.cs` | E, L |
| P-3D-09 | Settings under TP's keys, Reset, Camera Dist and Height off in FPV | `Map3DSettingsDialog.cs` | E |
| P-3D-09 | Smooth Movement | `Scene/` | U |
| P-3D-05 | The chase camera stays out of the model (TP `43e057b72`) | `Scene/ChaseClearance.cs` | U `overlays.test.ts` (TP's tests) |
| P-3D-06 | The fence's exclusions as red walls (TP `43e057b72`) | `Overlays/FenceOverlay.cs` | U `overlays.test.ts`; L |
| P-3D-06 | POIs and rally points in the 2D map's pictures (the disc in the POI's color, the purple disc with a white R: `GMapMarkerPOI.Draw`, `GMapMarkerRallyPt.Draw`), square to the camera, their names under the mouse (TP `68c53725c`, F-65) | `Overlays/PointsOverlay.cs` | E, L; `packages/core/test/poi/poi.test.ts` for the outline's color |
| P-3D-06 | The turn arc for planes only (TP `43e057b72`) | `Common.IsPlane` | U |
| P-3D-10 | A telemetry log shows in it | `Map3D.Vehicles.cs` | S, with a log of a vehicle on the ground. Speed, pause and rewind: not proven |
| P-3D-11 | Stats For Nerds | `Map3D.cs` | E |
| P-3D-12 | Hidden: nothing is drawn. No vehicle: one picture a second | `Map3D.cs` | E |
| P-3D-12 | Memory freed after a minute hidden | `Map3D.cs` | not proven in the app; U for the terrain's own |
| P-3D-12 | Goes back to the 2D map's place on disconnect | `Map3D.cs` | S |
| P-3D-12 | Comes back from a lost graphics context | none | E |
| P-3D-13 | Without a vehicle it follows the 2D map; a vehicle counts once it has a position | `Scene/VehiclePosition.cs` | U, E, S |

## The one map (F-80)

By the maintainer the 2D map and this one are one: `packages/ui/src/map`, MapLibre's, which every screen's map already was. There is one scene, always 3D, with the ground's heights and everything at its own; 2D is its camera straight above, all but without perspective. Nothing has a flat version but what is drawn on the ground. The 3D Map tab and its window are gone.

| What | Where | Proof |
|---|---|---|
| Terrain from the elevation service and a sky, from the start | `map/camera.ts` dress, `map/terrain.ts` (`dem://` tiles, Terrarium) | L in the app under test over made-up hills; real ground seen by the maintainer |
| 2D, 3D, Chase and FPV in FLY (Alt+F for FPV); 2D and 3D in PLAN. From above the camera's angle of view is 2°, MapLibre's own from a tilt of 25° on, so that what is high is over its place on the ground | `fly/map/FlyMap.tsx` ViewSwitch, `map/TiltButton.tsx`, `map/camera.ts` fit | L; the zoom is the same after every change of view (measured) |
| The middle button turns the map, with Shift it moves it, with Ctrl it zooms; two fingers on a trackpad turn it (Trackpad controls in Map Settings) | `map/camera.ts` blenderControls | L (middle button); the trackpad not tried |
| Every change of view is flown: the view goes over from the one into the other in a second, the size things are drawn at evenly, the turn the short way round; between 2D and 3D the map tilts | `map/views.ts` blend, `fly/map/Director.tsx`, `map/camera.ts` settle | U `packages/ui/test/fly-map.test.ts`; where each view comes to rest measured in the app under test, the same zoom after every change. How it looks on the way was not seen: the hidden window draws a frame or two a second |
| Follow holds the vehicle itself in the middle, at its height, in 2D and 3D; the map can be dragged away and comes back when let go; only the button ends it | `fly/map/Director.tsx` | L: 1 to 4 px from the middle; dragged 500 m away, back within 8 m six seconds on |
| Tiles: 64 asked for at a time (MapLibre's 16, and 8 while the map moves, which one that follows a vehicle always does), 700 kept, and the coarse ones of zoom 10 and less drawn under the map's own | `map/MapView.tsx` | not measured |
| Every vehicle a model at its height in every view, eased as TP's (VehicleTracker, Smooth Movement), never smaller than its 2D picture was; its lines, turn arc and avoidance rings at its height; the others by InactiveDisplayStyle | `map/ModelLayer.tsx`, `map/poses.ts` | L |
| A theme's arrow for the vehicles and the person's own picture of them stay pictures, at the vehicle's height; the numbers of several vehicles too | `map/VehicleLayer.tsx` | not looked at |
| Waypoints, rally points and Guided's target at their height, each on a line to the ground; the legs with their arrowheads, the line to the waypoint flown to and the trail at their heights | `map/MissionLayer.tsx` missionHeights, `map/scene3d.ts`, `map/layers.tsx` MapMarker `alt` | L |
| Fences as walls to FENCE_ALT_MAX over home (100 m without it) over their lines on the ground, inclusions too | `map/MissionLayer.tsx` FenceLayer | L |
| ADS-B aircraft at their height: TP's picture of each category as a low solid with the picture on it, so from above it is the 2D map's; in the views from the side a ball of light in TP's circle behind it, colored by how far it is from the vehicle (red to 5 km, yellow at 10, green from 20, gray on the ground), which grows in with the tilt; their facts under the mouse there | `map/ModelLayer.tsx`, `map/airspace/sprites.ts` spriteSolid, `core/map3d/traffic.ts` trafficColor, `map/airspace/AdsbLayer.tsx` | L with two made-up aircraft; the facts not tried |
| The clouds, TP's three layers, while the camera is under them, each coming in over the last 900 m before it; Cloud Density and Haze in Map Settings | `map/clouds.ts`, `map/camera.ts` sky, haze | L |
| The way the vehicle came (Flight Path in Map Settings): a curve through its fixes, eased, ending at the vehicle as it is drawn | `fly/map/FlyMap.tsx` Track, `map/track-math.ts` smoothTrack | U `packages/ui/test/map.test.ts`; not looked at in a loiter |
| Chase by two fingers and a pinch on a trackpad, and by the middle button; the camera goes round the vehicle at its distance | `fly/map/Director.tsx` | not tried on a trackpad |
| Chase and FPV draw from a few centimeters to 300 km, and the view from above from well before the ground: MapLibre's own start would cut off the model and the ground under it | `map/camera.ts` depthRange, fit (MapLibre's camera state, no public call) | L |
| One Map Settings window, the 3D map's under 3D; without Rotate the map, Show the distance to home, Camera Dist and Camera Height | `fly/map/MapSettings.tsx` | L |
| Chase starts 3.4 lengths of the model behind it and a third of one above, every time; the wheel goes a tenth nearer or further with each notch | `fly/map/Director.tsx` | not looked at since |
| A compass between Follow and the views: its needle points north, a press turns the map north up | `map/NorthButton.tsx` | L: turned 60°, back to 0 after a press |

Not as the 2D map had them: a leg's dashes (jumps and takeoff legs are solid), the casing under the legs, the part of the leg behind the vehicle in another color, ADS-B pictures as flat pictures (each is a solid now). Not on the one map yet: the HUD over the map, Stats For Nerds, legs that follow the ground for terrain altitudes, loiter circles at their height, what plugins, KML, photos and the gimbal draw (on the ground as before). The old engine's files in `packages/ui/src/map3d` (`Map3DView.tsx`, `engine.ts`, `gl/`, `NerdStats.tsx`, `SettingsDialog.tsx`) and the ADS-B pictures in `map/airspace/sprites` are no longer reached; `sources.ts`, `tile.worker.ts`, `settings.ts` and `vehicles.ts` are still used. `apps/desktop/tests/map3d.spec.ts` is of the old tab, and the app tests that count on the flat map's lines and settings names are stale.

## Speed

Apple M4, macOS, a hidden window of 1440 by 900, Google satellite over Zermatt, three vehicles, Stats For Nerds open: 144 frames a second on average (the screen's rate), 113 to 118 in the slowest, 0.5 to 1.0 ms of the interface's time for each, while 30 to 50 tiles a second loaded. Repeat it with

`TGCS_ONLINE=<folder> corepack pnpm --filter @tgcs/desktop test:e2e tests/map3d.spec.ts -g "60 frames"`

The folder keeps the tiles and heights. Not measured: Windows, Linux, weaker graphics, long flights.

## Differences from TP

- The cameras are Chase and FPV, as in Titan Planner. The orbiting one of the mock was taken out, by the maintainer: dragging goes round the vehicle in Chase.
- The picture is that of the map chosen for 2D. TP's is always Google's satellite.
- A log's or a vehicle's clock is not used: a position is as old as the moment it came.
- The mock's small 2D map in the corner is not made: FLY has the 2D map beside it.
- The registry entry that asks Windows for the faster graphics card is not made. The map asks the browser engine for it (`powerPreference`); whether Windows follows was not tried.

## The ground round the camera

TP `Terrain/TerrainQuadtree.cs`, `Map3D.cs` ViewRadius. `packages/ui/src/map/around.ts`, `terrain.ts`; F-102.

- Round the camera, in view or not, a tile is refined until one of its pixels takes no more than 5 of the screen's (TP's 1.25
  times its PrefetchFactor of 4), from tiles of zoom 9, out to TP's view radius: 30 to 150 km, by the camera's height. A camera
  60 m up keeps some 520 pictures and 115 tiles of heights, one 2.4 km up 340 and 245. `packages/ui/test/around.test.ts`.
- No ground is drawn at sea level while its heights are on their way. Measured in the app (hidden window, ground of 500 m,
  every 15 ms, 2026-12-26): before, some of the ground in view stood at sea level for 120 ms on tilting, 250 ms on tilting
  further, 1.4 s after a turn of 180 degrees and 100 ms after a jump; after, for none of them, and the ground 8, 20 and 30 km
  behind the camera had its heights before it was turned to.
- The service: a grid says it is on its way only where a height of its own is not known, and a cell that is not on disk is
  looked for once in two seconds, not at each of a tile's 16 384 points (0.6 s a tile before).

## Bugs in TP fixed here

- `Overlays/MissionOverlay.cs:404`: a marker's number was its place in the list, so every number after a command without a position was wrong. It is the item's number.
- `Overlays/MissionOverlay.cs:176, 373`: home's altitude was added to the guided target's whatever its frame. It is drawn at its frame's height.
- `Overlays/MissionOverlay.cs:373-382`: the guided target was drawn twice when the vehicle also reported it. Once.
- `Overlays/MissionOverlay.cs:396`: markers were sorted by distance from the vehicle, so near ones could be behind far ones. By distance from the eye.
- `Overlays/MissionOverlay.cs:131, 147`: only DO_SET_ROI was left out of the route. So are DO_SET_ROI_LOCATION and the older ROI.
- `Overlays/AdsbOverlay.cs:240`: Alt Delta compared the aircraft's height above the sea with the vehicle's above home. Both are above the sea.
- `Map3D.Input.cs:115, 145`: dragging and the wheel snapped the camera back to 5 m high and 10 m away, though the dialog takes 100. They go as far as the dialog.
- `Rendering/STLModelLoader.cs:304`: only text STL files could be read. Binary ones too.

## For others to use

`?home=lat,lng,alt` puts the made-up vehicles elsewhere, and `?traffic=1` adds an aircraft.
