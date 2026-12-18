# 01. Architecture

## Processes

```
┌────────────────────────── Electron main process ──────────────────────────┐
│ windows, menus, dialogs, updater, custom protocols (tile cache, assets)   │
│ starts and supervises the processes below                                 │
└───────┬───────────────────┬───────────────────┬───────────────────────────┘
        │                   │                   │
┌───────▼────────┐  ┌───────▼────────┐  ┌───────▼─────────────────────────────┐
│ Link host      │  │ Services       │  │ Renderer (one per app; pop-out       │
│ utilityProcess │  │ utilityProcess │  │ windows are same-origin children)    │
│                │  │ (one or more)  │  │                                      │
│ transports     │  │ video pipelines│  │ React UI, maps, HUD, graphs          │
│ MAVLink codec  │  │ SITL           │  │ holds a read-only mirror of state    │
│ vehicle state  │  │ firmware flash │  │ sends typed commands                 │
│ params, mission│  │ log analysis   │  │                                      │
│ tlog writer    │  │ tile + SRTM    │  │                                      │
│ outputs        │  │ HTTP server    │  │                                      │
└────────────────┘  └────────────────┘  └──────────────────────────────────────┘
```

**Why a separate link host.** In TP the serial reader, the parser and the interface share one process, and a slow page can starve the link (`reference/TP_CHANGES.md`, "Reliability, Performance & Threading", lists the fork's work on this). Here the link host owns every socket and port, so reloading or blocking a window never drops telemetry, tlogs are always written, and every pop-out window sees the same state.

**Why pop-outs are children of one renderer.** Electron lets a window opened with `window.open` to a same-origin URL share its opener's renderer process, so the React app can render into it with a portal and share its stores. A popped-out HUD is the same component, not a second copy of the app. Handle them with `webContents.setWindowOpenHandler` in main.

## Packages

| Package | Runs in | Depends on | Contents |
|---|---|---|---|
| `packages/core` | anywhere (Node, browser, worker) | nothing platform-specific | MAVLink codec, `Transport` interface, link manager, vehicle registry, `VehicleState`, parameters, missions, fences, rally, MAVFTP, camera and gimbal protocols, log readers, unit conversion, geodesy |
| `packages/transports` | Node | `core`, serial and USB libraries | serial, TCP, UDP listen, UDP client, WebSocket, BLE, WinUSB, file replay, NTRIP client, injection |
| `packages/services` | Node | `core` | video, SITL, firmware and board detection, tile cache, elevation, ADS-B feed, HTTP server, outputs (NMEA, CoT, mirror), updater, speech |
| `packages/ui` | renderer | `core` types only | components, screens, tokens, stores |
| `packages/i18n` | build time and renderer | none | strings |
| `apps/desktop` | Electron main and preload | all | wiring, windows, packaging |

`core` must not import `node:*`, `electron` or DOM globals. Enforce with a lint rule. This is what makes a browser build (WebSerial, WebSocket links) or a tablet shell possible later without rewriting the vehicle logic.

## State

### In the link host (authoritative)

- `LinkManager`: the open links, their statistics, their outputs.
- `VehicleRegistry`: one `Vehicle` per (link, system ID, component ID). Ports TP's `MAVList` and `MAVState` (`ExtLibs/ArduPilot/Mavlink/MAVList.cs`, `MAVState.cs`).
- `VehicleState`: the telemetry snapshot. Ports TP's `CurrentState` (`ExtLibs/ArduPilot/CurrentState.cs`). **Keep TP's field names as the public keys.** Dashboard layouts, the Warning Manager, the Status tab, scripts and `Resources/DefaultQuickViewSettings.csv` all refer to fields by name.
- `ParamStore`, `MissionStore`, `FenceStore`, `RallyStore` per vehicle.
- The selected vehicle (the one commands go to). One selection for the whole app, as in TP's `MainV2.comPort.MAV`.

### In the renderer (a mirror)

- The link host publishes state over a `MessagePort`:
  - **Fast channel** for attitude, position, speeds: latest-value-wins, sent at display rate at most. The HUD and map read it from a mutable ref inside `requestAnimationFrame`; they do not re-render React per packet.
  - **Slow channel** for everything else: batched diffs, a few times a second.
  - **Events**: status text, command results, link up and down, parameter and mission progress.
- Renderer stores hold the mirror. Components subscribe to the fields they show. No component reads a socket.
- UI-only state (which tab is open, split positions, theme) lives in renderer stores and is saved to settings.

### Commands

Renderer to link host is typed request and response:

```ts
type Command =
  | { kind: 'arm'; force?: boolean }
  | { kind: 'setMode'; mode: string }
  | { kind: 'paramSet'; name: string; value: number }
  | { kind: 'missionWrite'; items: MissionItem[] }
  // ...

type CommandResult =
  | { ok: true; ack?: MavResult }
  | { ok: false; reason: 'refused' | 'timeout' | 'noLink' | 'cancelled'; ack?: MavResult; text?: string }
```

Every command resolves once, with the vehicle's answer or a timeout. The interface shows the result (TP: "a command the vehicle refuses says so"). Retries follow TP's logic in `MAVLinkInterface.cs` exactly and no further.

## IPC rules

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- The preload script exposes one typed object. No generic `invoke(channel, ...args)`.
- Validate every message crossing a process boundary with a schema.
- The renderer never gets file-system or network access of its own. File open and save go through main-process dialogs. Map tiles and video frames arrive over dedicated channels.
- Content Security Policy forbids remote scripts. The only remote content rendered is in the Web Tools pages (`ConfigWebTools`, `ConfigWebPage`), which load in an isolated `WebContentsView` with no preload.

## Storage

| Data | TP | Next |
|---|---|---|
| Settings | `config.xml` in the user data folder, named profiles as `config_<name>.xml` (`ExtLibs/Utilities/Settings.cs`) | One JSON file per profile, same keys as TP. Import TP's `config.xml` on first run (see `08`). |
| Tlogs, downloaded logs | `logs/` under the user data folder, by vehicle type | Same layout |
| Map tiles | GMap.NET cache; areas in `gmapcache\offlinemaps.json` | Disk cache laid out as `tiles/{provider}/{zoom}/{y}/{x}.jpg`, the layout `.mappack` already uses, so packs import by copying |
| Elevation | SRTM, DTED, GeoTiff caches | Same sources and file formats |
| Parameter metadata | Downloaded and cached XML/JSON (`ExtLibs/Utilities/ParameterMetaDataRepository*.cs`) | Same sources, cached, with a bundled snapshot for offline first run |
| Joystick settings, mission styles, POIs, warnings, checklists | Files in the user data folder | Same content; read TP's files on import |

Keep keys and file formats identical to TP unless there is a reason not to. Operators move between the two apps during the transition and their files must work in both.

## Rendering choices

| Surface | Approach | Why |
|---|---|---|
| HUD | Canvas 2D at device pixel ratio, redrawn each animation frame from the fast channel | Needs frame capture for recording and the built-in HTTP server's HUD image, video underlay, and plugin drawing. The mock's SVG defines the look. |
| 2D map | A WebGL raster map library with custom sources (recommend MapLibre GL JS; verify) fed by the main-process tile cache through a custom protocol | Every TP provider is a raster tile source; one cache serves 2D, 3D and offline packs |
| 3D map | WebGL2. Port TP's own engine (`Controls/Map3D/`) on three.js, or adopt CesiumJS. See `11`, D-06. | TP's 3D map has very specific behaviour |
| Graphs (live data, logs, tuning, LRH) | A canvas plotting library built for large series (recommend uPlot; verify) | Dataflash logs have millions of points |
| Tables (parameters, waypoints, logs, inspector) | Virtualised rows | Full Parameter List is over a thousand rows; the inspector updates constantly |
| 3D vehicle and calibration models | three.js loading TP's STL models | TP ships the models |

## Extension points

TP's plugin interface (`Plugin/Plugin.cs`: `Init`, `Loaded`, `SetupUI`, `Loop`, `Exit`, and hooks to add Actions, draw on the HUD and override HUD icon slots) and IronPython scripting (`Script.cs`, `Scripts/*.py`) cannot be loaded by a TypeScript app. The new plugin and scripting model is decision D-03 and D-04 in `11-decisions-needed.md`. The architecture reserves:

- a `PluginHost` in the link host with read access to state and gated access to commands,
- UI contribution points: Actions menu entries, HUD draw callbacks and icon slots, map layers, FLY tabs, Tools cards, Setup pages,
- the bundled TP plugins ported as first-party plugins on that host (see parity section P-PLG).

## Error handling and logging

- Every process logs to rotating files capped in size (TP caps its own logs at 100 MB of each kind).
- An error dialog has Copy, which puts the error and build version on the clipboard (TP has this).
- A crashed services process is restarted; a crashed link host is restarted and its links reopened, with a visible notice. The renderer survives both.
- Anonymous usage statistics go through one module with one off switch (TP uses PostHog with opt-out). Whether to keep them at all is decision D-09.
