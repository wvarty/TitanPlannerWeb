# Plugins

Rows P-PLG-01 to 03, P-FLY-08, P-HUD-12, P-UP-02. Read in Titan Planner: `Plugin/Plugin.cs`, `Plugin/PluginLoader.cs`, `Plugin/PluginUI.cs`, `MainV2.cs` (PluginThread), `Plugins/**`.

Ours: `packages/plugins`, `packages/ui/src/plugins`, `packages/core/src/host/plugins.ts`, `packages/services/src/plugins`. How it runs: `docs/adr/0013-plugins.md`. Guide: `docs/plugins.md`.

- **unit**: `packages/plugins/test/plugins.test.ts` (20)
- **e2e**: `apps/desktop/tests/plugins.spec.ts` (2), the built app with a made-up vehicle and fresh settings; `plugins-memory.spec.ts`, five minutes, run with `TGCS_LONG=1`; `plugins-tools.spec.ts` (2), Dowding and Make Terrain DAT
- **SITL**: `apps/desktop/tests/plugins.sitl.spec.ts`, the real app with a copter (sysid 1) and a plane (sysid 2) on two links. Mass > GUIDED from the FLY map menu asks first; the app's own tlogs show no SET_MODE, DO_SET_MODE, arm, takeoff or guided item from the app in the 15 s of running plugins and the open question before the press, and one to each vehicle after it; the answer `1/1: ACCEPTED 2/1: ACCEPTED`, and both vehicles are in Guided. Passed

**C# plugins do not run; each has to be rewritten.**

| What | TP source | Proof |
|---|---|---|
| Init, Loaded, Loop at its rate, Exit; Init false | Plugin.cs, MainV2.cs | unit |
| A fresh install runs what TP ships: the generator's panel and the Shortcuts. HUD Items, which TP has made its own, is in the HUD's menu itself (`fly-hud.md`). TP loads all in its plugins folder unless `DisabledPlugins` names them (PluginLoader.cs 112, 224), and no longer ships upstream's example plugins (`164bd9793`: MissionPlanner.csproj, Program.CleanupFiles), so the ports of those wait to be turned on in Plugins, as the one whose Init says false | PluginLoader.cs, MissionPlanner.csproj | unit "on a fresh install ..."; e2e |
| None sends anything without a press in it: a minute of a flying vehicle's state and messages leaves every bundled plugin silent | | unit |
| The state goes only to plugins that read `host.cs`, as TP's read it when they want it. Sent to every worker five times a second, it grew the window from 170 to 310 MB in 20 minutes | MainV2.cs | unit; e2e: five minutes with a flying made-up vehicle (`plugins-memory.spec.ts`). The window is not flat: MB each minute with every plugin 183, 367, 345, 355, 362, 387; with none 162, 340, 318, 318, 328, 350. After the second minute the plugins add about 10 MB of 42, so most of the growth is the window's own, not theirs. No 20-minute run since the change |
| An error in a plugin leaves the others running | PluginLoader.cs | unit |
| One that hangs is ended, the app goes on | none: TP's loop stops | unit, e2e |
| A command still waiting for its answer is not tried again once its plugin is off or ended. A parameter may be, for up to 3 seconds | none | unit: the signal |
| Manager: list, enable, disable, errors; `DisabledPlugins` | PluginUI.cs | e2e |
| Actions tab entry | Plugin.cs `AddAction` | e2e: pressed, answered by the made-up vehicle |
| FLY tab | example plugins | e2e |
| CONFIG page | `AddPluginViewPage` | e2e. A SETUP page: not proven |
| HUD drawing, EKF and VIBE slots | HUD.cs `OnCustomPaint`, `CustomEkfRenderer` | e2e: the drawn color is on the HUD; VIBE slot seen in a picture. EKF slot and pressing one: not proven |
| Map markers | `GMapOverlay` | e2e. Layers: not proven |
| Map and HUD menus | `FDMenuMap`, `FDMenuHud` | e2e: HUD; SITL: the map menu |
| Permissions | none in TP | unit, e2e; e2e: no network |
| State after the window is reloaded | | not proven |

## TP's plugins, one by one

