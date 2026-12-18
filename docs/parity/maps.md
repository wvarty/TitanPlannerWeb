# Maps outside FLY and PLAN

Sources read: `Controls/{OfflineMapsForm,GMAPCache,PropagationSettings}.cs`, `Utilities/{OfflineMapPack,OfflineMapRegistry}.cs`, `ExtLibs/Maps/Propagation.cs`, `ExtLibs/GMap.NET.Core/` (projections, providers), `ExtLibs/Utilities/{srtm,GeoTiff,DTED}.cs`, `ExtLibs/GDAL/`, `GCSViews/FlightPlanner.cs` (map types, prefetch), `temp.cs`. Mock: WinOffline.

## Proof

| Rows | What | Test |
|---|---|---|
| P-OFF-01, 02, 03, P-MAP-02 | Alt-drag an area, download, coverage and preview, export, delete with its tiles, import, rename, the cache window and removing | `apps/desktop/tests/maps.spec.ts` (real app, local tile server) |
| P-OFF-03 | Packs in both directions, bad packs rejected | `packages/services/test/offline.test.ts` (pack layout as TP's; not opened in TP itself) |
| P-MAP-01 | Custom address with its check, WMS layers, an error shown | `maps.spec.ts`; addresses, keys and WMTS: `packages/services/test/{tiles,providers}.test.ts` |
| P-MAP-01 | The 26 maps on other grids: known points, whole tiles | `packages/services/test/grids.test.ts` |
| P-MAP-18, 19 | GeoTIFF heights and imagery, DTED, SRTM; Loaded DEMs with a broken file | `packages/services/test/{geotiff,elevation}.test.ts`, `maps.spec.ts` |
| P-MAP-17, P-UP-10 | Line of sight over flat ground, a wall, a ridge, missing terrain; colors | `packages/core/test/propagation.test.ts` (values worked out from TP's formulas, not recorded from TP) |
| P-MAP-17 | Colors, scale and outline on the FLY map | `maps.spec.ts`, and looked at |
| P-MAP-19, P-TOOL-05 | Import Map Tiles and Custom GDAL Imagery from a folder to the map | `maps.spec.ts`; the 3D Map Window of P-TOOL-05 is not part of this |

Looked at online on 2026-12-18, one tile each: OpenStreetMap, AMap, AMapSatellite, LithuaniaMap, GIBS Arctic, Esri Arctic Imagery, ArcGIS Arctic Bathymetry were right; ArcGIS World Topo in the app. The others were not asked.

## Maps that no longer answer

- YandexMap: its host (`vec0N.maps.yandex.net`) has no address any more. The satellite host still has one; it was not asked.
- GoogleChina maps: `mt0.google.cn` and `mt1.google.cn` have no address any more.
- LithuaniaOrtoFotoMap gave no tile for Vilnius at zoom 12.

They stay in the list with TP's addresses: cached tiles and packs of them still work.

## OpenStreetMap

TP sends OpenStreetMap's own address as the referer. Its servers now answer that with HTTP 200 and a picture saying "Access blocked", which TP and an earlier build of this app keep as a map tile. Here an app sends its name and no referer, as their policy asks, and that is answered with the map. The notice is never kept or shown as a tile; if it comes, the app stops asking until it restarts and the map says why it is empty.

The same policy forbids bulk download and "prefetch features". TP offers them for this map. So does this app, one tile at a time and with a warning: whether it should is open under D-05.

## Differences from TP

- The download dialog first offers the highest zoom that stays within 20,000 tiles; TP offers 20.
- Remove All in the map cache asks first. Total works; in TP it throws.
- A cancelled deletion leaves the area in the list.
- Propagation settings apply at once. TP waits until the map is moved.
- Where both terrain colorings are on in an old settings file, clearance is drawn.
- Polar maps end at 85.05 degrees, as Web Mercator does.
- GeoTIFF files are found by Scan Again, without a restart, as `.tif` and `.tiff`.

## TP bugs not carried over

- `Propagation.cs`: ground at 0 m counted as missing; `connected && ele_run || ter_run`; the window's defaults for the lowest and highest altitude and the margin differ from those drawn; the highest and lowest ground left uncolored.
- `GeoTiff.cs`: the tie point's pixel, the no-data tag and the sign of 16-bit heights ignored, and half a pixel's shift.
- GDAL imagery placed by two corners, so a turned or UTM picture is misplaced.
- Tile ranges on turned grids taken from two corners, which misses tiles.
- The way back from GCJ-02 (AMap, Google China) taken in one step.
- A Mapbox style address that doesn't match throws. WMTS layers are kept by their place in the list, so another list changes the map.

## Not ported

Formats other than GeoTIFF that GDAL opens, GeoTIFF imagery that isn't 8-bit, and pictures placed by a world file (D-10).
