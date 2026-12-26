# Services: map tiles, offline maps, elevation, SITL, log folders

TP paths are in the Titan Planner source; "Where" is under `packages/services/src/`. Tests are in `packages/services/test/`: `P` is `providers.test.ts`, `T` is `tiles.test.ts`, `O` is `offline.test.ts`, `E` is `elevation.test.ts`, `S` is `sitl.test.ts`, `SITL` is `sitl.sitl.test.ts` (ArduPilot 4.7.2 on macOS, the programs that come with the app), `L` is `logs.test.ts`. "None" means that nothing here proves it.

## Map tiles: `ExtLibs/GMap.NET.Core/GMap.NET.MapProviders/`, `ExtLibs/Maps/*.cs`, `Program.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| The providers of the map type list, in its order and by TP's names | `tiles/providers.ts` | P "has one entry for each provider ..." (the count; the names were compared with the source once, by script) |
| Addresses: server rotation, Google's and NearMap's extra words, quadkeys, inverted rows | `tiles/providers.ts`, `tiles/mercator.ts` | P "writes each service's address ..." for 9 of them; none for NearMap, Spain, Czech and the other dead or restricted ones |
| Google's and Bing's tile versions read from their pages, kept 8 hours | `tiles/tiles.ts` | T "takes Google's and Bing's ..." with made-up pages |
| Hybrids are drawn over their imagery | `layers` of `tiles.providers` | P "draws every hybrid ..." |
| WMS: address, capabilities and its error messages | `tiles/ogc.ts` | P "WMS and WMTS" |
| WMTS | `tiles/ogc.ts` | P "lists WMTS layers ..." |
| Mapbox satellite and the user's style | `tiles/tiles.ts` | T "uses the user's own servers and keys" |
| `MyImageCache`: `{provider}/{zoom}/{y}/{x}.jpg`, no expiry when read | `tiles/cache.ts` | T "keeps a tile as ..." |
| Access modes ServerAndCache, ServerOnly, CacheOnly | `services.configure` | T "reads only the cache ..." |
| Map cache window: sizes, "Remove 30+days", "Remove All" | `tiles/cache.ts` | T "lists providers, and clears ..." |
| `TilePrefetcher`: a zoom at a time, failures are passed over, cancel | `tiles/tiles.ts` prefetch | T "downloading an area" |
| Import map tiles into Custom | `tiles/tiles.ts` importFolder | T "imports a folder ..." |

## Offline areas: `Utilities/OfflineMapRegistry.cs`, `OfflineMapPack.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| `offlinemaps.json`, the same tiles only once | `tiles/offline.ts` | O "reads TP's offlinemaps.json ..."; T "fetches every layer ..." |
| Tiles on disk, size, expected tiles, which zoom to preview | stats, preview | O "reads TP's offlinemaps.json ..." |
| Rename, remove with or without tiles | rename, remove | O "renames and removes ..." |
| `.mappack` export: stored tiles, manifest last, `.tmp` until done | export, `zip.ts` | O "goes out and comes back", "leaves nothing behind ..." |
| Import: skip or overwrite, unsafe paths, packs without a manifest, providers it lacks | import | O ".mappack" |
| Reading a pack that TP itself wrote | | None: there was no such file to test with |

## Elevation: `ExtLibs/Utilities/srtm.cs`, `DTED.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| Cell names, 1201 and 3601 cells, interpolation | `elevation/srtm.ts` | E "SRTM" for 1201 cells |
| Five-degree `.asc` files | parseAsc, sampleAsc | E "reads a five-degree ..." |
| Download: SRTM1, then SRTM3's folders; lists kept 7 days; one at a time, a second apart | `SrtmDownloads` | E "looks in SRTM1 ..." |
| Sea, when complete lists don't have the cell | `SrtmDownloads` | E "takes a cell missing ..." |
| No downloads with CacheOnly | `elevation/elevation.ts` | E "downloads nothing ..." |
| DTED first, level 2 before 1 before 0, extra folders | `elevation/dted.ts` | E "DTED" with made-up files |
| Home altitude: 10 s, then 10 m | `index.ts` homeAltitude | None |

## SITL: `GCSViews/SITL.cs`, `Utilities/FileSetDownload.cs`

