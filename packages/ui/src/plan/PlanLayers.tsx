/** What the plan draws on its map, with what can be dragged there. TP FlightPlanner.cs, FlightPlanner.Polygons.cs, WPOverlay2.cs. */
import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { distanceOf, fromUtm, listToUtm, utmZone, type LatLng, type Utm } from '@tgcs/core/mission/geodesy.ts'
import { isCircleEnforced } from '@tgcs/core/mission/fence-check.ts'
import { missionOverlay } from '@tgcs/core/mission/overlay.ts'
import { areaText, distanceText, polygonArea } from '@tgcs/core/mission/polygons.ts'
import { circlePoints, collection, FenceLayer, GeoLayer, lineFeature, MapMarker, MissionLayer, polygonFeature, RallyLayer, useInView, useMap, useZoom, type LngLat } from '../map/index.ts'
import { useParams, useSetting, useUnits } from '../stores/index.ts'
import { legacyOverlay } from '../map/legacy.ts'
import { mac } from '../shell/shortcuts.ts'
import { slot } from '../theme/tokens.ts'
import { editor, usePlan, usePlanScreen, type PolygonRef } from './context.ts'
import { CORNER_REACH, inBox, near, useDrawing, type XY } from './drawing.ts'
import { ownsRow, pickRow, setGroup } from './edit.ts'
import { ground } from './ground.ts'
import { placeHome, usePointer, vehicleFence } from './state.ts'

export interface Handlers {
  /** The waypoint's card is asked for */
  onOpen(key: number): void
  onMenu(e: MouseEvent, target: Target): void
}
/** What a right press or Delete is about */
export type Target = { kind: 'row'; key: number } | { kind: 'home' } | { kind: 'corner'; polygon: number; index: number }
/** The corner of a plain polygon pressed last: Delete takes it. */
export const corner: { now: { polygon: number; index: number } | undefined } = { now: undefined }
const isGroupKey = (e: { ctrlKey: boolean; metaKey: boolean }) => (mac ? e.metaKey : e.ctrlKey)
const at7 = (p: LngLat): LatLng => ({ lat: p.lat, lng: p.lng })
/** Verify Height goes with the ground under both places, so they are known before the row is moved. */
async function drop(moves: readonly { key: number; at: LatLng }[]): Promise<void> {
  if (editor.settings.verifyHeight) await ground.fetch(moves.flatMap((m) => [m.at, ...(editor.row(m.key) ? [editor.row(m.key)!] : [])])).catch(() => undefined)
  editor.group(() => { for (const m of moves) editor.drag(m.key, m.at) })
}

