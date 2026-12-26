import { useEffect, useMemo, useState } from 'react'
import type { MapArea } from '@tgcs/core/api/services.ts'
import { downloadArea, openOfflineMaps } from '../windows/maps/open.ts'
import { fit, useMapArea } from './area.ts'
import { collection, GeoLayer, polygonFeature } from './layers.tsx'
import { useMap } from './MapView.tsx'
import { slot } from '../theme/tokens.ts'

// GMap.NET's own: SelectionPen, and SelectedAreaFill in RoyalBlue
const layers = [
  { id: 'area-fill', type: 'fill' as const, paint: { 'fill-color': slot('map.area.fill'), 'fill-opacity': slot('map.area.fillOpacity') as never } },
  { id: 'area-line', type: 'line' as const, paint: { 'line-color': slot('map.area.line'), 'line-width': slot('map.area.width') as never } },
]
const boxOf = (a: MapArea) => polygonFeature([
  { lng: a.west, lat: a.north }, { lng: a.east, lat: a.north }, { lng: a.east, lat: a.south }, { lng: a.west, lat: a.south },
])

/**
 * Alt and a drag pick an area of the map, as in TP, and open its download for offline use; Alt and a click drop it. It is also what
 * makes a map the one that Offline Maps and the terrain windows act on, so it goes inside every MapView.
 */
export function AreaSelect() {
  const map = useMap()
  const selected = useMapArea((s) => s.selected)
  const [dragged, setDragged] = useState<MapArea>()
  useEffect(() => {
    useMapArea.setState({ map })
    const { show } = useMapArea.getState()
    if (show) {
      fit(map, show)
      useMapArea.setState({ show: undefined })
    }
    return () => { if (useMapArea.getState().map === map) useMapArea.setState({ map: undefined }) }
  }, [map])
  useEffect(() => {
    const box = map.getCanvasContainer()
    const down = (e: PointerEvent) => {
      if (!e.altKey || e.button !== 0 || !(e.target instanceof HTMLCanvasElement)) return
      // before the map sees it, which would pan
      e.stopPropagation()
      e.preventDefault()
      const r = box.getBoundingClientRect()
      const at = (p: PointerEvent) => map.unproject([p.clientX - r.left, p.clientY - r.top])
      const from = at(e)
      let area: MapArea | undefined
      const move = (p: PointerEvent) => {
        const to = at(p)
        area = { west: Math.min(from.lng, to.lng), east: Math.max(from.lng, to.lng), south: Math.min(from.lat, to.lat), north: Math.max(from.lat, to.lat) }
        setDragged(area)
      }
      const stop = (p: PointerEvent) => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        window.removeEventListener('pointercancel', stop)
        setDragged(undefined)
        if (p.type !== 'pointerup') return
        const small = !area || Math.hypot(p.clientX - e.clientX, p.clientY - e.clientY) < 5
        useMapArea.setState({ selected: small ? undefined : area })
        if (small) return
        openOfflineMaps()
        void downloadArea()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
      window.addEventListener('pointercancel', stop)
    }
    // MapLibre listens for the mouse events that follow
    const quiet = (e: MouseEvent) => { if (e.altKey && e.button === 0 && e.target instanceof HTMLCanvasElement) e.stopPropagation() }
    const kinds = ['mousedown', 'click'] as const
    box.addEventListener('pointerdown', down, true)
    for (const k of kinds) box.addEventListener(k, quiet, true)
    return () => {
      box.removeEventListener('pointerdown', down, true)
      for (const k of kinds) box.removeEventListener(k, quiet, true)
    }
  }, [map])
  const area = dragged ?? selected
  const data = useMemo(() => (area ? collection([boxOf(area)]) : undefined), [area])
  return <GeoLayer id="area" data={data} layers={layers} />
}
