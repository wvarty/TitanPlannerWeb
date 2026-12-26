import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import type { VehicleClass } from '@tgcs/core/state/current-state.ts'
import { fencePolygons } from '@tgcs/core/mission/editor.ts'
import { FOOT_ALPHA, MIDDLE, MIDDLE_ALPHA, UNDER, wallHeight } from '@tgcs/core/map3d/fence.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { toAsl } from '@tgcs/core/mission/items.ts'
import type { LatLngAlt } from '@tgcs/core/state/geo.ts'
import { LEGACY_STYLE, markerColor, markerStyle, readMissionStyle, segmentStyle, type InsertMarker, type MissionOverlay, type MissionStyle } from '@tgcs/core/mission/overlay.ts'
import { readField, readParam, useSelectedKey, useSetting } from '../stores/index.ts'
import { useGround } from './heights.ts'
import { posesOf } from './poses.ts'
import { sceneOf, type Line3, type Point3 } from './scene3d.ts'
import { themedStyle } from './mission-style.ts'
import { circlePoints, collection, GeoLayer, lineFeature, MapMarker, polygonFeature } from './layers.tsx'
import { useMap, type LngLat } from './MapView.tsx'
import { css, slot, token, useAmount, useTokens } from '../theme/tokens.ts'

/**
 * The height above sea level each of a mission's markers is drawn at, by its number: home on the ground, the others where their
 * frame puts them, relative ones from the ground at home. TP Map3D Overlays/MissionOverlay.cs, core map3d/mission.ts drawHeight.
 */
export function missionHeights(overlay: MissionOverlay, ground: (p: LngLat) => number | undefined): Map<number, number> {
  const home = overlay.markers.find((m) => m.number === 0)
  const reference = home && (ground(home) ?? home.alt)
  return new Map(overlay.markers.map((m) => {
    const under = ground(m)
    return [m.number, m.number === 0 ? under ?? m.alt : toAsl(m.alt, m.frame, reference ?? under ?? 0, under)]
  }))
}
/** TP's rules, or the person's own in place of all of them (TP's setting missionstyle). */
export function useMissionStyle(): MissionStyle {
  const [json] = useSetting('missionstyle', '')
  const all = useTokens((s) => s.all)
  return useMemo(() => (json && readMissionStyle(json)) || themedStyle(), [json, all])
}
const round = { 'line-join': 'round' as const, 'line-cap': 'round' as const }
const circleLayers = [{ id: 'route-circles', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as never, 'line-width': slot('map.route.circleWidth') as never, 'line-dasharray': [3, slot('map.route.circleGap')] as never } }]

