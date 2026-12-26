import type * as GeoJSON from 'geojson'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Marker, type GeoJSONSource, type LayerSpecification } from 'maplibre-gl'
import { useMap, type LngLat } from './MapView.tsx'
import { project3, sceneOf } from './scene3d.ts'
import { filled, useTokens } from '../theme/tokens.ts'

type Layer = LayerSpecification extends infer L ? (L extends { source: string } ? Omit<L, 'source'> : never) : never
const none: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

/**
 * A layer as MapLibre takes it, its tokens as the theme has them now. A line whose gaps come to nothing has none: MapLibre
 * would still draw one.
 */
function themed(l: Layer): Layer {
  const now = filled(l), paint = (now as { paint?: Record<string, unknown> }).paint
  if (Array.isArray(paint?.['line-dasharray']) && paint['line-dasharray'][1] === 0) delete paint['line-dasharray']
  return now
}
function colored(data: GeoJSON.FeatureCollection | undefined): GeoJSON.FeatureCollection {
  if (!data) return none
  const named = (f: GeoJSON.Feature) => Object.values(f.properties ?? {}).some((v) => typeof v === 'string' && v.startsWith('{'))
  return data.features.some(named) ? { ...data, features: data.features.map((f) => (named(f) ? { ...f, properties: filled(f.properties) } : f)) } : data
}

/**
 * Draws GeoJSON with MapLibre layers, above the base and whatever was added before. Layers are read once; a color or a width in
 * them, or in a feature's properties, is one of the theme's by its name (`slot`), and follows it.
 */
export function GeoLayer({ id, data, layers, before }: { id: string; data: GeoJSON.FeatureCollection | undefined; layers: Layer[]; before?: string }) {
  const map = useMap()
  const spec = useRef(layers)
  const latest = useRef(data)
  useEffect(() => {
    const add = () => {
      if (map.getSource(id)) return
      map.addSource(id, { type: 'geojson', data: colored(latest.current) })
      for (const l of spec.current) map.addLayer({ ...themed(l), source: id } as LayerSpecification, before && map.getLayer(before) ? before : undefined)
    }
    add()
    return () => {
      // the map may have been removed first
      try {
        for (const l of spec.current) if (map.getLayer(l.id)) map.removeLayer(l.id)
        if (map.getSource(id)) map.removeSource(id)
      } catch { /* gone */ }
    }
  }, [map, id, before])
  useEffect(() => {
    latest.current = data
    map.getSource<GeoJSONSource>(id)?.setData(colored(data))
  }, [map, id, data])
  useEffect(() => useTokens.subscribe(() => {
    map.getSource<GeoJSONSource>(id)?.setData(colored(latest.current))
    for (const l of spec.current) {
      if (!map.getLayer(l.id)) continue
      const { paint = {} } = themed(l) as { paint?: Record<string, unknown> }
      for (const k of Object.keys((l as { paint?: object }).paint ?? {})) map.setPaintProperty(l.id, k as never, paint[k] as never)
    }
  }), [map, id])
  return null
}

export interface MapMarkerProps {
  at: LngLat
  children: ReactNode
  draggable?: boolean
  onDragStart?: () => void
  onDrag?: (at: LngLat) => void
  onDrop?: (at: LngLat) => void
  anchor?: 'center' | 'bottom' | 'left' | 'right'
  z?: number
  /** meters above sea level: it stands there, over its place on the ground */
  alt?: number | undefined
}
/** React content at a place on the map. */
export function MapMarker({ at, children, draggable = false, onDragStart, onDrag, onDrop, anchor = 'center', z, alt }: MapMarkerProps) {
  const map = useMap()
  const marker = useRef<{ m: Marker; el: HTMLElement }>(undefined)
  if (!marker.current) {
    const el = document.createElement('div')
    // At its place to the part of a pixel. MapLibre has a marker on whole pixels but while the map moves, and a map that
    // follows a vehicle is put a part of a pixel on with every frame and has stopped again at once: the markers would step
    // while the ground under them glides
    marker.current = { el, m: new Marker({ element: el, anchor, subpixelPositioning: true }) }
  }
  const { m, el } = marker.current
  const calls = useRef({ onDragStart, onDrag, onDrop })
  useEffect(() => { calls.current = { onDragStart, onDrag, onDrop } })
  useEffect(() => {
    const drag = () => { calls.current.onDrag?.(m.getLngLat()) }
    const drop = () => { calls.current.onDrop?.(m.getLngLat()) }
    const start = () => { calls.current.onDragStart?.() }
    m.on('dragstart', start)
    m.on('drag', drag)
    m.on('dragend', drop)
    return () => {
      m.off('dragstart', start)
      m.off('drag', drag)
      m.off('dragend', drop)
      m.remove()
    }
  }, [m])
  useEffect(() => {
    m.setLngLat([at.lng, at.lat]).setDraggable(draggable)
    if (z !== undefined) el.style.zIndex = String(z)
  }, [m, el, at.lng, at.lat, draggable, z])
  // apart from the place: putting it on the map again would end a drag whose own place is drawn as it goes
  useEffect(() => { m.addTo(map) }, [m, map])
  // MapLibre dims a marker whose place on the ground is behind a hill, and fades it there and back: one at a height is over
  // that place, and always as it is. Set once, and not with each place it moves to, which would start the fade every time.
  const lifted = alt !== undefined
  useEffect(() => {
    if (!lifted) return
    m.setOpacity('1', '1')
    return () => { m.setOpacity() }
  }, [m, lifted])
  // Lifted to its height by as many pixels as that is on the screen now, with each picture the map draws. The marker's own
  // place stays the one on the ground, so a drag moves that.
  useEffect(() => {
    if (alt === undefined) return
    const scene = sceneOf(map)
    let was = ''
    const lift = () => {
      const up = project3(map, { lat: at.lat, lng: at.lng, alt })
      const down = up && map.project([at.lng, at.lat])
      // to the hundredth of a pixel, as its place is: no steps of its own
      const by: [number, number] = up && down ? [Math.round((up.x - down.x) * 100) / 100, Math.round((up.y - down.y) * 100) / 100] : [0, 0]
      if (was !== (was = by.join())) m.setOffset(by)
    }
    lift()
    scene.onDraw.add(lift)
    return () => {
      scene.onDraw.delete(lift)
      m.setOffset([0, 0])
    }
  }, [m, map, at.lat, at.lng, alt])
  return createPortal(children, el)
}

export const lineFeature = (points: readonly LngLat[], properties: Record<string, unknown> = {}): GeoJSON.Feature =>
  ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) } })
export const polygonFeature = (points: readonly LngLat[], properties: Record<string, unknown> = {}): GeoJSON.Feature =>
  ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[...points, ...points.slice(0, 1)].map((p) => [p.lng, p.lat])] } })
export const collection = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })

/** A circle on the ground as a polygon's points. */
export function circlePoints(c: LngLat, radius: number, n = 72): LngLat[] {
  const R = 6378137, lat = (c.lat * Math.PI) / 180, d = radius / R
  return Array.from({ length: n }, (_, i) => {
    const b = (i * 2 * Math.PI) / n
    const la = Math.asin(Math.sin(lat) * Math.cos(d) + Math.cos(lat) * Math.sin(d) * Math.cos(b))
    const lo = Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat), Math.cos(d) - Math.sin(lat) * Math.sin(la))
    return { lat: (la * 180) / Math.PI, lng: c.lng + (lo * 180) / Math.PI }
  })
}