| In Titan Planner | Where | Proof |
|---|---|---|
| Windows builds and Cygwin libraries for Dev, Beta and Stable | `sitl/images.ts` | S "gets the Windows build ..." with a fake server; not run on Windows |
| Linux builds from the manifest | `sitl/images.ts` | S "finds the Linux build ..." with a fake server; not run on Linux |
| Keeps files that are current, and an old copy when the server is down | `http.ts` | S "FileSetDownloadTests" (TP's tests, by name), "downloads" |
| Default parameters by model from `vehicleinfo.py` | `sitl/vehicle-info.ts` | S "default parameters", "runs a copy ..."; SITL |
| Arguments, a folder for each model, HOME, wipe, extra arguments | `sitl/sitl.ts` | S "arguments", "running"; SITL "starts a copter ..." |
| Swarm on one link or a port each | startSwarm | S "chain a swarm ..."; SITL "puts a swarm ...", "gives each vehicle ...", "a swarm of planes / rovers / subs on one link" |
| Model list, default home | `sitl.options` | SITL "model ...": each of the 34 starts, and its heartbeat has the right vehicle type |
| (not in TP) A camera in each vehicle's nose, as an RTSP stream | `sitl/camera.ts`, `sitl/flightgear.ts` (where the vehicle is), `video/rtsp-server.ts`; drawn in `packages/ui/src/sitl/camera` | S `sitl-camera.test.ts`, `video/rtsp-server.test.ts`: from the simulator's packets to the app's own RTSP player. ffmpeg and VLC: not tried |
| (not in TP) macOS simulators that come with the app, nothing fetched | `sitl/images.ts`, `apps/desktop/resources/sitl/SOURCE.md` | S "runs what comes with the app ..."; SITL "the simulators that come with the app", with a network that fails |

## Logs: `ExtLibs/Utilities/LogSort.cs`, `Utilities/LogIndex`

| In Titan Planner | Where | Proof |
|---|---|---|
| Telemetry logs in every folder, newest first | `logs/logs.ts` listTlogs | L "lists telemetry logs ..." |
| `ParseSystemId` | parseSystemId | L "SignedParameterStorageIsInterpretedAsUnsigned" |
| Folders by type, system id and board serial number; SITL, SMALL, BAD; empty logs deleted | sortLogs | L "sorts by vehicle type ..." |
| A log goes with its other files, never over another | moveLog | L "sorts by ...", "leaves a log whose place is taken" |

## Differences from Titan Planner

Maps:

- The default is GoogleHybridMap, the maintainer's choice, where TP's is GoogleSatelliteMap (D-05). `terms` is this project's cautious reading: only OpenStreetMap, OpenSeaMap and the Japanese survey's maps are `open`. It is not legal advice.
- A hybrid is not put together here. `tile()` gives one provider's own layer and `layers` says what to draw, bottom first.
- The 26 providers on other grids are turned into Web Mercator tiles (`tiles/grids.ts`, `tiles/image.ts`); see `maps.md`.
- Two more are fetched for the simulated vehicles' cameras alone, and are on no list of maps: Esri's World Imagery (`restricted`, as Esri's others) and the Terrarium heights on AWS (open data).
- OpenStreetMap stops at zoom 19, where its servers do. Its areas download one tile at a time; others four at a time, TP one.
- ArcGIS is asked over https; TP's http addresses redirect there.
- Bing's embedded session key is not looked up, only the user-independent addresses are used.
- The client name is `TitanPlanner/0.1`. TP's also gives the OS version.
- WMTS: only 256-pixel Web Mercator layers are listed, and zooms are matched by scale. TP lists all of them and takes the zoom for the position in the list. The layer is kept by id, not by position.
- Custom can have a server address of its own as well as imported tiles.
- A download checks every layer of a hybrid. TP stops at the first that is cached, and so can miss the others.
- An area of which no tile arrived is not put on the list.
- Something that isn't a picture is not cached or imported.
- The cache is `tiles/`, without TP's `TileDBv3/en`. TP's cache is not found by itself.

Elevation:

- `elevation.at` waits for a download; TP answers "invalid" and is asked again. After a failure a cell is left alone for 30 s.
- A missing height (-32768, or an `.asc` file's NODATA) that counts towards a point gives null. TP mixes it in.
- DTED heights are read as a sign and a magnitude, with their missing value, for grids that aren't square, and up to the last row and column. TP gets these wrong.
- GeoTIFF is read by `geotiff.ts`, without GDAL; see `maps.md` for the formats that are not (D-10).

SITL:

- macOS has no build to download, so on Apple silicon the app brings its own (4.7.2; the version box makes no difference there). An Intel Mac needs a build of its own. `sitlDir` or `TGCS_SITL_DIR` names a program, a folder or a built ArduPilot tree, on every system; a copy is run. A tree's own default parameters are used.
- When another program has 5760, the next free instance is used. Processes it did not start are never stopped.
- A model that starts with `heli` or ends with `-heli` runs ArduHeli. TP runs whichever picture was clicked.
- `tracker` runs AntennaTracker where there is one (macOS, or the user's own build). Windows and Linux still run it on the vehicle that was clicked, as TP does.
- `copter`, `x` and `heli-compound` are not in `vehicleinfo.py` by those names, and TP starts them without parameters. They get those of `quad`, `X` and `heli`, by `vehicleinfo.py`'s own rule for such names.
- `xplane`, `xplane-heli`, `crrcsim`, `jsbsim`, `flightaxis`, `gazebo`, `last_letter` and `morse-rover` send nothing until the simulator they fly in answers. The tests use stand-ins that speak their packets (`test/external-sims.ts`); none was tried with the real program. `jsbsim` also gets its aircraft and `--autotest-dir`, without which it can't start.
- Windows on ARM gets the Windows build; TP gives it the Linux one.
- Sub is new. Only Dev has a Windows build.
- TP looks for `sim_vehicle.py` first, which no longer has the list. That step is gone.
- The default parameters are one file in the model's folder.
- `sitl.bat` and `sitl1.sh`, which TP writes for a swarm, are not written.
- It waits until the port is open, not two seconds.

Logs:

- TP finds every dataflash log with a message to be a rover's (`Select(...).Count()`), and never finds a board serial number in a telemetry log (it compares with the padding). Both do here what was meant.
- What changed in the last minute and what the caller names is left alone. TP relies on Windows refusing to move an open file.
- Files that go with a log are those with its name and a dot. TP also takes `log10` along with `log1`.