export interface MissionLayerProps {
  overlay: MissionOverlay
  /** the waypoint being flown to, while one is: it is marked, and the legs before it are gray */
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
/**
 * Home as the 2D maps mark it, for what shows a home that is no mission's: the same square with its H, in the color a mission's
 * home has. Goes into a MapMarker.
 */
export function HomeMark({ tip }: { tip?: string }) {
  const byKind = useAmount('map.waypoint.byKind') > 0
  const style = useMissionStyle()
  // a mission's home is a waypoint: MAV_CMD 16
  return <div className="wpm home" role="img" aria-label="Home" data-tip={tip} style={byKind ? { background: markerColor(markerStyle(16, style).marker) } : undefined}>H</div>
}
/** A mission as it is flown. TP WPOverlay2.cs; what it shows is worked out by core/mission/overlay.ts. */
export function MissionLayer({ overlay, current, selected, onClick, onDoubleClick, onContextMenu, onDragStart, onDrag, onDrop, onInsert, onInsertDrop, fixed, plain = false }: MissionLayerProps) {
  const map = useMap()
  const byKind = useAmount('map.waypoint.byKind') > 0
  const own = useMissionStyle(), style = plain ? LEGACY_STYLE : own
  const circles = useMemo(() => collection(overlay.markers.flatMap((m) => {
    const color = markerStyle(m.command, style).circle
    return m.radius > 0 && color !== 'transparent' ? [lineFeature([...circlePoints(m, m.radius), circlePoints(m, m.radius)[0]!], { color })] : []
  })), [overlay.markers, style])
  // Each is at its height: relative ones count from the ground at home, as the vehicle's does; the legs go from height to
  // height, with an arrowhead where the 2D map's had one, and a line stands each waypoint on the ground under it. The leg
  // being flown keeps its look: where the vehicle is going is another line, from the vehicle itself. TP WPOverlay2.cs, and
  // Map3D Overlays/MissionOverlay.cs for the heights.
  const ground = useGround()
  const heights = useMemo(() => missionHeights(overlay, ground), [overlay, ground])
  useEffect(() => {
    const scene = sceneOf(map)
    const lines: Line3[] = []
    for (const s of overlay.segments) {
      const from = heights.get(s.start ? s.start.index + 1 : 0), to = heights.get(s.end ? s.end.index + 1 : 0)
      if ((from === undefined && to === undefined) || s.path.length < 2) continue
      const look = segmentStyle(s, style)
      const flown = current !== undefined && s.end !== undefined && s.end.index + 1 < current
      let gone = 0
      const along = s.path.map((p, i) => (gone += i ? Math.hypot(p.lat - s.path[i - 1]!.lat, (p.lng - s.path[i - 1]!.lng) * Math.cos((p.lat * Math.PI) / 180)) : 0))
      const path = s.path.map((p, i): Point3 => ({ lat: p.lat, lng: p.lng, alt: (from ?? to!) + ((to ?? from!) - (from ?? to!)) * (gone ? along[i]! / gone : 0) }))
      const color = flown && look.color === token('map.route.line') ? token('map.route.done') : look.color
      lines.push({ path, color, width: look.width })
      // in the leg's middle, pointing on: a tenth of a straight leg, no shorter than 4 m and no longer than 60
      if (look.arrow && path.length === 2) {
        const [a, b] = path as [Point3, Point3], meters = gone * 111_320, long = Math.min(60, Math.max(4, meters * 0.1)) / Math.max(meters, 1e-6)
        const at = (t: number): Point3 => ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, alt: a.alt + (b.alt - a.alt) * t })
        if (long < 0.5) lines.push({ path: [at(0.5 - long / 2), at(0.5 + long / 2)], color, width: look.width * 4, taper: true })
      }
    }
    for (const m of overlay.markers) {
      const top = heights.get(m.number), foot = ground(m)
      if (m.number > 0 && top !== undefined && foot !== undefined && top - foot > 1) lines.push({ path: [{ ...m, alt: top }, { ...m, alt: foot }], color: token('map.route.line'), width: 1.5, opacity: 0.45 })
    }
    scene.set('mission', { lines })
    return () => { scene.set('mission', undefined) }
  }, [map, heights, overlay, style, current, ground])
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
      {onInsert && zoom >= 12 && overlay.inserts.filter((i) => inView(i.at)).slice(0, 150).map((i) => (
        <MapMarker key={`+${i.after}-${i.before}`} at={i.at} draggable={onInsertDrop !== undefined} onDrop={(at) => onInsertDrop?.(i, at)}
          alt={((heights.get(i.after) ?? heights.get(i.before) ?? 0) + (heights.get(i.before) ?? heights.get(i.after) ?? 0)) / 2}>
          <button type="button" className="wpm plus" aria-label={`Add a waypoint between ${i.after} and ${i.before}`} onClick={(e) => {
            e.stopPropagation()
            onInsert(i)
          }} onDoubleClick={(e) => e.stopPropagation()}>+</button>
        </MapMarker>
      ))}
      {markers.map((m) => (
        <MapMarker key={`${m.number}:${m.label}`} at={m} draggable={m.draggable && onDrop !== undefined && !fixed?.(m.number)} z={m.number === current ? 2 : 1} alt={heights.get(m.number)}
          onDragStart={() => onDragStart?.(m.number)} onDrag={(at) => onDrag?.(m.number, at)} onDrop={(at) => onDrop?.(m.number, at)}>
          <div data-part="waypoint" data-state={m.number === current ? 'active' : m.number > 0 && current !== undefined && m.number < current ? 'done' : undefined} className={`wpm${m.number === 0 ? ' home' : m.number === current ? ' active' : current !== undefined && m.number < current ? ' done' : ''}${selected?.has(m.number) ? ' picked' : ''}${m.label.length > 2 ? ' long' : ''}`}
            style={byKind ? { background: markerColor(markerStyle(m.command, style).marker) } : undefined} data-tip={m.tooltip} aria-label={m.number === 0 ? 'Home' : `Waypoint ${m.label}`} role={onClick ? 'button' : 'img'}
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

// TP WPOverlay.cs has them in Color.Pink, Color.Red and Color.Blue
const area = { color: slot('map.fence.inclusion'), width: slot('map.fence.inclusionWidth'), out: false }, banned = { color: slot('map.fence.exclusion'), width: slot('map.fence.exclusionWidth'), out: true }
const fenceLayers = [
  { id: 'fence-fill', type: 'fill' as const, filter: ['==', ['get', 'out'], true] as never, paint: { 'fill-color': ['get', 'color'] as never, 'fill-opacity': slot('map.fence.exclusionFill') as never } },
  { id: 'fence-glow', type: 'line' as const, filter: ['==', ['get', 'on'], true] as never, layout: round, paint: { 'line-color': ['get', 'color'] as never, 'line-width': 10, 'line-opacity': slot('map.fence.glow') as never } },
  { id: 'fence-line', type: 'line' as const, filter: ['!=', ['get', 'circle'], true] as never, paint: { 'line-color': ['get', 'color'] as never, 'line-width': ['get', 'width'] as never, 'line-dasharray': [3, slot('map.fence.gap')] as never } },
  { id: 'fence-circle', type: 'line' as const, filter: ['==', ['get', 'circle'], true] as never, paint: { 'line-color': ['get', 'color'] as never, 'line-width': slot('map.fence.circleWidth') as never, 'line-dasharray': [3, slot('map.fence.circleGap')] as never } },
]
export interface FenceLayerProps {
  items: readonly MissionItem[]
  home?: LngLat | undefined
  /** the one being edited, by the place of its first corner in the list */
  selected?: number
}
/** Inclusion and exclusion polygons and circles, and the return point. TP WPOverlay.cs: exclusions are filled, circles dashed. */
export function FenceLayer({ items, home, selected }: FenceLayerProps) {
  const data = useMemo(() => {
    const areas = fencePolygons(items).map((p) => polygonFeature(p.corners, { ...(p.command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION ? banned : area), on: p.start === selected }))
    const circles = items.filter((i) => i.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION)
      .map((i) => polygonFeature(circlePoints(i, i.p1), { ...(i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION ? banned : { ...area, color: slot('map.fence.circle') }), circle: true }))
    return collection([...areas, ...circles])
  }, [items, selected])
  // Walls over their lines on the ground. An exclusion's are as TP's 3D map has them (Overlays/FenceOverlay.cs): from under the
  // ground to twice the vehicle's height over the lowest of it, or 200 m, strong at the foot and fading out as they rise, the
  // vehicle being kept out of them at any height. The others', which TP has not, go to the fence's ceiling over home
  // (FENCE_ALT_MAX, or 100 m), each in its color.
  const map = useMap()
  const ground = useGround()
  const vehicle = useSelectedKey()
  // how high the vehicle is, above sea level, in steps: the walls are made again as it climbs, and not with every frame
  const [flying, setFlying] = useState<number>()
  useEffect(() => {
    const read = () => {
      const alt = posesOf(map).get(vehicle)?.alt
      setFlying(alt === undefined ? undefined : Math.round(alt / 2) * 2)
    }
    read()
    const timer = setInterval(read, 500)
    return () => clearInterval(timer)
  }, [map, vehicle])
  useEffect(() => {
    const scene = sceneOf(map)
    const ceiling = readParam('FENCE_ALT_MAX')?.value || 100
    const rings = [
      ...fencePolygons(items).map((p) => ({ corners: p.corners as readonly LngLat[], out: p.command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION, circle: false })),
      ...items.filter((i) => i.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION).map((i) => ({ corners: circlePoints(i, i.p1), out: i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION, circle: true })),
    ]
    const walls = rings.map(({ corners, out, circle }) => {
      const round = [...corners, corners[0]!]
      // an edge in pieces, so that its foot follows the ground
      const path = round.flatMap((p, i) => (i === 0 ? [p] : Array.from({ length: circle ? 1 : 6 }, (_, k) => {
        const from = round[i - 1]!, t = (k + 1) / (circle ? 1 : 6)
        return { lat: from.lat + (p.lat - from.lat) * t, lng: from.lng + (p.lng - from.lng) * t }
      })))
      const lows = path.map((p) => ground(p))
      const known = lows.filter((l) => l !== undefined)
      const base = (home && ground(home)) ?? (known.length ? Math.min(...known) : 0)
      if (out) {
        const lowest = known.length ? Math.min(...known) : base, top = lowest + wallHeight(lowest, flying)
        return {
          // its foot under the ground all the way round; where the ground is higher than its top, a little of it still
          path: path.map((p, i) => ({ ...p, low: (lows[i] ?? base) - UNDER, high: Math.max(top, (lows[i] ?? base) + 20) })),
          color: token('map.fence.exclusion'), opacity: FOOT_ALPHA, fade: { at: MIDDLE, opacity: MIDDLE_ALPHA }, edge: false,
        }
      }
      return {
        path: path.map((p, i) => ({ ...p, low: lows[i] ?? base, high: Math.max(base + ceiling, (lows[i] ?? base) + 5) })),
        color: token(circle ? 'map.fence.circle' : 'map.fence.inclusion'), opacity: 0.2, edge: true,
      }
    })
    // a line along the top of those that end there
    scene.set('fence', { walls, lines: walls.filter((w) => w.edge).map((w) => ({ path: w.path.map((p) => ({ lat: p.lat, lng: p.lng, alt: p.high })), color: w.color, width: 2 })) })
    return () => { scene.set('fence', undefined) }
  }, [map, items, home, ground, flying])
  return (
    <>
      <GeoLayer id="fence" data={data} layers={fenceLayers} />
      {items.filter((i) => i.command === MAV_CMD.FENCE_RETURN_POINT).map((i, n) => (
        <MapMarker key={n} at={i}><div className="wpm" style={{ background: css('map.fence.return') }} data-tip="Fence return point" role="img" aria-label="Fence return point">R</div></MapMarker>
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
  const map = useMap()
  const ground = useGround()
  // above the ground at the vehicle's home, as the mission's are
  const heights = useMemo(() => {
    const home = readField<LatLngAlt>('HomeLocation')
    const reference = home && (home.lat !== 0 || home.lng !== 0) ? ground(home) ?? home.alt : undefined
    return items.map((i) => {
      const under = ground(i)
      return { top: toAsl(i.alt, i.frame, reference ?? under ?? 0, under), foot: under }
    })
  }, [items, ground])
  useEffect(() => {
    const scene = sceneOf(map)
    scene.set('rally', { lines: items.flatMap((i, n) => {
      const { top, foot } = heights[n]!
      return foot !== undefined && top - foot > 1 ? [{ path: [{ lat: i.lat, lng: i.lng, alt: top }, { lat: i.lat, lng: i.lng, alt: foot }], color: token('map.rally.background'), width: 1.5, opacity: 0.6 }] : []
    }) })
    return () => { scene.set('rally', undefined) }
  }, [map, heights, items])
  return items.map((i, n) => (
    <MapMarker key={n} at={i} draggable={onDrop !== undefined} onDrop={(at) => onDrop?.(n, at)} alt={heights[n]?.top}>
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
        }}>R</div>
    </MapMarker>
  ))
}
/** A vehicle's class for missions by TP's firmware name. */
export type { VehicleClass }
