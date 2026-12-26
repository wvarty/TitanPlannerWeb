/** What stands on the map beside its buttons: the polygon's card, the waypoint's, home's, and the readouts. */
import { useState } from 'react'
import { CELLS } from '@tgcs/core/mission/commands.ts'
import { estimateMission, flightSpeeds } from '@tgcs/core/mission/estimate.ts'
import { bearingOf, distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { ALT_MODES, altModeOf } from '@tgcs/core/mission/items.ts'
import { areaText, distanceText, polygonArea, polygonPerimeter } from '@tgcs/core/mission/polygons.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, Field, Icon, IconButton, Labeled, LinkButton, NumberField, Popover, Select, showMessage, Tag } from '../components/index.ts'
import { coordSystem, coordText, nextSystem } from '../fly/map/coords.ts'
import { readField, useParams, useSetting, useUnits } from '../stores/index.ts'
import { columnText, CommandSelect, setColumn } from './cells.tsx'
import { editor, plan, usePlan } from './context.ts'
import { drawnPolygonToFence, duplicate, pickRow, removeRows, setFenceKind, vehiclePosition } from './edit.ts'
import { partEntries } from './map-menu.ts'
import { ground, groundFollower, pointerGround, useGround } from './ground.ts'
import { usePointer } from './state.ts'

// ---- polygon ----

/** TP Controls/PolygonPanel.cs */
export function PolygonCard() {
  const { polygon, type, units } = usePlan()
  const [offset, setOffset] = useState(10)
  if (!polygon) return null
  const { ref, corners, fence } = polygon
  const feet = units.dist.name === 'ft'
  const inclusion = fence?.command === MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION
  const close = () => plan().selectPolygon(undefined)
  const move = () => {
    const meters = offset / units.dist.multiplier
    const ok = fence ? editor.offsetFence(fence, meters) : ref.kind === 'polygon' && editor.offsetPolygon(ref.key, meters)
    if (!ok) void showMessage('Offset', 'Nothing would be left of it.')
  }
  const remove = () => {
    if (fence) editor.removeFence(fence)
    else if (ref.kind === 'polygon') editor.removePolygon(ref.key)
    close()
  }
  const middle = corners[0]!
  return (
    <div className="plan-card col g10" role="region" aria-label="Polygon" style={{ left: 60, top: 56, width: 280 }}>
      <div className="fx g8"><b className="grow">{fence ? (inclusion ? 'Inclusion Fence' : 'Exclusion Fence') : 'Polygon'}</b><Tag tone="accent">Selected</Tag><IconButton icon="x" iconSize={14} label="Done" onClick={close} /></div>
      <div className="plan-read"><span className="t2">Area</span><span className="n">{areaText(polygonArea(corners))}</span><span className="t2">Perimeter</span><span className="n">{distanceText(polygonPerimeter(corners), feet)}</span></div>
      {/* TP PolygonPanel.cs: the kind it is stays pressed, and a press on that one makes it a plain polygon again */}
      {type === 1 && <div className="fx g8" role="group" aria-label="Fence">
        {([[true, 'Fence Inclusion', 'The vehicle is to stay inside it'], [false, 'Fence Exclusion', 'The vehicle is to stay out of it']] as const).map(([inside, label, tip]) => {
          const on = !!fence && inclusion === inside
          return <Button key={label} className="grow" style={{ padding: '0 8px' }} variant={on ? 'accent' : 'default'} aria-pressed={on} tip={tip} onClick={() => (fence ? setFenceKind(fence, inside) : ref.kind === 'polygon' && drawnPolygonToFence(ref.key, inside))}>{label}</Button>
        })}
      </div>}
      {type === 0 && partEntries('polygon', { lat: middle.lat, lng: middle.lng }).map((e) => (e !== 'divider' && 'label' in e
        ? <Button key={e.label} icon={e.icon} disabled={e.disabled ?? false} onClick={e.onSelect}>{e.label}</Button> : null))}
      <div className="fx g8" data-tip="Moves its sides out by this much, or in where negative">
        <NumberField value={offset} onChange={setOffset} unit={units.dist.name} onCard width={110} aria-label="Offset" />
        <Button size="small" onClick={move}>Offset</Button><span className="grow" />
        <Button size="small" variant="danger-text" tip="Deletes it. Ctrl+Z brings it back." onClick={remove}>Delete</Button>
      </div>
    </div>
  )
}

// ---- waypoint ----

const LOITERS: ReadonlySet<number> = new Set([MAV_CMD.LOITER_UNLIM, MAV_CMD.LOITER_TURNS, MAV_CMD.LOITER_TIME])
/** The row picked on the map, as the mock has it: all its values that mean something, by name. */
export function WaypointCard({ rowKey, onClose }: { rowKey: number; onClose(): void }) {
  const { units } = usePlan()
  const row = editor.row(rowKey)
  if (!row) return null
  const n = editor.index(rowKey) + 1, info = editor.info(row)
  const shown = CELLS.map((id, i) => ({ id, label: info?.labels[i] ?? '' })).filter((c) => c.label && c.id !== 'lat' && c.id !== 'lng' && c.id !== 'alt')
  const hasAlt = !!info?.labels[6]
  return (
    <div className="plan-card col g10" role="region" aria-label={`Waypoint ${n}`} style={{ right: 60, top: 90, width: 276 }}>
      <div className="fx g8"><Tag tone="bright">{n}</Tag><CommandSelect row={row} number={n} width={180} onCard /><span className="grow" /><IconButton icon="x" iconSize={14} label="Close" onClick={onClose} /></div>
      <div className="plan-fields">
        {shown.map((c) => <ValueBox key={c.id} rowKey={rowKey} id={c.id} label={c.label} text={columnText(row, c.id)} />)}
        {hasAlt && <ValueBox rowKey={rowKey} id="alt" label={`Altitude (${units.alt.name})`} text={columnText(row, 'alt')} />}
        {hasAlt && <Labeled label="Frame"><Select onCard value={altModeOf(row.frame)} placeholder={String(row.frame)} options={ALT_MODES.map((m) => ({ value: m.mode, label: m.name }))} onChange={(f) => editor.setFrame(rowKey, f)} /></Labeled>}
        {LOITERS.has(row.command) && row.p3 !== 0 && <Labeled label="Direction"><Select onCard value={row.p3 < 0 ? 'ccw' : 'cw'} options={[{ value: 'cw', label: 'Clockwise' }, { value: 'ccw', label: 'Counterclockwise' }]} onChange={(d) => editor.update(rowKey, { p3: Math.abs(row.p3) * (d === 'ccw' ? -1 : 1) })} /></Labeled>}
      </div>
      <div className="fx g12 s12">
        <LinkButton onClick={() => duplicate(rowKey)}>Duplicate</LinkButton>
        <LinkButton onClick={() => pickRow(editor.add(MAV_CMD.WAYPOINT, { lat: row.lat, lng: row.lng, alt: row.alt }, n))}>Insert after</LinkButton>
        <span className="grow" />
        <Button size="small" variant="danger-text" onClick={() => {
          removeRows([rowKey])
          onClose()
        }}>Delete</Button>
      </div>
    </div>
  )
}
function ValueBox({ rowKey, id, label, text }: { rowKey: number; id: Parameters<typeof setColumn>[1]; label: string; text: string }) {
  const [typed, setTyped] = useState<string>()
  const take = () => {
    if (typed !== undefined && typed !== text) setColumn(rowKey, id, typed)
    setTyped(undefined)
  }
  return <Labeled label={label}><Field onCard value={typed ?? text} onChange={setTyped} onBlur={take} onKeyDown={(e) => {
    if (e.key === 'Enter') take()
    else if (e.key === 'Escape' && typed !== undefined) {
      e.stopPropagation()
      setTyped(undefined)
    }
  }} /></Labeled>
}

// ---- home ----

/** TP Controls/HomeEditor.cs: what is typed is taken with Set Home. */
export function HomePill({ bottom }: { bottom: number }) {
  const { home, units } = usePlan()
  const [anchor, setAnchor] = useState<Element>()
  const m = units.alt.multiplier
  return (
    <>
      <button type="button" className="pill abs n s12 plan-home" style={{ right: 60, bottom }} aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? undefined : e.currentTarget)}>
        <Icon name="home" size={14} /><span>Home</span>
        {home ? <><span className="t2">{home.lat.toFixed(5)}  {home.lng.toFixed(5)}</span><span className="t2">{(home.alt * m).toFixed(0)} {units.alt.name} ASL</span></> : <span className="yl">Not set</span>}
        <Icon name="up" size={14} />
      </button>
      {anchor && <HomeEditor anchor={anchor} onClose={() => setAnchor(undefined)} />}
    </>
  )
}
/** The words for what is wrong with what was typed, or the place. */
export function homeOf(lat: string, lng: string, alt: string): string | { lat: number; lng: number; alt: number } {
  const [a, b, c] = [lat, lng, alt].map((t) => (t.trim() === '' ? NaN : Number(t))) as [number, number, number]
  if (!(Math.abs(a) <= 90)) return 'The latitude is a number from -90 to 90.'
  if (!(Math.abs(b) <= 180)) return 'The longitude is a number from -180 to 180.'
  return Number.isFinite(c) ? { lat: a, lng: b, alt: c } : 'The altitude is a number.'
}
function HomeEditor({ anchor, onClose }: { anchor: Element; onClose(): void }) {
  const { home, units } = plan()
  const m = units.alt.multiplier
  const [lat, setLat] = useState(home ? String(home.lat) : ''), [lng, setLng] = useState(home ? String(home.lng) : ''), [alt, setAlt] = useState(home ? String(Number((home.alt * m).toFixed(2))) : '0')
  const [error, setError] = useState<string>()
  const set = () => {
    const found = homeOf(lat, lng, alt)
    if (typeof found === 'string') return setError(found)
    editor.setHome({ ...found, alt: found.alt / m })
    onClose()
  }
  const fill = (p: { lat: number; lng: number }, meters: number | undefined) => {
    setLat(String(Number(p.lat.toFixed(7))))
    setLng(String(Number(p.lng.toFixed(7))))
    if (meters !== undefined) setAlt(String(Number((meters * m).toFixed(2))))
  }
  const fromVehicle = () => {
    const at = vehiclePosition()
    if (!at) return setError('If you\'re at the field, connect to your vehicle and wait for GPS lock. Then press this again to set home to its position.')
    fill(at, readField('altasl'))
  }
  const pick = async () => {
    onClose()
    const at = await plan().pickOnMap('Click on the map to set home')
    if (!at) return
    const [height] = await ground.fetch([at]).catch(() => [undefined])
    editor.setHome({ lat: at.lat, lng: at.lng, alt: height ?? 0 })
  }
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="Home" className="pop col g10" style={{ padding: 14, width: 300 }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) set() }}>
      <div className="fx g8"><Labeled label="Latitude"><Field onCard value={lat} onChange={setLat} width={131} /></Labeled><Labeled label="Longitude"><Field onCard value={lng} onChange={setLng} width={131} /></Labeled></div>
      <Labeled label={`Altitude ASL (${units.alt.name})`}><Field onCard value={alt} onChange={setAlt} width={131} /></Labeled>
      {error && <span className="rd s12" role="alert">{error}</span>}
      <div className="fx g8"><Button size="small" onClick={fromVehicle}>Vehicle&#39;s Position</Button><Button size="small" onClick={() => void pick()}>Pick on Map</Button></div>
      <div className="fx g8"><Button variant="primary" onClick={set}>Set Home</Button><Button onClick={onClose}>Cancel</Button></div>
    </Popover>
  )
}

