# The HUD

Titan Planner's HUD as it is at `eb0ba7f0d`, both of its styles, in place of the HUD of the mocks (P-DEV-03, F-42). TP paths are in
the Titan Planner source; "Where" is under `packages/ui/src/`. Tests: `H` is `packages/ui/test/hud.test.ts`, `HD` is
`packages/ui/test/hud-data.test.ts`, `E` is `apps/desktop/tests/hud-states.spec.ts`, which makes a picture of each state in both
styles for a person to look at.

| In Titan Planner | Where | Proof |
|---|---|---|
| The Titan style, its default: `ExtLibs/Controls/HUD.Titan.cs`, `TitanHud/*` | `hud/titan/` | H "Titan" |
| The Legacy style: `ExtLibs/Controls/HUD.cs` | `hud/legacy/` | H "Legacy" |
| The grid on the ground: `TitanHud/HudPainter.cs` DrawGroundGrid | `hud/titan/` | H "the grid on the ground" |
| What a vehicle's state gives it: targets, batteries, GPS, EKF, vibration, link, messages, the person's own items | `hud/data.ts`, `fly/hud/data.ts` | HD |
| The right-click menu, in TP's order (`contextMenuStripHud`): HUD Style with Font Size for Titan, the items, the colors of the ground | `fly/hud/HudPane.tsx` | E; none for each entry |
| HUD Items over User Items (`FlightData.cs` HudItemSwitches, ShowHudItems, AddHudItemsMenu): what the HUD draws, each ticked while shown, kept as the names of what is hidden in `HudItems`. TP's names in the menu (Altitude, Vibration) and the setting's own (Alt, Vibe). GPS with Legacy, Snipes and Recon, and not with Titan, which has none. X-Track with all four. All but AOA with Recon, which doesn't draw it; WP Distance is its ETA and the mark of the place it flies to. TP's Battery 2 is not there: no HUD here draws a second battery | `fly/hud/items.ts` | `hud-items.test.ts`; e2e plugins.spec |
| **Ours, F-75: the Titan HUD's wind is off until it is ticked** (`HUD_TitanWind`). TP has it on until unticked, as the other styles here still do, by `HudItems` | `fly/hud/items.ts` | `hud-items.test.ts` "the Titan HUD's wind ..." |
| `HUD_Style`, `HUD_TitanTextSize` and the other settings under TP's keys | `fly/hud/HudPane.tsx` | H "starts as TP does ..." |
| The EKF, vibration and pre-arm marks open their windows | `hud/Hud.tsx` | `fly-screen.spec.ts` "the HUD: its three styles, the marks that open their windows ..." |

## Snipes, a third style (F-62)

Not in Titan Planner. By the maintainer: the HUD of the mocks, which was the only one here before TP's two, is kept as the style
**Snipes**, between Titan and Legacy in HUD Style. `HS` is `packages/ui/test/hud-snipes.test.ts`.

| What | Where | Proof |
|---|---|---|
| Its painter and geometry, as they were on `development` at `bc46b74` | `hud/snipes/` | HS (the geometry, tapes, ladder, texts and marks, with the tests it had); fly-screen.spec, looked at |
| HUD Style: Titan, Snipes, Legacy; `HUD_Style` is `Snipes` | `fly/hud/HudPane.tsx` | fly-screen.spec |
| A mark for each GPS, which says what the receiver has, beside the EKF's and the vibration's | `hud/Hud.tsx`, `shell/Gps.tsx` | HS; fly-screen.spec |
| Its own colors in every theme, white marks unless `hudcolor` says another. The ground is brown with Alt Ground Color, as TP's two, and green without; here it is on until it is turned off | `fly/hud/HudPane.tsx` | fly-screen.spec |
| 3D Ground Mesh (`HUD_GroundMesh`, on) in the menu while it is the style. Its cross-track error and turn rate marks are X-Track in HUD Items, on until unticked | `fly/hud/views.ts`, `items.ts` | fly-screen.spec; `hud-items.test.ts`; the mesh's switch not pressed |
| Its grid is there before home is set, from the nearest whole degrees; TP's two have none until then | `fly/hud/data.ts` `around` | HD |
| The lowest safe airspeed on its tape, and the climb in feet a minute with feet | `fly/hud/data.ts` | HD |
| Dim while nothing is connected; nothing of it flashes | `hud/Hud.tsx` | HS "nothing of it flashes"; the dimming looked at |

Titan Planner does not know `HUD_Style` `Snipes`. The two keep their settings apart, so it does not meet it.

## Recon, a fourth style

Not in Titan Planner. The HUD of the Recon theme, `spec/docs/12-recon-theme.md`, in HUD Style under every theme. `HR` is `packages/ui/test/hud-recon.test.ts`.

| What | Where | Proof |
|---|---|---|
| Its marks, where the drawing has them at 650 x 366; the horizon and the ladder as a camera sees them, and `project()` for a mark held in the scene | `hud/recon/` | HR; looked at beside `recon-hud.png` |
| The place it flies to, held in the picture with its name and distance: the waypoint in Auto, where Guided was sent, home on the way back. Until it is off the picture or 5 m away; not over the 3D map, which has its own | `fly/hud/destination.ts`, `hud/recon/index.ts` held | `hud-destination.test.ts`, HR, `themes.spec.ts` |
| The horizon and the ladder stay over video; only the fills go | `hud/recon/index.ts` | `video.spec.ts` "the picture is behind its marks, and its horizon and ladder stay" |
| The EKF's and the vibration's marks only once they are not fine; the GPS's, theirs and DISARMED open what the other styles' do | `hud/recon/index.ts` | HR for when they show; the zones looked at |
| The ground's grid as a camera sees it, up to the horizon, where it fades out | `hud/recon/geometry.ts` `groundLines` | HR "the grid on the ground" |
| 3D Ground Mesh and HUD Items in the menu, and no Alt Ground Color | `fly/hud/views.ts`, `items.ts` | HR; `hud-items.test.ts`; `themes.spec.ts` "Recon", "Recon’s HUD" |

## Bugs in TP fixed here

| TP | What happens there | Here |
|---|---|---|
| `HUD.cs`, Legacy with its pictures | Battery Cell Voltage in the menu does nothing: the line for it is left out | The cell's voltage is shown in place of the pack's (`hud/legacy/index.ts` batteries) |

## Kept as TP has it

- Legacy's "CPU > 90%" shows from 90 exactly, though it says more.

## Not proven

- The pictures of `E` have not been compared with TP's side by side for every state.
- Snipes over a video, in the HUD's own window and over the 3D map has not been looked at since it came back.
