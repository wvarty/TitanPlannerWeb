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
| `HUD_Style`, `HUD_TitanTextSize` and the other settings under TP's keys | `fly/hud/HudPane.tsx` | H "starts as TP does ..." |
| The EKF, vibration and pre-arm marks open their windows | `hud/Hud.tsx` | `fly-screen.spec.ts` "the HUD: its marks open their windows ..." |

## Bugs in TP fixed here

| TP | What happens there | Here |
|---|---|---|
| `HUD.cs`, Legacy with its pictures | Battery Cell Voltage in the menu does nothing: the line for it is left out | The cell's voltage is shown in place of the pack's (`hud/legacy/index.ts` batteries) |

## Kept as TP has it

- Legacy's "CPU > 90%" shows from 90 exactly, though it says more.

## Not proven

- The pictures of `E` have not been compared with TP's side by side for every state.
- `fly-screen.spec.ts`'s HUD test is from before this HUD, and fails until it is brought up to it.
