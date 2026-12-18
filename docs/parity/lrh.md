# LRH Dashboard

Titan Planner (TP): `Controls/LRHDashboard.cs`, `Controls/PPS/*`, `Controls/TrendChart.cs`. Ours: `packages/core/src/lrh` and `packages/ui/src/lrh`. Tests: `packages/core/test/lrh/pps.test.ts` (pps.test: every test of TP's `MissionPlannerTests/Controls/PpsTests.cs` by its name, and more), `packages/ui/test/lrh.test.ts` (lrh.test), `apps/desktop/tests/tools.spec.ts` (tools.spec).

| TP | Ours | Proof |
|---|---|---|
| Ctrl+L; tabs Live, Bingo, PPS; Load PPS, Clear PPS | `Lrh.tsx`, `tools/open.ts` | tools.spec |
| P-LRH-01: eight charts of 60 s, four samples a second, their colors, least heights and axes | `Live.tsx`, `flight.ts` | lrh.test (window, axis, rates, reset); tools.spec; looked at |
| Range left from the last minute's mAh/km, distance to home, margin, time left | `core/lrh/range.ts` | pps.test |
| Banner: green, amber under 1.3 times the way home, red and flashing under 1 | `rangeVerdict`, `lrh.css` | pps.test; green looked at |
| The logo, orange and pulsing at a margin of 0 (MO MODE) | `Live.tsx`, `lrh.css` | white looked at; orange: not proven |
| P-LRH-02: battery, voltage, bingo and slack at each waypoint; point of no return; wind; climbs; loiters | `core/lrh/bingo.ts`, `aircraft.ts`, `Bingo.tsx` | pps.test; lrh.test (banner); tools.spec (the table) |
| Pack voltage by chemistry, cells, parallel, resistance; live resistance from steps of the throttle | `core/lrh/battery.ts`, `resistance.ts` | pps.test |
| The vehicle's mission while connected, else the PLAN screen's | `Bingo.tsx` | tools.spec (the vehicle's); the plan's: not proven |
| P-LRH-03: load an export, header, power against airspeed, comparison in 10 s of steady flight | `core/lrh/pps.ts`, `delta.ts`, `Compare.tsx` | pps.test; tools.spec (load, chart) |
| Settings lrh_bingo_margin, lrh_batt_* | same names | by the settings store |

On a flying plane: setup-pages.sitl.spec, the distance home and the banner with range enough, close and short.

## Bugs in TP fixed here

- `LRHDashboard.cs` UpdateBingo took home off the waypoint number for every autopilot; only ArduPilot counts home. `aircraft.ts`.

## Different

- TP reads the last export again from its path. A window of ours can't read a file nobody picked, so the text is kept in the settings (`lrh_pps_export`) beside the path.