/** The mission with its markers; in the other plans it is only there to be seen. */
export function Mission({ onOpen, onMenu }: Handlers) {
  const plan = usePlan()
  const { home, settings, vehicleClass, type, group, row } = plan
  const units = useUnits()
  const edits = type === 0
  const [live, setLive] = useState<{ number: number; from: LatLng; at: LatLng }>()
  const rows = useMemo(() => (edits ? plan.editor.rows : plan.editor.items(0)), [plan, edits])
  const moving = live && edits && live.number > 0 ? (group.has(editor.rows[live.number - 1]?.key ?? -1) ? group : new Set([editor.rows[live.number - 1]?.key ?? -1])) : undefined
  const items = !live || !moving ? rows : rows.map((r) =>
    moving.has((r as { key?: number }).key ?? -1) ? { ...r, lat: r.lat + live.at.lat - live.from.lat, lng: r.lng + live.at.lng - live.from.lng } : r)
  const shownHome = live?.number === 0 && home ? { ...home, ...live.at } : home
  const { wpRadius, loiterRadius } = settings
  const [current] = useSetting('UseWPOverlay2', true)
  const overlay = useMemo(() => {
    const now = missionOverlay(shownHome, items, { vehicle: vehicleClass, wpRadius, loiterRadius, units })
    return current ? now : legacyOverlay(now, shownHome, items)
  }, [shownHome, items, vehicleClass, wpRadius, loiterRadius, units, current])
  const selected = useMemo(() => {
    if (!edits) return new Set<number>()
    const keys = group.size ? group : new Set([row])
    return new Set(editor.rows.flatMap((r, i) => (keys.has(r.key) ? [i + 1] : [])))
  }, [plan, edits, group, row])  
  const keyOf = (number: number) => editor.rows[number - 1]?.key
  return (
    <>
      <MissionLayer overlay={overlay} plain={!current} {...(edits && {
        selected, fixed: (n: number) => n > 0 && ownsRow(keyOf(n) ?? -1),
        onClick: (n: number, e: MouseEvent) => {
          const key = keyOf(n)
          if (key === undefined) return
          if (isGroupKey(e)) {
            const next = new Set(group)
            if (!next.delete(key)) next.add(key)
            setGroup(next)
          } else {
            pickRow(key)
            onOpen(key)
          }
        },
        onContextMenu: (n: number, e: MouseEvent) => {
          const key = keyOf(n)
          if (n === 0) return onMenu(e, { kind: 'home' })
          if (key === undefined) return
          pickRow(key)
          onMenu(e, { kind: 'row', key })
        },
        onDragStart: (n: number) => {
          const p = n === 0 ? home : editor.rows[n - 1]
          if (p) setLive({ number: n, from: at7(p), at: at7(p) })
          if (n > 0) pickRow(keyOf(n))
        },
        onDrag: (n: number, at: LngLat) => setLive((l) => (l ? { ...l, at: at7(at) } : undefined)),
        onDrop: (n: number, at: LngLat) => {
          setLive(undefined)
          if (n === 0) return void placeHome(at7(at))
          const key = keyOf(n), from = editor.rows[n - 1]
          if (key === undefined || !from) return
          if (!group.has(key)) return void drop([{ key, at: at7(at) }])
          const [dLat, dLng] = [at.lat - from.lat, at.lng - from.lng]
          const others = editor.rows.filter((r) => group.has(r.key) && !ownsRow(r.key) && (r.lat !== 0 || r.lng !== 0))
          void drop(others.map((r) => ({ key: r.key, at: { lat: r.lat + dLat, lng: r.lng + dLng } })))
          setGroup(new Set())
        },
        onInsert: (i: { at: LatLng; before: number }) => insert(i.before, i.at),
        onInsertDrop: (i: { before: number }, at: LngLat) => insert(i.before, at7(at)),
      })} />
      {live && <DragLabel live={live} items={items} home={shownHome} feet={units.dist.name === 'ft'} />}
    </>
  )
}
const insert = (before: number, at: LatLng) => {
  const key = editor.rows[before - 1]?.key
  if (key !== undefined) pickRow(editor.insertOnLeg(key, at))
}
/** How far it is from the waypoints before and after it, as it is dragged. */
function DragLabel({ live, items, home, feet }: { live: { number: number; at: LatLng }; items: readonly LatLng[]; home: LatLng | undefined; feet: boolean }) {
  const placed = (p: LatLng | undefined): p is LatLng => !!p && (p.lat !== 0 || p.lng !== 0)
  const all = [home, ...items]
  const before = all.slice(0, live.number).findLast(placed), after = all.slice(live.number + 1).find(placed)
  const texts = [before && `${distanceText(distanceOf(before, live.at), feet)} from the last`, after && `${distanceText(distanceOf(live.at, after), feet)} to the next`].filter(Boolean)
  return texts.length ? <MapMarker at={live.at} anchor="left" z={6}><div className="pill ghost n s12 nw" style={{ marginLeft: 20 }}>{texts.join('  ')}</div></MapMarker> : null
}

