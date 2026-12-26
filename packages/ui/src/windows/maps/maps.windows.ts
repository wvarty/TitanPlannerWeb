import { createElement, type ComponentType } from 'react'
import { lazy } from '../../components/lazy.ts'
import { showError } from '../../components/index.ts'
import type { AppWindow } from '../registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
const none = () => null
const tell = (e: unknown) => void showError('Maps', e)
const group = 'Maps & Terrain' as const

export const windows: AppWindow[] = [
  {
    id: 'offline-maps', title: 'Offline Maps', width: 640, keywords: 'download prefetch mappack area export import cache tiles', View: later(() => import('./OfflineMaps.tsx')),
    tool: { group, text: 'Download map areas, and move them between computers' },
  },
  { id: 'map-cache', title: 'Map Cache', width: 720, keywords: 'gmapcache tiles disk space remove clear', View: later(() => import('./MapCache.tsx')), tool: { group, text: 'What the map cache holds, and removing it' } },
  { id: 'map-type', title: 'Map Type', width: 520, keywords: 'provider source custom wms wmts mapbox satellite server key', View: later(() => import('./MapType.tsx')), tool: { group, text: 'The map shown, and servers of your own' } },
  {
    id: 'import-map-tiles', title: 'Import Map Tiles', View: none, keywords: 'custom map folder inject zoom', run: () => import('./files.tsx').then((m) => m.importMapTiles()).catch(tell),
    tool: { group, text: 'Copy a folder of tiles (zoom/y/x.jpg) into the Custom map' },
  },
  {
    id: 'gdal-imagery', title: 'Custom GDAL Imagery', desktopOnly: true, View: none, keywords: 'geotiff tif orthophoto raster elevation', run: () => import('./files.tsx').then((m) => m.openImagery()).catch(tell),
    tool: { group, text: 'Load GeoTIFFs as imagery and elevation' },
  },
  {
    id: 'propagation', title: 'Propagation', width: 440, keywords: 'terrain colors rf coverage range line of sight battery rings elevation', View: later(() => import('./Propagation.tsx')),
    tool: { group, text: 'Terrain colors, RF coverage and the range left on the map' },
  },
  { id: 'loaded-dems', title: 'Loaded DEMs', width: 600, keywords: 'geotiff elevation terrain model dem', View: later(() => import('./LoadedDems.tsx')), tool: { group, text: 'The terrain files in use' } },
]
