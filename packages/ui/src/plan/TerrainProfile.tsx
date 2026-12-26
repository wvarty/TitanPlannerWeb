/** The ground under the route, and how high over it the route goes. TP Controls/TerrainProfile/TerrainProfilePanel.cs, TerrainProfileView.cs. */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { create } from 'zustand'
import { FENCE_STATE_TEXT, isCircleEnforced, isLimitEnforced, type FenceLimit } from '@tgcs/core/mission/fence-check.ts'
import { axisText, conflictRuns, missionProfile, niceStep, plotRange, profileAt, routeDistanceText, routeUnit, type MissionProfile, type ProfilePoint } from '@tgcs/core/mission/profile.ts'
import { cx, IconButton, LinkButton, Menu } from '../components/index.ts'
import { MapMarker, useMap } from '../map/index.ts'
import { mac } from '../shell/shortcuts.ts'
import { useField, useParams, useSetting, useUnits } from '../stores/index.ts'
import { editor, usePlan } from './context.ts'
import { ground, useGround } from './ground.ts'
import { usePointer, vehicleFence } from './state.ts'

/** Meters: the least that can be looked at, and the clearance that is marked as little. TP TerrainProfileView.cs */
export const MIN_SPAN = 40, LOW_CLEARANCE = 10
export const PROFILE_HEAD = 30
/** Meters: no ground is loaded for a leg longer than this, nor the route drawn to a home further away */
const FAR_LEG = 500_000
/** Load Anyway: legs up to this long are loaded too, until the plan has none over the limit. */
const useFarLeg = create<{ meters: number }>(() => ({ meters: FAR_LEG }))
const MIN_HEIGHT = 120, LEFT = 44, RIGHT = 12, TOP = 10, BOTTOM = 16
export interface Range { start: number; end: number }
/** A stretch of the route kept in it, and not shorter than can be read. */
export function clampRange({ start, end }: Range, length: number): Range {
  const span = Math.min(length, Math.max(MIN_SPAN, end - start))
  const from = Math.max(0, Math.min(length - span, start))
  return { start: from, end: from + span }
}
/** Closer or wider about a place, which stays where it is. */
export const zoomRange = (r: Range, at: number, factor: number, length: number): Range =>
  clampRange({ start: at - (at - r.start) * factor, end: at + (r.end - at) * factor }, length)

export const useProfile = (): MissionProfile | undefined => {
  const plan = usePlan()
  const version = useGround(), params = useParams()
  // SYS_STATUS says whether the fence is on
  const present = useField('sensors_present', undefined), enabled = useField('sensors_enabled', undefined)
  const { home, vehicleClass, settings: { loiterRadius } } = plan
  const farLeg = useFarLeg((s) => s.meters)
  const profile = useMemo(() => missionProfile({
    home, mission: plan.editor.items(0), rally: plan.editor.items(2), fence: vehicleFence(plan.editor.items(1)), vehicle: vehicleClass, loiterRadius, farLeg,
  }, (lat, lng) => ground.at({ lat, lng }) ?? NaN), [plan, home, vehicleClass, loiterRadius, farLeg, version, params, present, enabled])  
  const longest = profile?.longestLeg ?? 0
  useEffect(() => {
    if (longest <= FAR_LEG) useFarLeg.setState({ meters: FAR_LEG })
  }, [longest])
  return profile
}

/** The place on the map that the pointer is at along the profile: on the route, at its height there, and on the ground along the rally points' line, which isn't flown. */
export function ProfileMark({ profile }: { profile: MissionProfile | undefined }) {
  const d = usePointer((s) => s.distance)
  if (d === undefined || !profile) return null
  const at = profileAt(profile, d), height = Number.isFinite(at.altitude) ? at.altitude : at.ground
  return <MapMarker at={at} z={5} alt={Number.isFinite(height) ? height : undefined}><div className="profile-mark" /></MapMarker>
}
const titleOf = (p: ProfilePoint) => (p.label === 'H' ? 'Home' : p.label === 'RTL' ? 'Return to launch' : /^R\d/.test(p.label) ? `Rally point ${p.label.slice(1)}` : `Waypoint ${p.label}`)