/** The fence. In its own plan its corners, circles and return point can be dragged. */
export function FencePlan({ onMenu }: Handlers) {
  const plan = usePlan()
  const { type, home, polygon, row } = plan
  const params = useParams()
  const items = useMemo(() => plan.editor.items(1), [plan])
  const [live, setLive] = useState<{ key: number; at: LatLng }>()
  const edits = type === 1
  const shown = useMemo(() => {
    const at = live ? editor.index(live.key) : -1
    return (edits && live && at >= 0 ? items.map((i, n) => (n === at ? { ...i, ...live.at } : i)) : items).filter((i) => !edits || i.command !== MAV_CMD.FENCE_RETURN_POINT)
  }, [items, live, edits])
  const vehicles = useMemo(() => {
    const fence = vehicleFence([])
    const circles = items.filter((i) => i.command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION).map((i) => ({ radius: i.p1, color: slot('map.fence.home') }))
    if (isCircleEnforced(fence)) circles.push({ radius: fence.radius ?? 0, color: slot('map.fence.enforced') })
    return collection(home ? circles.map((c) => polygonFeature(circlePoints(home, c.radius), { color: c.color })) : [])
  }, [items, home, params])  
  const inView = useInView()
  const start = polygon?.ref.kind === 'fence' ? polygon.ref.start : undefined
  return (
    <>
      <GeoLayer id="plan-home-circles" data={vehicles} layers={circleLayers} />
      <FenceLayer items={shown} {...(home && { home })} {...(start !== undefined && { selected: start })} />
      {edits && editor.rows.map((r, n) => {
        if ((r.lat === 0 && r.lng === 0) || r.command === MAV_CMD.FENCE_HOME_CIRCLE_INCLUSION || (editor.rows.length > 200 && !inView(r))) return null
        const isReturn = r.command === MAV_CMD.FENCE_RETURN_POINT
        return (
          <MapMarker key={r.key} at={live?.key === r.key ? live.at : r} draggable z={r.key === row ? 3 : 2} onDragStart={() => pickRow(r.key)} onDrag={(at) => setLive({ key: r.key, at: at7(at) })} onDrop={(at) => {
            setLive(undefined)
            editor.drag(r.key, at7(at))
          }}>
            <div className={`wpm corner${r.key === row ? ' picked' : ''}${isReturn ? ' return' : ''}`} data-n={isReturn ? undefined : n + 1} role="button" aria-label={isReturn ? 'Fence return point' : `Fence point ${n + 1}`} onClick={() => {
              pickRow(r.key)
              const f = editor.fencePolygons.find((p) => n >= p.start && n < p.start + p.count)
              plan.selectPolygon(f && { kind: 'fence', start: f.start })
            }} onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              pickRow(r.key)
              onMenu(e, { kind: 'row', key: r.key })
            }}>{isReturn && 'R'}</div>
          </MapMarker>
        )
      })}
      {edits && <Middles outlines={editor.fencePolygons.map((f) => ({ id: f.start, corners: f.corners }))} onInsert={(f, i, at) => {
        const polygonNow = editor.fencePolygons.find((p) => p.start === f)
        const next = polygonNow && editor.rows[polygonNow.start + ((i + 1) % polygonNow.count)]
        if (next) pickRow(editor.insertOnLeg(next.key, at))
      }} />}
    </>
  )
}
const circleLayers = [{ id: 'plan-home-circles', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as never, 'line-width': 2, 'line-dasharray': [3, 1] } }]

/** The + in the middle of each side. */
function Middles({ outlines, onInsert }: { outlines: readonly { id: number; corners: readonly LatLng[] }[]; onInsert(id: number, side: number, at: LatLng): void }) {
  const inView = useInView()
  if (useZoom() < 13) return null
  return outlines.flatMap((o) => o.corners.map((a, i) => {
    const b = o.corners[(i + 1) % o.corners.length]!
    const at = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }
    return inView(at) ? (
      <MapMarker key={`${o.id}:${i}:${o.corners.length}`} at={at} draggable onDrop={(p) => onInsert(o.id, i, at7(p))}>
        <button type="button" className="wpm plus" aria-label={`Add a corner on side ${i + 1}`} onClick={() => onInsert(o.id, i, at)}>+</button>
      </MapMarker>
    ) : null
  }).filter((x) => x !== null)).slice(0, 150)
}

