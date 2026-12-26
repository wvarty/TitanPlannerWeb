/** Which map is in front, the area picked on it, and what other windows ask of it. */
import type { Map as GlMap } from 'maplibre-gl'
import { create } from 'zustand'
import type { MapArea } from '@tgcs/core/api/services.ts'
import { navigate } from '../shell/navigation.ts'
import { services } from '../stores/index.ts'

/** `selected` is TP's GMapControl.SelectedArea. */
export const useMapArea = create<{ map: GlMap | undefined; selected: MapArea | undefined; show: MapArea | undefined }>(() => ({ map: undefined, selected: undefined, show: undefined }))

export function viewArea(map: GlMap): MapArea {
  const b = map.getBounds()
  return { west: Math.max(b.getWest(), -180), south: b.getSouth(), east: Math.min(b.getEast(), 180), north: b.getNorth() }
}
/** Outlines an area on the map and zooms to it, going to FLY when no map is in front. TP FlightPlanner.ShowAreaOnMap. */
export function showAreaOnMap(area: MapArea, outline = true): void {
  if (outline) useMapArea.setState({ selected: area })
  const { map } = useMapArea.getState()
  if (map) fit(map, area)
  else {
    // the map takes it as it appears
    useMapArea.setState({ show: area })
    navigate('fly')
  }
}
export const fit = (map: GlMap, a: MapArea): void => void map.fitBounds([[a.west, Math.max(a.south, -85)], [a.east, Math.min(a.north, 85)]], { padding: 40, duration: 400, maxZoom: 20 })

/** Asks for the base map's tiles again, after the cache or a server changed. */
export function reloadMap(): void {
  const { map } = useMapArea.getState()
  if (!map) return
  for (const id of Object.keys(map.getStyle().sources)) if (id.startsWith('base:')) map.refreshTiles(id)
}

/** The one-degree cells of an area that have no terrain on this computer, by name ("S36E149"). Asks for none of them. */
export const missingTerrain = (area: MapArea): Promise<{ name: string; area: MapArea }[]> => services.call('elevation.missing', { area })
