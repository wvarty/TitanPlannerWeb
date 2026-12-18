import type * as GeoJSON from 'geojson'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Marker, type GeoJSONSource, type LayerSpecification } from 'maplibre-gl'
import { useMap, type LngLat } from './MapView.tsx'

type Layer = LayerSpecification extends infer L ? (L extends { source: string } ? Omit<L, 'source'> : never) : never
const none: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

/** Draws GeoJSON with MapLibre layers, above the base and whatever was added before. Layers are read once. */
export function GeoLayer({ id, data, layers, before }: { id: string; data: GeoJSON.FeatureCollection | undefined; layers: Layer[]; before?: string }) {
  const map = useMap()
  const spec = useRef(layers)
  const latest = useRef(data)
  useEffect(() => {
    const add = () => {
      if (map.getSource(id)) return
      map.addSource(id, { type: 'geojson', data: latest.current ?? none })
      for (const l of spec.current) map.addLayer({ ...l, source: id } as LayerSpecification, before && map.getLayer(before) ? before : undefined)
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
    map.getSource<GeoJSONSource>(id)?.setData(data ?? none)
  }, [map, id, data])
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
}
/** React content at a place on the map. */
export function MapMarker({ at, children, draggable = false, onDragStart, onDrag, onDrop, anchor = 'center', z }: MapMarkerProps) {
  const map = useMap()
  const marker = useRef<{ m: Marker; el: HTMLElement }>(undefined)
  if (!marker.current) {
    const el = document.createElement('div')
    marker.current = { el, m: new Marker({ element: el, anchor }) }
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
