import { useEffect, useMemo, useState } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { slot } from '../theme/tokens.ts'
import { useMapMode } from './camera.ts'
import { collection, GeoLayer } from './layers.tsx'
import { useMap, type LngLat } from './MapView.tsx'

// a ring that lies on the ground, with a dot in it, in the colors of the map's own writing
const flat = { 'circle-pitch-alignment': 'map' as const, 'circle-opacity': 0 }
const layers = [
  { id: 'pointer-mark-under', type: 'circle' as const, paint: { ...flat, 'circle-radius': 10, 'circle-stroke-width': 4.5, 'circle-stroke-color': slot('map.halo'), 'circle-stroke-opacity': 0.4 } },
  { id: 'pointer-mark-ring', type: 'circle' as const, paint: { ...flat, 'circle-radius': 10, 'circle-stroke-width': 2.5, 'circle-stroke-color': slot('map.label') } },
  { id: 'pointer-mark-dot', type: 'circle' as const, paint: { 'circle-pitch-alignment': 'map' as const, 'circle-radius': 2, 'circle-color': slot('map.label') } },
]

/**
 * Where on the ground the mouse is, while the map is seen at an angle: there the pointer alone does not say how far off the
 * place under it is. Not from straight above, where it does. Ours: TP's maps have none.
 */
export function PointerMark() {
  const map = useMap()
  const [mode] = useMapMode()
  const [at, setAt] = useState<LngLat>()
  const tilted = mode !== '2d'
  useEffect(() => {
    if (!tilted) return
    let point: { x: number; y: number } | undefined, frame = 0
    const place = () => {
      frame = 0
      if (!point) return setAt(undefined)
      const ground = map.unproject([point.x, point.y]), back = map.project(ground)
      // over the sky there is no ground under it: the place given then is elsewhere on the screen
      setAt(Math.hypot(back.x - point.x, back.y - point.y) < 3 ? { lat: ground.lat, lng: ground.lng } : undefined)
    }
    // once a frame, and again as the map moves under a mouse that is still
    const later = () => { frame ||= requestAnimationFrame(place) }
    // not while a button is held: the map is being dragged or turned, and the mark would stay where the mouse was
    const move = (e: MapMouseEvent) => {
      point = e.originalEvent.buttons ? undefined : e.point
      later()
    }
    const out = () => {
      point = undefined
      later()
    }
    map.on('mousemove', move)
    map.on('mousedown', out)
    map.on('mouseout', out)
    map.on('move', later)
    return () => {
      map.off('mousemove', move)
      map.off('mousedown', out)
      map.off('mouseout', out)
      map.off('move', later)
      cancelAnimationFrame(frame)
      setAt(undefined)
    }
  }, [map, tilted])
  const data = useMemo(() => at && collection([{ type: 'Feature', geometry: { type: 'Point', coordinates: [at.lng, at.lat] }, properties: {} }]), [at])
  return <GeoLayer id="pointer-mark" data={data} layers={layers} />
}