export function RallyPlan({ onMenu }: Handlers) {
  const plan = usePlan()
  const units = useUnits()
  const items = useMemo(() => plan.editor.items(2), [plan])
  return <RallyLayer items={items} altitude={(i) => `Alt: ${(i.alt * units.alt.multiplier).toFixed(0)} ${units.alt.name}`} {...(plan.type === 2 && {
    onDrop: (n: number, at: LngLat) => {
      const key = editor.rows[n]?.key
      if (key !== undefined) void drop([{ key, at: at7(at) }])
    },
    onClick: (n: number) => pickRow(editor.rows[n]?.key),
    onContextMenu: (n: number, e: MouseEvent) => {
      const key = editor.rows[n]?.key
      if (key === undefined) return
      pickRow(key)
      onMenu(e, { kind: 'row', key })
    },
  })} />
}

// TP PolygonPen: a little of the map through it but in the one selected
const color = slot('map.polygon.line'), seen = slot('map.polygon.opacity') as never, casing = slot('map.polygon.casingWidth')
const polygonWidth = ['case', ['get', 'on'], slot('map.polygon.pickedWidth'), slot('map.polygon.width')]
const polygonLayers = [
  { id: 'plan-polygons-fill', type: 'fill' as const, filter: ['==', ['get', 'on'], true] as never, paint: { 'fill-color': color, 'fill-opacity': slot('map.polygon.fill') as never } },
  { id: 'plan-polygons-case', type: 'line' as const, layout: { 'line-join': 'round' as const }, paint: { 'line-color': slot('map.casing'), 'line-opacity': ['case', ['>', casing, 0], 0.5, 0] as never, 'line-width': ['+', polygonWidth, casing] as never } },
  { id: 'plan-polygons', type: 'line' as const, layout: { 'line-join': 'round' as const }, paint: { 'line-color': color, 'line-width': polygonWidth as never, 'line-opacity': ['case', ['get', 'on'], 1, seen] as never } },
]
/** The plain polygons, and the handles of the one selected. */
export function Polygons({ onMenu }: Handlers) {
  const plan = usePlan()
  const { polygon } = plan
  const [live, setLive] = useState<{ index: number; at: LatLng }>()
  const key = polygon?.ref.kind === 'polygon' ? polygon.ref.key : undefined
  const corners = useMemo(() => (key === undefined ? [] : (polygon?.corners ?? []).map((c, i) => (i === live?.index ? live.at : c))), [key, polygon, live])
  const data = useMemo(() => collection(plan.editor.polygons.map((p) => polygonFeature(p.key === key ? corners : p.corners, { on: p.key === key }))), [plan, key, corners])
  return (
    <>
      <GeoLayer id="plan-polygons" data={data} layers={polygonLayers} />
      {key !== undefined && corners.map((c, i) => (
        <MapMarker key={i} at={c} draggable z={3} onDragStart={() => { corner.now = { polygon: key, index: i } }} onDrag={(at) => setLive({ index: i, at: at7(at) })} onDrop={(at) => {
          setLive(undefined)
          editor.setPolygon(key, corners.map((o, n) => (n === i ? at7(at) : o)))
        }}>
          <div className="wpm corner" role="button" aria-label={`Corner ${i + 1}`} onClick={() => { corner.now = { polygon: key, index: i } }} onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onMenu(e, { kind: 'corner', polygon: key, index: i })
          }} />
        </MapMarker>
      ))}
      {key !== undefined && <Middles outlines={[{ id: key, corners }]} onInsert={(_, i, at) => editor.setPolygon(key, corners.toSpliced(i + 1, 0, at))} />}
    </>
  )
}
/** A corner goes; with less than three there is no polygon. */
export function removeCorner({ polygon, index }: { polygon: number; index: number }): void {
  const corners = editor.polygon(polygon)?.corners
  corner.now = undefined
  if (!corners) return
  if (corners.length <= 3) editor.removePolygon(polygon)
  else editor.setPolygon(polygon, corners.toSpliced(index, 1))
}