| TP | Here | Proof |
|---|---|---|
| example-watchbutton, example2-menu, example14-mass, example15-leds, example20-multiplepositions | ported, off at first: TP no longer ships them | unit |
| generator, Shortcuts | ported, running | unit |
| example9-hudonoff | not a plugin any more: TP's own HUD Items now (`FlightData.cs` AddHudItemsMenu), and so the HUD's here (`fly/hud/items.ts`), with its setting `HudItems` and that setting's names | `packages/ui/test/hud-items.test.ts`; e2e plugins.spec "HUD Items hides a part of the HUD" |
| MissionPlanner.Stats | not ported. Its item in the map menu's Misc asks for a folder and does nothing with it, and its counters go to `stats.xml`, which nothing shows. Ours has no Stats in Misc | none |
| ExtGuided (External Guided, in Misc) | not ported | none |
| example5-latencytracker | ported, off at first: on the HUD, without the CSV file | unit: the calculation |
| example14-mass | ported | SITL: two vehicles, above |
| TerrainMakerPlugin | built in where TP puts it, the PLAN map menu: Map Tool > Make Terrain DAT. The marked area (Alt and drag) or, asked as TP, the screen's; spacing 5 to 100 m, 30 at first; one file per degree, `N47E008.DAT` and the like, in the data folder's `TerrainData`; heights from the app's elevation, a missing one 0 as TP; cancel deletes the unfinished file. `packages/core/src/mission/terrain-dat.ts`, `packages/services/src/terrain/dat.ts`, `packages/ui/src/plan/tools/terrain-dat.plan.tsx` | unit: the bytes equal those of TP's own `TerrainDataFile.cs` and `Location.cs`, compiled with .NET 8 (one cast added where .NET 8 finds `GetBytes(sbyte)` ambiguous; .NET Framework takes the `short` overload, so the latitude's sign byte is the trailer's first) and fed the same made-up heights (holes and half meters in them), for three degrees: S36E149 and S01W001 at 100 m, N47E008 at 50 m (1598, 1974 and 5208 blocks; SHA-256 in `core/test/mission/terrain-dat.test.ts`); the file written and a cancel (`services/test/terrain-dat.test.ts`); e2e: menu, questions, progress, cancel. A whole file from real SRTM heights: not checked against TP |
| Dowding | built in. TP's own build does not have the plugin; where it is installed its two items are in the FLY map menu, and here they are while Dowding is enabled: Dowding (its window, which Search and TOOLS open too) and Dowding Point At. Log in or token, Enable starts it when the app starts, contacts of the last 120 s and then the service's WebSocket, reconnecting after 60 s; blue dots within 100 km of the map's middle, heard in the last 120 s; a click follows one (TP's tooltip), another lets it go. An antenna tracker over serial, TCP or UDP is sent GLOBAL_POSITION_INT for the one followed, a vehicle every 2 s, or Point At; Set as home writes the tracker's item 0 on a press and shows its answer. Cursor on Target in as contacts. `packages/core/src/outputs/dowding.ts`, `packages/outputs/src/dowding.ts`, `packages/ui/src/fly/dowding` | unit (`outputs/test/dowding.test.ts`, 5): a local HTTP and WebSocket server as TP's `Plugins/Dowding/server/node.js`, no account: login, a wrong password, `/contact?thin=true&min_ts=`, the WebSocket's first message, ticks, reconnect, token only; a MAVLink tracker on TCP: nothing until a target, the position once per place, home only on a press; CoT split anywhere. e2e with the made-up link: window, wrong login, markers, tracking tooltip, Point At. Not tried: the real Dowding service, a real tracker |
| Shortcuts | ported, on as in TP: Alt+T takes off, Alt+0 puts the throttle to 1000, from one key press. RTL is Alt+R, because Alt+H shows the HUD's marks here | unit |
| FaceMap | PLAN, Survey | see `grid.md` |
| InitialParamsCalculator | SETUP, Initial Tune Params | see `setup-mandatory.md` |
| example6-mapicondesc | map settings | see `fly-map.md` |
| example8-modechange, example21-persistentsimple | mode menu and pinned modes | see `fly-actions.md` |
| example12-forwarding | MAVLink mirror | see `tools.md` |
| AnonymizeBinlog, OpenDroneID2 | not plugins here: `core/src/logs/anonymize.ts` and the Remote ID window, other parts of the app | not checked here against TP's plugins |
| example2.cs to example8.cs | empty files in TP | |

## Not ported

- **Dowding's ONVIF camera** (`ExtLibs/Onvif`): SOAP PTZ control of a camera as a tracker. Nothing else in the app speaks ONVIF; the MAVLink tracker and Cursor on Target are ported.
- **Dowding's password** is not kept, where TP keeps it encrypted: the app has no store for secrets yet. Verify keeps the token the service gives, which Start and the start at launch use.
- **Dowding: a vehicle as the target** is picked in the window's Follow list, where TP takes a click on its map marker: a click there chooses the vehicle in this app.
- **example4-herelink, example13-herelink2**: need the video part.
- **example7-canrtcm, example10-canlogfile, example23-switch, example19-multiforward**: need CAN, files or sockets, which a plugin here does not have.
- **example18-externalapi**: a DTLS server. **example11-trace**: .NET's profiler.
- **example3-fencedist, example16-donate, example17-menuremove, example22-fontsize, example22-payloadconfig, example.cs**: samples that change TP's own forms, or do nothing as shipped.

## Bugs in TP fixed here

| TP | Here |
|---|---|
| MainV2.cs 2975 to 3015: all plugins share one loop thread, so one that hangs stops them all | each has its own thread and is ended when it hangs |
| Plugins/example2-menu.cs 79: deletes a command of the plan after adding its own | nothing is taken away |
| Plugins/example14-mass.cs 59 to 119: what fails is swallowed, and nothing is asked | asks once, and shows each vehicle's answer |
| Plugins/example14-mass.cs 132: Fly To divides degrees by 1e7, so every vehicle is sent to 0, 0 | flies to the place pressed |
| Plugins/example15-leds.cs 55 to 92: always sent to vehicle 1/1 | the selected vehicle |
| Plugins/Shortcuts/Plugin.cs 58: "Stabalize" is not a mode, so Alt+S does nothing | Stabilize |
| Plugins/generator.cs: "not known" is shown as 65535 and the like | shown as not known |
| Enabling or disabling needs a restart | at once |
| Plugins/Dowding/DowdingUI.cs 296: `relative_alt` is the altitude in mm less the tracker's in m | both in mm |
| ExtLibs/WebAPIs/Dowding/Dowding.cs 76, 88: contacts kept by serial, ticks by id, so a drone with a serial is shown twice | both by serial, or id where there is none |
| Dowding.cs 146, 159: the first message is hooked up after the socket has opened, so the service is not told what to send until a reconnect | sent when it opens |
| DowdingUI.cs 494: with neither the start nor the end of a message in a read, the whole 4 KB buffer is added, old bytes included; 431: the CoT serial port is taken from the tracker's list; 462: an accepted CoT client hands the next to the tracker's | the bytes read; its own port; its own |