export function TerrainProfile({ profile, height, onHeight }: { profile: MissionProfile | undefined; height: number; onHeight(h: number, done: boolean): void }) {
  const units = useUnits()
  const [open, setOpen] = useSetting('plan_terrain_profile_open', true)
  const m = units.alt.multiplier
  const text = (meters: number) => `${(meters * m).toFixed(0)} ${units.alt.name}`
  const distance = (meters: number) => routeDistanceText(meters, units)
  const [range, setRange] = useState<Range>()
  const [history, setHistory] = useState<(Range | undefined)[]>([])
  const length = profile?.length ?? 0
  const shown = range && length > 0 ? clampRange(range, length) : { start: 0, end: length }
  const look = (next: Range | undefined) => {
    setHistory((h) => [...h.slice(-20), range])
    setRange(next && next.end - next.start < length - 0.5 ? next : undefined)
  }
  const drag = useRef<{ y: number; height: number }>(undefined)
  const peak = useMemo(() => (profile ? profile.samples.reduce((h, s) => (s.ground > h ? s.ground : h), -Infinity) : -Infinity), [profile])
  const { fence, clearance, conflict } = profile ?? {}
  const near = (d: number) => {
    const p = profile?.waypoints.reduce<ProfilePoint | undefined>((a, b) => (!a || Math.abs(b.distance - d) < Math.abs(a.distance - d) ? b : a), undefined)
    return p ? ` near ${p.label}` : ''
  }
  const limit = (name: string, l: FenceLimit | undefined) => l && (
    <span className="t2">{name} <span className={cx('n', isLimitEnforced(fence!, l) && 'rd')}>{text(l.altitude)}</span> above home{!l.used && ' · not in FENCE_TYPE'}</span>
  )
  return (
    <div className="plan-profile" role="region" aria-label="Terrain profile" style={{ height: open ? height : PROFILE_HEAD }}>
      {open && <div className="grip" role="separator" aria-orientation="horizontal" aria-label="Height of the terrain profile" aria-valuenow={height} tabIndex={0}
        onKeyDown={(e) => {
          const by = { ArrowUp: 10, ArrowDown: -10 }[e.key]
          if (by) onHeight(Math.max(MIN_HEIGHT, height + by), true)
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, height }
        }}
        onPointerMove={(e) => { if (drag.current) onHeight(Math.max(MIN_HEIGHT, drag.current.height + drag.current.y - e.clientY), false) }}
        onPointerUp={(e) => {
          if (drag.current) onHeight(Math.max(MIN_HEIGHT, drag.current.height + drag.current.y - e.clientY), true)
          drag.current = undefined
        }} />}
      <div className="fx g12 s12 nw head">
        {/* each keeps its width, and the row is cut where it ends: squeezed, they were written over one another */}
        <div className="fx g12 reads">
          <span className="cap">Terrain profile</span>
          {profile && Number.isFinite(peak) && <span className="t2">Peak ground <span className="n t1">{text(peak)}</span></span>}
          {conflict ? <span className="rd b">Below terrain {text(conflict.meters)} at {distance(conflict.distance)}</span>
            : clearance && <span className="t2">Least clearance <span className={cx('n', clearance.meters < LOW_CLEARANCE ? 'yl' : 'gn')}>{text(clearance.meters)}</span>{near(clearance.distance)}</span>}
          {!!profile?.outsideFence.length && <span className="rd b">Outside fence: {profile.outsideFence.slice(0, 4).map((p) => p.label).join(', ')}{profile.outsideFence.length > 4 && '…'}</span>}
          {profile?.homeAway !== undefined && <span className="yl" data-tip="The legs from and to home are not in the profile. Altitudes are still relative to home.">Home is {distance(profile.homeAway)} from the mission</span>}
          {!!profile?.farLegs.length && <span className="yl" data-tip="No terrain is loaded for a leg this long">{profile.farLegs.length === 1 ? `Leg to ${profile.farLegs[0]!.label} is ${distance(profile.farLegs[0]!.meters)}` : `${profile.farLegs.length} legs over ${distance(FAR_LEG)}`}: terrain not loaded</span>}
          {!!profile?.farTiles && <LinkButton className="s12" data-tip={`Loads up to ${profile.farTiles} terrain tiles, 26 MB each`}
            // a little more, so that a waypoint can be moved without asking again
            onClick={() => useFarLeg.setState({ meters: profile.longestLeg * 1.05 })}>Load Anyway</LinkButton>}
          {profile && !profile.groundComplete && <span className="yl">{ground.waiting ? 'Loading terrain…' : 'No terrain data for part of the route'}</span>}
          {fence && limit('Fence ceiling', fence.ceiling)}
          {fence && limit('Fence floor', fence.floor)}
          {fence && isCircleEnforced(fence) && <span className="t2">Fence radius <span className="n">{distance(fence.radius ?? 0)}</span></span>}
          {fence?.state && <span className="t2">{FENCE_STATE_TEXT[fence.state]}</span>}
          {!!profile?.rallyPoints.length && <span className="t2">Rally points <span className="n">{profile.rallyPoints.length}</span></span>}
        </div>
        <span className="grow" />
        {range && open && <LinkButton className="s12" onClick={() => look(undefined)}>Show all</LinkButton>}
        <IconButton icon={open ? 'down' : 'up'} iconSize={14} label={open ? 'Fold the terrain profile' : 'Show the terrain profile'} onClick={() => setOpen(!open)} />
      </div>
      {open && (profile && length > 0
        ? <Chart profile={profile} shown={shown} zoomed={range !== undefined} height={height - PROFILE_HEAD} onLook={look} onPan={setRange} onBack={history.length ? () => {
          setRange(history.at(-1))
          setHistory(history.slice(0, -1))
        } : undefined} />
        : <p className="t2 s12 none">{editor.rows.length ? 'The route has no length yet.' : 'The ground under the mission shows here once it has a route.'}</p>)}
    </div>
  )
}