const drawnLayers = [
  { id: 'plan-drawn-fill', type: 'fill' as const, filter: ['==', ['geometry-type'], 'Polygon'] as never, paint: { 'fill-color': color, 'fill-opacity': slot('map.polygon.drawnFill') as never } },
  { id: 'plan-drawn-close', type: 'line' as const, filter: ['==', ['get', 'closing'], true] as never, paint: { 'line-color': color, 'line-width': 2, 'line-opacity': seen, 'line-dasharray': [3, 1] } },
  { id: 'plan-drawn', type: 'line' as const, filter: ['==', ['get', 'closing'], false] as never, layout: { 'line-join': 'round' as const }, paint: { 'line-color': color, 'line-width': 2, 'line-opacity': seen } },
]
/** The polygon being drawn, to the pointer. */
export function Drawn() {
  const map = useMap()
  const corners = useDrawing((s) => s.corners)
  const at = usePointer((s) => s.at)
  const feet = useUnits().dist.name === 'ft'
  const data = useMemo(() => {
    const all = [...(corners ?? []), ...(at ? [at] : [])]
    return collection(corners?.length ? [...(all.length > 2 ? [polygonFeature(all), lineFeature([all.at(-1)!, all[0]!], { closing: true })] : []), lineFeature(all, { closing: false })] : [])
  }, [corners, at])
  if (!corners) return null
  const last = corners.at(-1)
  const px = (p: LatLng) => map.project([p.lng, p.lat])
  const closes = at && corners.length >= 3 && near(px(corners[0]!), px(at), CORNER_REACH)
  return (
    <>
      <GeoLayer id="plan-drawn" data={data} layers={drawnLayers} />
      {corners.map((c, i) => <MapMarker key={i} at={c} z={3}><div className="wpm corner ghost" /></MapMarker>)}
      {at && <MapMarker at={at} anchor="left" z={6}><div className="pill ghost n s12 nw" style={{ marginLeft: 16 }}>
        {!last ? 'Click to place the first corner' : closes ? 'Click to finish' : `${distanceText(distanceOf(last, at), feet)}${corners.length >= 2 ? `   ${areaText(polygonArea([...corners, at]))}` : ''}${corners.length >= 3 ? '   Right-click to finish' : ''}`}
      </div></MapMarker>}
    </>
  )
}
/** Ends the drawing, and keeps what makes a polygon. */
export function finishDrawing(): void {
  const { corners } = useDrawing.getState()
  useDrawing.setState({ corners: undefined })
  if (!corners || corners.length < 3) return
  const [key] = editor.addPolygons([corners])
  if (key !== undefined) usePlanScreen.setState({ polygon: { kind: 'polygon', key } })
}

// GMap.NET's own: SelectionPen, and SelectedAreaFill in RoyalBlue
const areaLayers = [
  { id: 'plan-area-fill', type: 'fill' as const, paint: { 'fill-color': slot('map.area.fill'), 'fill-opacity': slot('map.area.markedFill') as never } }, { id: 'plan-area', type: 'line' as const, paint: { 'line-color': slot('map.area.marked'), 'line-width': 2, 'line-dasharray': [3, slot('map.area.gap')] as never } },
]
/** The rectangle marked with Alt, for a download. */
export function MarkedArea() {
  const area = useDrawing((s) => s.area)
  const data = useMemo(() => collection(area ? [polygonFeature([area.a, { lat: area.a.lat, lng: area.b.lng }, area.b, { lat: area.b.lat, lng: area.a.lng }])] : []), [area])
  return <GeoLayer id="plan-area" data={data} layers={areaLayers} />
}

