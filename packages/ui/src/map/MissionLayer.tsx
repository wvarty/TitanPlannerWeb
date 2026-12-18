import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { MAV_CMD } from '@tpn/core/mavlink/generated/enums.ts'
import type { VehicleClass } from '@tpn/core/state/current-state.ts'
import { fencePolygons } from '@tpn/core/mission/editor.ts'
import type { MissionItem } from '@tpn/core/mission/item.ts'
import { DEFAULT_STYLE, markerStyle, readMissionStyle, segmentStyle, type InsertMarker, type MissionOverlay, type MissionStyle } from '@tpn/core/mission/overlay.ts'
import { SEGMENT } from '@tpn/core/mission/segments.ts'
import { useSetting } from '../stores/index.ts'
import { circlePoints, collection, GeoLayer, lineFeature, MapMarker, polygonFeature } from './layers.tsx'
import { useMap, type LngLat } from './MapView.tsx'

/** TP's rules in the mocks' white: the person's own style (TP's setting missionstyle) takes its place whole. */
const ours: MissionStyle = { ...DEFAULT_STYLE, segments: DEFAULT_STYLE.segments.map((r) => (r.color === 'yellow' ? { ...r, color: '#ffffff', width: 2.5 } : r)) }
export function useMissionStyle(): MissionStyle {
  const [json] = useSetting('missionstyle', '')
  return useMemo(() => (json && readMissionStyle(json)) || ours, [json])
}
const ACTIVE = '#FF5FDC'
const dashes = { Solid: undefined, Dash: [3, 2], Dot: [1, 1.5], DashDot: [3, 1.5, 1, 1.5], DashDotDot: [3, 1.5, 1, 1.5, 1, 1.5] } as const
const round = { 'line-join': 'round' as const, 'line-cap': 'round' as const }
const routeLayers = [
  { id: 'route-case', type: 'line' as const, filter: ['!=', ['get', 'dash'], 'x'] as never, layout: round, paint: { 'line-color': '#000', 'line-opacity': 0.5, 'line-width': ['+', ['get', 'width'], 2.5] as never } },
  ...Object.entries(dashes).map(([dash, pattern]) => ({
    id: `route-${dash}`, type: 'line' as const, filter: ['==', ['get', 'dash'], dash] as never, layout: pattern ? {} : round,
    paint: { 'line-color': ['get', 'color'] as never, 'line-width': ['get', 'width'] as never, ...(pattern && { 'line-dasharray': [...pattern] }) },
  })),
  {
    id: 'route-arrow', type: 'symbol' as const, filter: ['==', ['get', 'arrow'], true] as never,
    layout: { 'symbol-placement': 'line-center' as const, 'icon-image': 'mission-arrow', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map' as const },
    paint: { 'icon-color': ['get', 'color'] as never, 'icon-halo-color': '#000', 'icon-halo-width': 1.5 },
  },
]
const circleLayers = [{ id: 'route-circles', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as never, 'line-width': 1.3, 'line-dasharray': [3, 3] } }]

/** An arrowhead as a signed distance field, so that each line gives it its color. */
function arrowImage(): ImageData {
  const n = 22, d = new ImageData(n, n)
  const edge = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
    return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay))
  }
  const p = [[16, 11], [6, 5], [9, 11], [6, 17]] as const
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let inside = false, near = Infinity
      p.forEach(([ax, ay], i) => {
        const [bx, by] = p[(i + 1) % p.length]!
        near = Math.min(near, edge(x + 0.5, y + 0.5, ax, ay, bx, by))
        if (ay > y + 0.5 !== by > y + 0.5 && x + 0.5 < ((bx - ax) * (y + 0.5 - ay)) / (by - ay) + ax) inside = !inside
      })
      // MapLibre reads 191 as the edge, and 8 pixels of distance across the range
      d.data[(y * n + x) * 4 + 3] = Math.max(0, Math.min(255, 191 + (inside ? near : -near) * 32))
    }
  }
  return d
}

