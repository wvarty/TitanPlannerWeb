# Catching up with Titan Planner: `8beccac` to `eb0ba7f0d`

This port was written from Titan Planner at `8beccac` (`ui-overhaul`, 2026-12-16). Titan Planner's `development` has had 89 commits
since, up to `eb0ba7f0d` (2026-12-23): 209 files. This is what they changed and what each needs here. The new reference is
`../TitanPlanner`, branch `development`, commit `eb0ba7f0d`.

To see what a line is about: `git -C ../TitanPlanner show <commit>`, and
`git -C ../TitanPlanner diff 8beccac eb0ba7f0d -- CHANGES.md` for its own list of features.

**State** is `todo`, `done` (with what proves it) or `n/a` (why it does not apply).

## Needs work here

| ID | Titan Planner | Commits | Here before | State |
|---|---|---|---|---|
| P-DEV-01 | **Dashboard**: tiles in even rows that fill the tab, a value in its unit, a bar, the last minute's trend, Caution and Warning levels, units of their own, editing with each change shown, `Dashboard_Tiles` as JSON with the old `dashboardItem` keys read | `c3e0377f6` `632f5d349` `0caba2b8e` | Quick tab's rows and columns with gauges | done: `docs/parity/fly-panels.md`, Dashboard |
| P-DEV-02 | **Multi Plot**: rows as even as they can be | `0caba2b8e` | as many columns as fit | todo |
| P-DEV-03 | **HUD Style**: Titan beside Legacy, with Font Size | `c69708a7e` and 9 later | the HUD of the mocks, with Titan's ground grid (F-32) | done, as TP's whole HUD (F-42): `packages/ui/test/hud.test.ts`, `hud-data.test.ts` |
| P-DEV-04 | **3D map**: POIs, rally points, fence exclusions as walls | `68c53725c` | none of the three | done: `docs/parity/map3d.md` P-3D-06 |
| P-DEV-05 | **3D map**: chase camera stays outside the model; turn arc for planes only, in meters; straight to the vehicle when shown again | `ee63cf918` `f7fd8e7c0` `abf7f850e` | to check | todo |
| P-DEV-06 | **2D map**: a rally point is a purple disc with a white R; fence corners are accent dots on PLAN and not drawn on FLY; the map turns with the no-fly zones shown | `68c53725c` `f747a7b18` `eb0ba7f0d` | to check | todo |
| P-DEV-07 | **2D Map Settings** have Altitude above sea level (kept, from home's height once there is a home) and Clear Track | `9c404c6b0` `a8df8146a` | both in the Actions tab, not kept | todo |
| P-DEV-08 | **FLY map menu**: Go here, Set altitude, Go to coords and the rest in sentence case; Misc at the bottom | `4c6395bb9` `7ec79b013` | Fly To Here, title case | done: `docs/parity/fly-map.md`, The right-click menu |
| P-DEV-09 | **SIMULATION**: a vehicle is picked, then Start and Stop; Logging, wind, swarm by count, spacing and links; the output in place of the map, a tab per vehicle; it stops once its links are closed | `a4612a77b` `dcb0247d4` `1adee3bad` | a tile starts at once; output folded | done: a tile is picked (`SITL_Vehicle`) and Start alone starts it, as a swarm where the Swarm card is on; Stop, or Stop Swarm, alone stops it (`ui/src/sitl/index.tsx`). `simulation.spec.ts` "one that will not start" passes; its swarm and `sitl-screen.sitl.spec.ts` need simulators and were not run. Where it differs from TP: F-97 |
| P-DEV-10 | **Motor Setup**: Reverse by DShot (`SERVO_BLH_RVMASK`), the reboot it needs; the guide in a window of its own | `e1c7e1104` `a84a3891e` | neither | todo |
| P-DEV-11 | **Onboard OSD**: a screen's settings in a line, one list with a search and each item's place typed, resolution from the screen's setting, Write changes live | `65b1046aa` `c549916cb` `f6fedcb62` `b055d2f70` `81344d0c0` | tables, Small preview and Digital boxes | done: `docs/parity/config-pages.md`, Onboard OSD |
| P-DEV-12 | **Parameters**: bits show what they add, decimal options are listed and shown | `5c7999de2` | bit numbers; decimals to check | todo |
| P-DEV-13 | **VTOL Tuning**, for a plane that can hover only | `62cef19fb` `0871b2844` | QP Extended Tuning, for every plane | todo |
| P-DEV-14 | **SETUP and CONFIG** never open on a page that is hidden or can't be used; SETUP opens on Install Firmware while not connected | `5fd11276a` | to check | todo |
| P-DEV-15 | **Install Firmware**: Stable in place of Official | `5f65bf9c8` | Official | todo |
| P-DEV-16 | **PLAN**: Add Above and Add Below on a mission's row, halfway to the next point | `cd5ac7992` | Add Below at the map's middle | todo |
| P-DEV-17 | **Actions**: no Flight card; why a speed isn't taken, and a plane's limits; the vehicle's loiter radius, else 80 m; steps of 10 | `1898d1ea6` `a8df8146a` | Flight card; 100 m; steps of 1 | todo |
| P-DEV-18 | **PreFlight**: Clear Ticks; the default checklist's spelling | `cb180d211` | no Clear Ticks | todo |
| P-DEV-19 | **EKF Status**: the estimates as lights, the faults as a warning | `aa1e7eb30` | a table of Yes and No | todo |
| P-DEV-20 | **Graphs**: three decimals at most | `43ff103e2` | to check | todo |
| P-DEV-21 | **FLY**: the tabs under the HUD keep 15% of the height | `669a6705e` | a fixed least | todo |
| P-DEV-22 | **FLY tabs**: the strip's menu says that tabs drag between the sides | `1a5e90571` | Reset Tabs alone | todo |
| P-DEV-23 | **Window title** says "(dev build)" on a development build; here its number, `TitanGCS 0.5.0.123`, by the maintainer | `3d48d22b2` | to check | todo |
| P-DEV-24 | **Link Stats** five times a second | `6e993c569` | to check | done: `docs/parity/fly-actions.md`, Link Stats |
| P-DEV-25 | **Vehicles** in the order of their numbers | `3cbdd6c6d` | to check | todo |
| P-DEV-26 | **Reported errors**: no camera footprint or point under the mouse before `CAMERA_FOV_STATUS`; a click on the center lines turns the gimbal; a firmware version with a letter; Non-default with parameters without a default; a bad WebSocket address; a plugin's key handler that throws; one lost USB link closes that link alone | `9a8c52a63` `43e057b72` | to check | todo |

## Taken a side on

| What | Here |
|---|---|
| Titan Planner took out the **Swarm** tab and **Stacked Orbit** (`7ec79b013`), to come back as a plugin. | Both stay: they work here, and the first rule is no regressions. Nothing moves when Titan Planner's plugin comes. |
| **Titan** is Titan Planner's default HUD style. | Titan is the default here too, and the HUD is TP's (F-42). |
| The OSD page **writes changes live** by default. | The box is there and off by default, as its box for writing on leaving was (F-08): a write is a person's deliberate act. |
| **Usage statistics** grew (`b9479a565`). | Sent since 2026-12-26, with fewer things about a flight (D-09, `docs/adr/0019-statistics.md`). |

## Does not apply

| What | Why |
|---|---|
| Card layouts, page subtitles, button colors and icons of WinForms pages (`39cc7a30f` `f3565c697` `97549bf7d` `dfec13f1c` `293e31b00` `6ccae0f4c` `0dab132fc` `38b3f0cae` `458557be6` `e2e632b24` `0ee0f1638` `ccce748e1` `9b47cb489` `a84184dd6` `e28250bc2` `c74c9d99d` `f737bdb17` `f0a370144` `466145642` `90bfcea4a` `fbb7bc748` `4cb95358a` `dac5ce754` `03ef727e3` `19affa18b` `67a1e3a25`) | The look here is the mocks' |
| Autohide and the connection corner of the top bar (`92ec197d8` `e7b282fbe` `054db8608` `3db10e4e4`) | The top bar and the Connection panel here are the mocks' |
| A HUD paint skipped within 30 ms (`805e4813a`), a screen's button pressed again (`4d8e51918`), ticks of submenus (`5285a86ed`), autocomplete's colors (`4ccc07efb`), the options box left over the table (`5c7999de2`) | Faults of WinForms and GDI+ |
| The thumbnail DLL, Controlled Folder Access, `MessageBox` text, markers' GDI+ locks (`19266f6f0` `43e057b72` `9a8c52a63`) | The same; a message's text can be selected and copied here already |
| Release notes with upstream's commits (`8cf2ef1ac`), AGENTS and README (`b7d77c7ca` `2e746f223`) | This repository's own |
