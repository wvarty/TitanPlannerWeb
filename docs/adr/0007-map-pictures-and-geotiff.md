# 0007. Map pictures and GeoTIFF in the services

Status: accepted, 2026-12-18.

Titan Planner (TP) draws 26 of its 90 maps on grids that aren't Web Mercator, and reads GeoTIFF through GDAL. MapLibre draws Web Mercator only, so the services process turns such tiles into Web Mercator ones. For that it must read and write pictures.

| Package | Licence | Use |
|---|---|---|
| `jpeg-js` 0.4.4 | BSD-3-Clause | JPEG, both ways |
| `fast-png` 8.0.0 | MIT | PNG, both ways |
| `geotiff` 3.0.5 | MIT | heights and imagery from GeoTIFF |
| `geotiff-geokeys-to-proj4` 2026.12.12 | BSD-3-Clause | the projection a GeoTIFF names |
| `proj4` 2.23.0 | MIT | the projections |

All are plain JavaScript, pinned, and compatible with GPL-3.0. `jpeg-js` is seldom changed, but it is complete and small.

Not chosen:

- GDAL: a native library for each system.
- `sharp`: native too.
- `@jsquash`: its WASM files would have to be found and shipped beside the bundled services.
- A canvas in the window: tiles for offline packs are made without a window, and the window should not do this work.

What this gives up: GDAL's other formats. TP's window takes any file GDAL can open; here it is GeoTIFF, with 8-bit imagery or one band of heights.