export interface MissionLayerProps {
  overlay: MissionOverlay
  /** the waypoint being flown to: its leg is magenta and those before it are gray */
  current?: number
  selected?: ReadonlySet<number>
  onClick?: (number: number, e: MouseEvent) => void
  onDoubleClick?: (number: number, e: MouseEvent) => void
  onContextMenu?: (number: number, e: MouseEvent) => void
  onDragStart?: (number: number) => void
  onDrag?: (number: number, at: LngLat) => void
  onDrop?: (number: number, at: LngLat) => void
  /** a press on the + in the middle of a leg */
  onInsert?: (i: InsertMarker) => void
  /** the + was dragged there */
  onInsertDrop?: (i: InsertMarker, at: LngLat) => void
  /** one that can't be dragged though the mission would let it */
  fixed?: (number: number) => boolean
  /** without the arrowheads, as legacy.ts has it */
  plain?: boolean
}
/** A mission as it is flown. TP WPOverlay2.cs; what it shows is worked out by core/mission/overlay.ts. */
export function MissionLayer({ overlay, current, selected, onClick, onDoubleClick, onContextMenu, onDragStart, onDrag, onDrop, onInsert, onInsertDrop, fixed, plain = false }: MissionLayerProps) {
  const map = useMap()
  const style = useMissionStyle()
  useEffect(() => {
    if (!map.hasImage('mission-arrow')) map.addImage('mission-arrow', arrowImage(), { sdf: true })
  }, [map])
  const route = useMemo(() => {
    const lines = overlay.segments.map((s) => {
      const look = segmentStyle(s, style)
      const active = current !== undefined && s.end !== undefined && s.end.index + 1 === current && !(s.flags & (SEGMENT.ALTERNATE | SEGMENT.FROM_BOOKMARK))
      return { active, f: lineFeature(s.path, { ...look, ...(plain && { arrow: false }), ...(active && { color: ACTIVE, width: Math.max(3, look.width) }) }) }
    })
    // the one being flown on top
    return collection(lines.sort((a, b) => Number(a.active) - Number(b.active)).map((l) => l.f))
  }, [overlay.segments, style, current, plain])
  const circles = useMemo(() => collection(overlay.markers.flatMap((m) => {
    const color = markerStyle(m.command, style).circle
    return m.radius > 0 && color !== 'transparent' ? [lineFeature([...circlePoints(m, m.radius), circlePoints(m, m.radius)[0]!], { color })] : []
  })), [overlay.markers, style])
  const inView = useInView()
  const markers = useMemo(() => {
    // a survey can have thousands: those in view, and as many of them as can be told apart
    const seen = overlay.markers.filter(inView)
    const each = Math.ceil(seen.length / 400)
    return each > 1 ? seen.filter((m, i) => i % each === 0 || m.number === current || selected?.has(m.number)) : seen
  }, [overlay.markers, inView, current, selected])
  const zoom = map.getZoom()
  return (
    <>
      <GeoLayer id="route-circles" data={circles} layers={circleLayers} />
      <GeoLayer id="route" data={route} layers={routeLayers} />
      {onInsert && zoom >= 12 && overlay.inserts.filter((i) => inView(i.at)).slice(0, 150).map((i) => (
        <MapMarker key={`+${i.after}-${i.before}`} at={i.at} draggable={onInsertDrop !== undefined} onDrop={(at) => onInsertDrop?.(i, at)}>
          <button type="button" className="wpm plus" aria-label={`Add a waypoint between ${i.after} and ${i.before}`} onClick={(e) => {
            e.stopPropagation()
            onInsert(i)
          }} onDoubleClick={(e) => e.stopPropagation()}>+</button>
        </MapMarker>
      ))}
      {markers.map((m) => (
        <MapMarker key={`${m.number}:${m.label}`} at={m} draggable={m.draggable && onDrop !== undefined && !fixed?.(m.number)} z={m.number === current ? 2 : 1}
          onDragStart={() => onDragStart?.(m.number)} onDrag={(at) => onDrag?.(m.number, at)} onDrop={(at) => onDrop?.(m.number, at)}>
          <div className={`wpm${m.number === 0 ? ' home' : m.number === current ? ' active' : current !== undefined && m.number < current ? ' done' : ''}${selected?.has(m.number) ? ' picked' : ''}${m.label.length > 2 ? ' long' : ''}`}
            style={markerColor(m.command, style)} data-tip={m.tooltip} aria-label={m.number === 0 ? 'Home' : `Waypoint ${m.label}`} role={onClick ? 'button' : 'img'}
            onClick={(e) => {
              if (!onClick) return
              e.stopPropagation()
              onClick(m.number, e)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onDoubleClick?.(m.number, e)
            }}
            onContextMenu={(e) => {
              if (!onContextMenu) return
              e.preventDefault()
              e.stopPropagation()
              onContextMenu(m.number, e)
            }}>{m.label}</div>
        </MapMarker>
      ))}
    </>
  )
}
/** Green is TP's plain marker, the mocks' white; the others keep the color of their rule. */
const markerColor = (command: number, style: MissionStyle) => {
  const { marker } = markerStyle(command, style)
  const color = /^(green|none)/i.test(marker) ? undefined : marker.replace(/_(dot|small|pushpin)$/i, '')
  return color && CSS.supports('color', color) && command !== 0 ? { background: color, color: '#000' } : undefined
}

