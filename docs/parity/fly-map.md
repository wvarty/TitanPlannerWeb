# FLY screen: layout, HUD pane and 2D map

Sources read: `GCSViews/FlightData.cs`, `Controls/{DataMapOverlay,Map2DSettingsDialog,Map2DSettings,MapZoom,PoiMenu,PoiDialog}.cs`, `ExtLibs/Maps/{GMapMarkerBase,GMapMarkerPlane,GMapMarkerQuad,GMapMarkerCustom,WPOverlay2}.cs`, `Utilities/{POI,TabArrangement,Mission/*}.cs`, `Common.cs`, `ExtLibs/Controls/HUD.cs`.

## Proof

| What | Test |
|---|---|
| Arm, Takeoff, Fly To Here at an altitude, RTL, land, disarm, all by the interface | `apps/desktop/tests/flight.sitl.spec.ts` (real app, ArduCopter SITL) |
| Two vehicles on two links: commands go to the chosen one, losing one leaves the other | `apps/desktop/tests/vehicles.sitl.spec.ts` |
| Tab strip order, hiding, adding | `packages/ui/test/tab-arrangement.test.ts` (TP's TabArrangementTests) |
| Coordinates, coordinate boxes, the gliding follow, on a turned map too | `packages/ui/test/fly-map.test.ts` |
| HUD values | `packages/ui/test/hud-data.test.ts` |
| POI file: names, colors, no duplicates | `packages/core/test/poi/poi.test.ts` |

## Differences from TP

- While the map follows the vehicle, the wheel and two fingers zoom about the middle, where the vehicle is; once it was dragged, or with Follow off, about the pointer as in TP (F-60). `fly-screen.spec.ts` "zooming keeps the vehicle in the middle while it is followed".
- Map settings apply as they are changed; TP applies them as the window closes.
- The legend's boxes turn off the line beside them (F-03). The distance-to-home balloon has its unit and waits for a home (F-04).
- The takeoff altitude is in meters, as in TP, and the box says so. Fly To Coords checks its coordinates. The EKF origin can be set over the sea (TP refuses where it has no ground height).
- Points of interest are kept in the setting `poi.txt`, in the format of TP's file. Import and Export use that format.
- A custom aircraft icon is kept in the settings, so it still shows when its file is gone.
- With several vehicles each has its number under it. TP writes it on copters only.

## The right-click menu (P-DEV-08, F-69)

As `GCSViews/FlightData.cs` ArrangeMapMenu leaves TP's at `b96e9ae08`, item for item and in its words (`fly/map/FlyMap.tsx` mapMenu):

| | TP | Ours |
|---|---|---|
| 1 | Go here, Set altitude, Go to coords | the same |
| 2 | POI: Add here (TP's Insert here), Import, Export, Clear all (`Controls/PoiMenu.cs`), the last two only with POIs; a POI's own menu: Go here, Edit, Delete | the same |
| 3 | Camera/gimbal: Point here, Point at coords, Trigger now, Show photo overlap, then Video full sized, Video mini, Video pop out | the same |
| 4 | Home: Set EKF origin here, Set home here | the same |
| 5 | Misc: Jump to tag, and the Stats and External Guided plugins' items (TP's own build has Stats) | Jump to tag. Neither plugin is ported, so there is no Stats: its item asks for a folder and does nothing with it (`docs/parity/plugins.md`). Two of ours, only where they are of use: Takeoff with a copter, and Stacked orbit here while several vehicles are connected |
| 6 | what plugins add, after it: none in TP's own build | none on a fresh install: Dowding's two while Dowding is enabled, and those of plugins that were turned on |

TP hides Flight planner and Takeoff; they are not in ours (this takes back F-02), but for Takeoff with a copter, in Misc. The
double-click hint beside the first item is gone, as TP has none. Proof: `apps/desktop/tests/safety.spec.ts` "on the map of FLY"
and "a copter has Takeoff in Misc", `plan-generators.spec.ts` and `safety.spec.ts` for Stacked orbit here, `fly-screen.spec.ts`
and `plan-menu.spec.ts` for the POIs, `video.spec.ts` for the video, `commands.sitl.spec.ts` for each command. The whole order
was read off the running app once and is not kept by a test.

## Bugs of ours fixed

- While the map was dragged the vehicle, and the traffic, could be a frame behind the ground. They were drawn in a frame loop of their own, whose turn comes before the map takes the drag. They are drawn again as the map is (`map/VehicleLayer.tsx`, `map/airspace/AdsbLayer.tsx`, on the map's `render`). Not proven by a test: a frame can't be told apart in the test window.
- Missions are drawn in the mock's white where TP's default rules say yellow. A style of the person's own (`missionstyle`) is used as it is. With thousands of waypoints those in view are marked, and not all of them when they would cover each other.
- The speed tape says GS when there is no airspeed. The vertical speed is in ft/min when altitudes are in feet. The flight mode is in the top bar, not on the HUD. New installs start at 16:9 (TP 4:3).