function Chart({ profile, shown, zoomed, height, onLook, onPan, onBack }: { profile: MissionProfile; shown: Range; zoomed: boolean; height: number; onLook(r: Range | undefined): void; onPan(r: Range): void; onBack: (() => void) | undefined }) {
  const units = useUnits()
  const map = useMap()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    const el = box.current!
    const o = new ResizeObserver(() => setWidth(el.clientWidth))
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const [hover, setHover] = useState<number>()
  const [select, setSelect] = useState<Range>()
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const pan = useRef<{ x: number; from: Range }>(undefined)
  const onMap = usePointer((s) => s.at)
  useEffect(() => {
    usePointer.setState({ distance: hover })
    return () => usePointer.setState({ distance: undefined })
  }, [hover])

  const { low, high } = plotRange(profile, shown.start, shown.end)
  const span = Math.max(1e-6, shown.end - shown.start)
  const w = Math.max(10, width - LEFT - RIGHT), h = Math.max(10, height - TOP - BOTTOM)
  const x = (d: number) => LEFT + ((d - shown.start) / span) * w
  const y = (a: number) => TOP + (1 - (a - low) / Math.max(1e-6, high - low)) * h
  const at = (px: number) => Math.max(shown.start, Math.min(shown.end, shown.start + ((px - LEFT) / w) * span))

  // the pointer over the map, near the route, shows here too
  const linked = useMemo(() => {
    if (!onMap || hover !== undefined) return undefined
    const p = map.project([onMap.lng, onMap.lat])
    let best = 18, d: number | undefined
    for (const s of profile.samples) {
      const q = map.project([s.lng, s.lat]), away = Math.hypot(q.x - p.x, q.y - p.y)
      if (away < best) [best, d] = [away, s.distance]
    }
    return d
  }, [onMap, hover, map, profile])
  const now = hover ?? linked

  const lines = useMemo(() => {
    const { samples } = profile
    const first = Math.max(0, samples.findIndex((s) => s.distance >= shown.start) - 1)
    const after = samples.findIndex((s) => s.distance > shown.end)
    const part = samples.slice(first, after < 0 ? undefined : after + 1)
    const path = (value: (s: (typeof part)[number]) => number) => {
      let d = '', on = false
      for (const s of part) {
        const v = value(s)
        if (Number.isFinite(v)) d += `${on ? 'L' : 'M'}${x(s.distance).toFixed(1)} ${y(v).toFixed(1)}`
        on = Number.isFinite(v)
      }
      return d
    }
    // the ground is filled down to the foot, in as many pieces as are known
    let area = '', from: number | undefined, last = 0
    for (const s of part) {
      if (Number.isFinite(s.ground)) {
        area += `${from === undefined ? `M${x(s.distance).toFixed(1)} ${TOP + h}` : ''}L${x(s.distance).toFixed(1)} ${y(s.ground).toFixed(1)}`
        from ??= s.distance
        last = s.distance
      } else if (from !== undefined) {
        area += `L${x(last).toFixed(1)} ${TOP + h}Z`
        from = undefined
      }
    }
    if (from !== undefined) area += `L${x(last).toFixed(1)} ${TOP + h}Z`
    return { route: path((s) => s.altitude), ground: path((s) => s.ground), area, bad: conflictRuns(profile).map(([a, b]) => samples.slice(a, b + 1).map((s, i) => `${i ? 'L' : 'M'}${x(s.distance).toFixed(1)} ${y(s.altitude).toFixed(1)}`).join('')).join('') }
  }, [profile, shown.start, shown.end, width, height, low, high])  

  const m = units.alt.multiplier
  const stepY = niceStep(((high - low) * m) / Math.max(2, h / 28)), yTicks: number[] = []
  for (let v = Math.ceil((low * m) / stepY) * stepY; v <= high * m; v += stepY) yTicks.push(v)
  const along = routeUnit(profile.length, units)
  const stepX = niceStep((span * along.multiplier) / Math.max(2, w / 90)), xTicks: number[] = []
  for (let v = Math.ceil((shown.start * along.multiplier) / stepX) * stepX; v <= shown.end * along.multiplier + 1e-9; v += stepX) xTicks.push(v)
  const points = [...profile.waypoints, ...profile.rallyPoints].filter((p) => p.distance >= shown.start - 1e-6 && p.distance <= shown.end + 1e-6)
  const outside = new Set(profile.outsideFence)
  const { fence } = profile

  const px = (e: PointerEvent) => e.clientX - box.current!.getBoundingClientRect().left
  // React listens to the wheel passively, and this one must not scroll anything else
  const wheel = useRef<(e: WheelEvent) => void>(undefined)
  useEffect(() => {
    wheel.current = (e) => {
      e.preventDefault()
      const d = at(e.clientX - box.current!.getBoundingClientRect().left)
      const next = zoomRange(shown, d, e.deltaY > 0 ? 1.25 : 0.8, profile.length)
      if (next.end - next.start >= profile.length - 0.5) onLook(undefined)
      else onPan(next)
    }
  })
  useEffect(() => {
    const el = box.current!, on = (e: WheelEvent) => wheel.current?.(e)
    el.addEventListener('wheel', on, { passive: false })
    return () => el.removeEventListener('wheel', on)
  }, [])

  return (
    <div className="chart" ref={box} role="img" aria-label="Altitude of the route and the ground along it"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        if (mac ? e.metaKey : e.ctrlKey) pan.current = { x: px(e), from: shown }
        else setSelect({ start: at(px(e)), end: at(px(e)) })
      }}
      onPointerMove={(e) => {
        if (pan.current) {
          const by = ((pan.current.x - px(e)) / w) * span
          return onPan(clampRange({ start: pan.current.from.start + by, end: pan.current.from.end + by }, profile.length))
        }
        setHover(at(px(e)))
        if (select) setSelect({ ...select, end: at(px(e)) })
      }}
      onPointerUp={() => {
        pan.current = undefined
        const [a, b] = select ? [Math.min(select.start, select.end), Math.max(select.start, select.end)] : [0, 0]
        setSelect(undefined)
        // a press is no box
        if (((b - a) / span) * w > 5) onLook(clampRange({ start: a, end: b }, profile.length))
      }}
      onPointerLeave={() => setHover(undefined)}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setMenu({ x: e.clientX, y: e.clientY })
      }}>
      <svg width={width} height={height} aria-hidden>
        {yTicks.map((v) => <g key={v}><line x1={LEFT} x2={width - RIGHT} y1={y(v / m)} y2={y(v / m)} className="grid" /><text x={LEFT - 6} y={y(v / m) + 4} textAnchor="end">{axisText(v, stepY)}</text></g>)}
        {xTicks.map((v) => <text key={v} x={x(v / along.multiplier)} y={height - 4} textAnchor="middle">{axisText(v, stepX)} {along.name}</text>)}
        <path d={lines.area} className="ground" /><path d={lines.ground} className="top" />
        {([['ceiling', fence?.ceiling], ['floor', fence?.floor]] as const).map(([k, l]) => l && Number.isFinite(profile[k]) && profile[k] >= low && profile[k] <= high
          && <line key={k} x1={LEFT} x2={width - RIGHT} y1={y(profile[k])} y2={y(profile[k])} className={cx('limit', !isLimitEnforced(fence!, l) && 'off')} />)}
        {profile.circleCrossings.filter((d) => d >= shown.start && d <= shown.end).map((d) => <line key={d} x1={x(d)} x2={x(d)} y1={TOP} y2={TOP + h} className="limit" />)}
        <path d={lines.route} className="route" />
        <path d={lines.bad} className="bad" />
        {points.map((p, i) => <g key={i}><rect x={x(p.distance) - 3.5} y={y(Number.isFinite(p.altitude) ? p.altitude : low) - 3.5} width="7" height="7" className={cx('wp', outside.has(p) && 'out', p.label.startsWith('R') && p.label !== 'RTL' && 'rally')} />
          {(points.length < w / 24) && <text x={x(p.distance)} y={Math.max(9, y(Number.isFinite(p.altitude) ? p.altitude : low) - 7)} textAnchor="middle" className="lbl">{p.label}</text>}</g>)}
        {select && <rect x={x(Math.min(select.start, select.end))} width={Math.abs(x(select.end) - x(select.start))} y={TOP} height={h} className="sel" />}
        {now !== undefined && now >= shown.start && now <= shown.end && <line x1={x(now)} x2={x(now)} y1={TOP} y2={TOP + h} className="cross" />}
      </svg>
      {now !== undefined && now >= shown.start && now <= shown.end && <Readout profile={profile} at={now} left={x(now)} width={width} />}
      {menu && <Menu anchor={menu} label="Terrain profile" onClose={() => setMenu(undefined)} entries={[
        { label: 'Undo Zoom', disabled: !onBack, onSelect: () => onBack?.() }, { label: 'Show the Whole Route', disabled: !zoomed, onSelect: () => onLook(undefined) },
      ]} />}
    </div>
  )
}
function Readout({ profile, at, left, width }: { profile: MissionProfile; at: number; left: number; width: number }) {
  const units = useUnits()
  const s = profileAt(profile, at)
  const close = [...profile.waypoints, ...profile.rallyPoints].find((p) => Math.abs(p.distance - at) < profile.length / 150)
  const text = (v: number) => (Number.isFinite(v) ? `${(v * units.alt.multiplier).toFixed(0)} ${units.alt.name}` : '-')
  const altitude = close && !Number.isFinite(s.altitude) ? close.altitude : s.altitude
  return (
    <div className="readout s12" style={left > width / 2 ? { right: width - left + 10 } : { left: left + 10 }}>
      <b>{close ? titleOf(close) : routeDistanceText(at, units)}</b>
      <span className="t2">Altitude <span className="n t1">{text(altitude)} AMSL</span></span>
      <span className="t2">Terrain <span className="n t1">{text(s.ground)} AMSL</span></span>
      <span className="t2">Clearance <span className="n t1">{text(altitude - s.ground)}</span></span>
      {close && close.offRoute > 0 && <span className="t2">From route <span className="n t1">{routeDistanceText(close.offRoute, units)}</span></span>}
      {!!close?.breaches.length && <span className="rd">Outside fence: {close.breaches.join(', ')}</span>}
    </div>
  )
}