// ---- readouts ----

/** "9 min 40 s" */
export function timeText(seconds: number): string {
  const s = Math.round(seconds), h = Math.floor(s / 3600), min = Math.floor((s % 3600) / 60)
  return h ? `${h} h ${min} min` : min ? `${min} min ${s % 60} s` : `${s} s`
}
const ENDS = { done: '', circling: ', then loiters', repeating: ', then repeats', unknown: ' or more' } as const
/** TP lbl_distance and the estimate: how far and how long the mission is. */
export function Estimate({ bottom }: { bottom: number }) {
  const { home, type, units, settings, vehicleClass } = usePlan()
  const params = useParams()
  const { rows } = editor
  if (type !== 0) {
    const what = type === 1 ? `${rows.length} fence point${rows.length === 1 ? '' : 's'}` : `${rows.length} rally point${rows.length === 1 ? '' : 's'}`
    return <div className="pill abs n s12" style={{ left: 12, bottom, height: 30, padding: '0 12px' }}>{what}</div>
  }
  const speeds = flightSpeeds(vehicleClass, settings.loiterRadius, (n) => params.get(n)?.value)
  const { meters, seconds, end } = estimateMission(home, rows, speeds)
  return (
    <div className="pill abs n s12" style={{ left: 12, bottom, height: 30, padding: '0 12px', gap: 10 }} aria-label="Estimate">
      <span>{distanceText(meters, units.dist.name === 'ft')}</span>
      <span className="t2" data-tip="By the vehicle's speed and climb rates, without wind">{`${timeText(seconds)} at ${(speeds.speed * units.speed.multiplier).toFixed(0)} ${units.speed.name}${ENDS[end]}`}</span>
      <span className="t2">{rows.length} waypoint{rows.length === 1 ? '' : 's'}</span>
    </div>
  )
}
const groundUnder = groundFollower(pointerGround)
/** Where the pointer is. A press on it changes the coordinates, which the list goes by too. */
export function PointerCard({ bottom }: { bottom: number }) {
  const at = usePointer((s) => s.at)
  const units = useUnits()
  const [text, setText] = useSetting('fpcoordmouse', 'GEO')
  useGround(pointerGround)
  const system = coordSystem(text)
  if (!at) return <div className="pill abs s12" style={{ left: 12, bottom, height: 30, padding: '0 12px' }}><button type="button" className="cy n" aria-label={`Coordinates: ${system}`} onClick={() => setText(nextSystem(system))}>{system}</button></div>
  const feet = units.dist.name === 'ft'
  const last = editor.rows.findLast((r) => r.lat !== 0 || r.lng !== 0)
  const from = (p: { lat: number; lng: number }) => `${distanceText(distanceOf(p, at), feet)}  ${((bearingOf(p, at) + 360) % 360).toFixed(0)}°`
  const height = groundUnder(at)
  return (
    <div className="pill abs n s12 nw" style={{ left: 12, bottom, height: 30, padding: '0 12px', gap: 10 }}>
      <button type="button" className="fx g6" aria-label={`Coordinates: ${system}`} onClick={() => setText(nextSystem(system))}><span>{coordText(at, system) ?? '-'}</span><span className="cy">{system}</span></button>
      {height !== undefined && <span className="t2">Ground {(height * units.alt.multiplier).toFixed(0)} {units.alt.name}</span>}
      {last && <span className="t2">From last {from(last)}</span>}
      {editor.home && <span className="t2">From home {from(editor.home)}</span>}
    </div>
  )
}