/** Whether a place is on the map or just beside it. The function changes when the map has come to rest somewhere else. */
export function useInView(): (p: LngLat) => boolean {
  const map = useMap()
  const [bounds, setBounds] = useState(() => map.getBounds())
  useEffect(() => {
    const moved = () => { setBounds(map.getBounds()) }
    map.on('moveend', moved)
    moved()
    return () => { map.off('moveend', moved) }
  }, [map])
  return useMemo(() => {
    const w = (bounds.getEast() - bounds.getWest()) / 4, h = (bounds.getNorth() - bounds.getSouth()) / 4
    return (p: LngLat) => p.lng > bounds.getWest() - w && p.lng < bounds.getEast() + w && p.lat > bounds.getSouth() - h && p.lat < bounds.getNorth() + h
  }, [bounds])
}

const RED = '#FF4B3E'
const fenceLayers = [
  { id: 'fence-fill', type: 'fill' as const, filter: ['==', ['get', 'out'], true] as never, paint: { 'fill-color': RED, 'fill-opacity': 0.2 } },
  { id: 'fence-line', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as never, 'line-width': ['get', 'width'] as never, 'line-dasharray': [3, 3] } },
]
export interface FenceLayerProps {
  items: readonly MissionItem[]
  home?: LngLat | undefined
  /** the one being edited, by the place of its first corner in the list */
  selected?: number
}
/** Inclusion and exclusion polygons and circles, and the return point. TP WPOverlay.cs: exclusions are filled. */
export function FenceLayer({ items, home, selected }: FenceLayerProps) {
  const data = useMemo(() => {
    const line = (points: readonly LngLat[], out: boolean, start: number) => polygonFeature(points, { out, color: out ? RED : '#FF911B', width: start === selected ? 3 : 1.8 })
    const areas = fencePolygons(items).map((p) => line(p.corners, p.command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION, p.start))
    const circles = items.flatMap((i, n) => {
      if (i.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION) return [line(circlePoints(i, i.p1), i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION, n)]
      return []
    })
    return collection([...areas, ...circles])
  }, [items, selected])
  void home
  return (
    <>
      <GeoLayer id="fence" data={data} layers={fenceLayers} />
      {items.filter((i) => i.command === MAV_CMD.FENCE_RETURN_POINT).map((i, n) => (
        <MapMarker key={n} at={i}><div className="wpm" style={{ background: '#FF911B' }} data-tip="Fence return point" role="img" aria-label="Fence return point">R</div></MapMarker>
      ))}
    </>
  )
}

export interface RallyLayerProps {
  items: readonly MissionItem[]
  /** for the tooltip: "Alt: 120 m" */
  altitude?: (item: MissionItem) => string
  onDrop?: (index: number, at: LngLat) => void
  onClick?: (index: number, e: MouseEvent) => void
  onContextMenu?: (index: number, e: MouseEvent) => void
}
export function RallyLayer({ items, altitude, onDrop, onClick, onContextMenu }: RallyLayerProps) {
  return items.map((i, n) => (
    <MapMarker key={n} at={i} draggable={onDrop !== undefined} onDrop={(at) => onDrop?.(n, at)}>
      <div className="wpm rally" data-tip={`Rally point ${n + 1}${altitude ? `\n${altitude(i)}` : ''}`} role={onClick ? 'button' : 'img'} aria-label={`Rally point ${n + 1}`}
        onClick={(e) => {
          if (!onClick) return
          e.stopPropagation()
          onClick(n, e)
        }}
        onContextMenu={(e) => {
          if (!onContextMenu) return
          e.preventDefault()
          e.stopPropagation()
          onContextMenu(n, e)
        }}>{n + 1}</div>
    </MapMarker>
  ))
}
/** A vehicle's class for missions by TP's firmware name. */
export type { VehicleClass }
