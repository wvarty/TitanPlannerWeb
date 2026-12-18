# Writing and porting plugins

A Titan Planner plugin is a C# class. Here it is a JavaScript module. Press Ctrl+P (Cmd+P on a Mac), then Open Folder, and make a folder with two files:

`plugin.json`

```json
{ "name": "Orbit Helper", "version": "1.0", "author": "A. Pilot", "main": "index.js", "permissions": ["vehicle.send"] }
```

`index.js`

```js
export default {
  loaded(host) {
    host.ui.addAction('Orbit Here', async () => {
      const answer = await host.mavlink.command(34, [50]) // MAV_CMD_DO_ORBIT
      host.ui.toast('Orbit', answer.text)
    })
  },
}
```

Press Refresh and tick it. The first time, the app shows what it may do and asks. Errors are behind the Errors button of its row.

`packages/plugins/src/api.ts` is the whole interface, with a comment on each part. The plugins in `packages/plugins/src/bundled` are examples.

## Permissions

| Name | Allows |
|---|---|
| `vehicle.read` | `mavlink.subscribe` |
| `vehicle.send` | `mavlink.send`, `command`, `setMode`, `arm`, `flyTo` |
| `params.write` | `params.set` |
| `plan` | `plan.items`, `plan.add` |

`host.cs`, the interface, the map and the HUD need none. `"settings": ["HudItems"]` in `plugin.json` gives a setting of the app under its own name. A plugin's own settings need no mention.

## From C#

| Titan Planner | Here |
|---|---|
| `Init()`, `Loaded()`, `Loop()`, `Exit()` | `init`, `loaded`, `loop`, `exit`. `false` from the first two still means "do not run" |
| `loopratehz` | `loopRateHz`, 100 at most |
| `Host.cs.alt` | `host.cs.alt`, in the chosen units. Undefined when it is not known |
| `Host.comPort.MAV`, `MainV2.Comports` | `host.vehicle`, `host.vehicles` |
| `SubscribeToPacketType(id, f)` | `host.mavlink.subscribe(['ATTITUDE'], f)` |
| `sendPacket(new mavlink_x_t {...})` | `host.mavlink.send('X', {...})` |
| `doCommand(...)` | `await host.mavlink.command(number, params)`, which gives the vehicle's answer |
| `setMode`, `doARM`, `setGuidedModeWP` | `host.mavlink.setMode`, `arm`, `flyTo` |
| `setParam`, `MAV.param[...]` | `host.params.set`, `host.params.get` |
| `Host.AddWPtoList`, `InsertWP` | `host.plan.add(items, at)` |
| `Host.config[...]` | `host.settings.get`, `set` |
| `AddAction` | `host.ui.addAction` |
| `FDMenuMap`, `FDMenuHud`, `FPMenuMap` | `host.ui.addMapMenu`, `addHudMenu`, `addPlanMenu`. The place pressed is the argument of `onSelect` |
| A `TabPage` in `tabControlactions` | `host.ui.addTab(id, title).set([...])` |
| `AddPluginViewPage` | `host.ui.addPage('setup' or 'config', id, title)` |
| `GMapOverlay` | `host.map.setLayer` (GeoJSON), `setMarkers` |
| `OnCustomPaint` | `host.hud.onPaint((ctx, width, height) => ...)` |
| `CustomEkfRenderer`, `CustomVibeRenderer` | `host.hud.setIcon` |
| `CustomMessageBox`, `InputBox` | `host.ui.message`, `confirm`, `prompt` |

## What a plugin cannot do

It has no windows of its own, no files, no network, no serial ports, and it cannot reach into the app's screens. One that needs these belongs in the app.