/** A drag with Ctrl picks the waypoints in its box, one with Alt marks an area. The map doesn't move with either. */
export function Boxes() {
  const map = useMap()
  const [box, setBox] = useState<{ a: XY; b: XY }>()
  useEffect(() => {
    const el = map.getCanvasContainer()
    let stop: (() => void) | undefined
    const down = (e: globalThis.MouseEvent) => {
      const alt = e.altKey
      if (e.button !== 0 || !(alt || (isGroupKey(e) && editor.type === 0)) || (e.target as Element).closest('.maplibregl-marker')) return
      e.stopPropagation()
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const at = (m: globalThis.MouseEvent) => ({ x: m.clientX - r.left, y: m.clientY - r.top })
      const a = at(e)
      const move = (m: globalThis.MouseEvent) => setBox({ a, b: at(m) })
      const up = (m: globalThis.MouseEvent) => {
        stop?.()
        const b = at(m)
        if (Math.hypot(b.x - a.x, b.y - a.y) < 4) return
        if (alt) return useDrawing.setState({ area: { a: at7(map.unproject([a.x, a.y])), b: at7(map.unproject([b.x, b.y])) } })
        const points = editor.rows.filter((p) => p.lat !== 0 || p.lng !== 0).map((p) => ({ key: p.key, ...map.project([p.lng, p.lat]) }))
        setGroup(new Set([...usePlanScreen.getState().group, ...inBox(points.map(({ key, x, y }) => ({ key, x, y })), a, b)]))
      }
      stop = () => {
        window.removeEventListener('mousemove', move)
        window.removeEventListener('mouseup', up)
        setBox(undefined)
        stop = undefined
      }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', up)
    }
    el.addEventListener('mousedown', down, true)
    return () => {
      stop?.()
      el.removeEventListener('mousedown', down, true)
    }
  }, [map])
  if (!box) return null
  return <div className="plan-box" style={{ left: Math.min(box.a.x, box.b.x), top: Math.min(box.a.y, box.b.y), width: Math.abs(box.a.x - box.b.x), height: Math.abs(box.a.y - box.b.y) }} />
}

/** The kilometer lines of the UTM zone in the middle of the map, closer together as it comes nearer. TP MainMap_Paint. */
export function utmGrid(west: number, south: number, east: number, north: number): LatLng[][] {
  const middle = { lat: (south + north) / 2, lng: (west + east) / 2 }
  if (Math.abs(middle.lat) > 80) return []
  // both in the first one's half of the world, as the equator may run between them
  const [a, b] = listToUtm([{ lat: south, lng: west }, { lat: north, lng: east }], utmZone(middle)) as [Utm, Utm]
  const { zone } = a
  const span = Math.abs(b.x - a.x)
  const size = [1, 10, 100, 1000, 10_000, 100_000].find((s) => span / s < 40) ?? 100_000
  const lines: LatLng[][] = []
  for (let x = Math.floor(a.x / size) * size; x < b.x; x += size) lines.push([fromUtm({ x, y: a.y, zone }), fromUtm({ x, y: b.y, zone })])
  for (let y = Math.floor(a.y / size) * size; y < b.y; y += size) lines.push([fromUtm({ x: a.x, y, zone }), fromUtm({ x: b.x, y, zone })])
  const left = (Math.abs(zone) - 1) * 6 - 180
  for (const lng of [left, left + 6]) if (lng > west && lng < east) lines.push([{ lat: south, lng }, { lat: north, lng }])
  return lines
}
const gridLayers = [{ id: 'plan-grid', type: 'line' as const, paint: { 'line-color': slot('map.grid'), 'line-width': 1 } }]
export function Grid() {
  const map = useMap()
  const [lines, setLines] = useState<LatLng[][]>([])
  useEffect(() => {
    const draw = () => {
      const b = map.getBounds()
      setLines(map.getZoom() + 1 < 10 ? [] : utmGrid(b.getWest(), b.getSouth(), b.getEast(), b.getNorth()))
    }
    draw()
    map.on('moveend', draw)
    return () => { map.off('moveend', draw) }
  }, [map])
  return <GeoLayer id="plan-grid" data={useMemo(() => collection(lines.map((l) => lineFeature(l))), [lines])} layers={gridLayers} />
}

/** Every outline on the map that a press can select, in its pixels. */
export function outlines(e: Pick<MapMouseEvent, 'target'>): { ref: PolygonRef; corners: XY[] }[] {
  const px = (c: LatLng) => {
    const { x, y } = e.target.project([c.lng, c.lat])
    return { x, y }
  }
  return [...editor.polygons.map((p) => ({ ref: { kind: 'polygon', key: p.key } as PolygonRef, corners: p.corners.map(px) })),
    ...(editor.type === 1 ? editor.fencePolygons.map((f) => ({ ref: { kind: 'fence', start: f.start } as PolygonRef, corners: f.corners.map(px) })) : [])]
}
