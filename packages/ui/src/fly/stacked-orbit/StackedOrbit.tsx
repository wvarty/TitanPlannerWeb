import { useEffect, useMemo, useRef, useState } from 'react'
import { MAV_FRAME } from '@tpn/core/mavlink/generated/enums.ts'
import type { VehicleKey } from '@tpn/core/api/link.ts'
import { MIN_SEPARATION, planStackedOrbit, type OrbitPlan } from '@tpn/core/mission/stacked-orbit.ts'
import { Button, Checkbox, confirm, Labeled, NumberField, Segmented, showMessage } from '../../components/index.ts'
import { fastRef, link, readField, services, useLinks, useSetting, useUnits, useVehicleList, vehicleName } from '../../stores/index.ts'
import { canStack, confirmText, retryBlocked, sendStack, type Orbiter, type Plane } from './orbit.ts'
import { useOrbit } from './state.ts'

/** What was sent, and who has taken it. Forgotten when anything it was made from changes. */
interface Sent { plan: OrbitPlan<Plane>; done: ReadonlySet<VehicleKey> }
const num = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback)

function useTick(ms: number): number {
  const [n, setN] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => { setN((i) => i + 1) }, ms)
    return () => { clearInterval(timer) }
  }, [ms])
  return n
}
const blocked = (key: VehicleKey): string | undefined => {
  const l = Object.values(useLinks.getState().links).find((i) => i.vehicles.includes(key))
  if (!l) return 'No link'
  if (l.state !== 'open') return 'Disconnected'
  if (l.readOnly) return 'Link is read only'
  return readField<boolean>('armed', key) ? undefined : 'Disarmed'
}
const io: Orbiter = {
  blocked, mode: (key) => readField<string>('mode', key) ?? '',
  async setMode(key, mode) {
    const r = await link.call('vehicle.setMode', { vehicle: key, mode })
    return r.outcome === 'accepted' ? undefined : r.outcome === 'timeout' ? 'got no response' : 'rejected'
  },
  guided: (key, to) => link.call('vehicle.guided', { vehicle: key, ...to }),
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
}

/** The planes to stack, their slots, and sending them there. TP Controls/SwarmControl.cs. */
export default function StackedOrbit() {
  const { center, ticked } = useOrbit()
  const units = useUnits()
  // meters, whatever is shown
  const [floorText, setFloor] = useSetting('swarm_stack_floor', 100)
  const [sepText, setSep] = useSetting('swarm_stack_sep', 30)
  const [frameText, setFrame] = useSetting('swarm_stack_frame', MAV_FRAME.GLOBAL_RELATIVE_ALT as number)
  const floor = num(floorText, 100)
  const separation = num(sepText, 30)
  const frame = [0, 3, 10].includes(frameText) ? frameText : 3
  const tick = useTick(1000)
  const all = useVehicleList()
  const list = useMemo(() => all.filter((v) => v.compid === 1 && !v.canNode), [all])
  const links = useLinks((s) => s.links)
  const [ground, setGround] = useState<{ at: string; height: number }>()
  const [status, setStatus] = useState<Record<VehicleKey, { text: string; ok?: boolean | undefined }>>({})
  const [sent, setSent] = useState<Sent>()
  const [busy, setBusy] = useState(false)
  const cancelled = useRef(false)
  const at = center && `${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`

  useEffect(() => {
    useOrbit.setState((s) => ({ open: s.open + 1 }))
    return () => {
      // what is under way stops after the aircraft it is at
      cancelled.current = true
      useOrbit.setState((s) => ({ open: s.open - 1 }))
    }
  }, [])
  useEffect(() => {
    cancelled.current = false
    if (!center || !at) return
    let gone = false
    services.call('elevation.at', { points: [center] }).then(([h]) => { if (!gone) setGround({ at, height: h ?? NaN }) }, () => { if (!gone) setGround({ at, height: NaN }) })
    return () => { gone = true }
  }, [center, at])
  const groundAmsl = ground && ground.at === at ? ground.height : NaN
  const alt = (m: number) => (Number.isNaN(m) ? '?' : `${(m * units.alt.multiplier).toFixed(0)} ${units.alt.name}`)

  const where = (key: VehicleKey) => {
    const f = fastRef(key).current
    return f && (f.lat !== 0 || f.lng !== 0) ? { amsl: f.altasl, home: f.altasl - f.alt - (readField('altoffsethome', key) ?? 0) } : { amsl: NaN, home: NaN }
  }
  const nowIn = (key: VehicleKey): number => {
    const { amsl, home } = where(key)
    return frame === 0 ? amsl : frame === 10 ? amsl - groundAmsl : amsl - home
  }
  const planes = list.filter((v) => ticked.has(v.key) && canStack(v)).map((v): Plane => {
    const { amsl, home } = where(v.key)
    return { key: v.key, name: String(v.sysid), sysid: v.sysid, amsl, homeAmsl: home }
  })
  const fresh = useMemo(() => planStackedOrbit(planes, frame, floor, separation, groundAmsl, alt),
    // the aircraft move: worked out again each second
    [tick, ticked, list, frame, floor, separation, groundAmsl, units])
  const plan = sent?.plan ?? fresh
  const forget = () => {
    setSent(undefined)
    setStatus({})
  }
  const last = useRef(at)
  useEffect(() => {
    if (last.current !== at) forget()
    last.current = at
  }, [at])

  const go = async (what: Sent) => {
    if (!center) return
    cancelled.current = false
    setBusy(true)
    setSent(what)
    const done = new Set(what.done)
    try {
      await sendStack(io, what.plan, center, done, (key, text, ok) => {
        if (ok) done.add(key)
        setStatus((s) => ({ ...s, [key]: { text, ok } }))
      }, () => cancelled.current)
    } finally {
      setSent({ plan: what.plan, done })
      setBusy(false)
    }
  }
  const send = async () => {
    if (!center || fresh.errors.length) return
    const yes = await confirm({ title: 'Stacked Orbit', text: confirmText(fresh, center, (p) => alt(nowIn(p.key)), alt), action: `Send ${fresh.slots.length} Aircraft` })
    if (yes) await go({ plan: fresh, done: new Set() })
  }
  const retry = async () => {
    if (!sent) return
    const conflicts = retryBlocked(sent.plan, (key) => where(key).amsl, sent.done, alt)
    if (conflicts.length) {
      await showMessage('Stacked Orbit', `Retry would send aircraft through levels the stack now holds:\n\n${conflicts.join('\n')}\n\nSend a new stack instead.`)
      return
    }
    const n = sent.plan.slots.length - sent.done.size
    if (await confirm({ title: 'Stacked Orbit', text: `Send the same slots to the ${n} aircraft not yet in the stack?`, action: 'Retry' })) await go(sent)
  }
  const top = plan.slots.at(-1)
  const left = sent ? sent.plan.slots.length - sent.done.size : 0
  return (
    <div className="col g12">
      <div className={center ? 's12 t2' : 's12 yl b'}>{center ? `Center: ${at}` : 'Center: right-click the map and choose Stacked Orbit Here'}</div>
      <div className="fx g8" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Labeled label="Floor"><NumberField value={Number((floor * units.alt.multiplier).toFixed(1))} min={0} max={100_000} step={10} unit={units.alt.name} onCard width={110} disabled={busy} onChange={(v) => {
          setFloor(Number((v / units.alt.multiplier).toFixed(3)))
          forget()
        }} /></Labeled>
        <Labeled label="Separation"><NumberField value={Number((separation * units.alt.multiplier).toFixed(1))} min={Number((MIN_SEPARATION * units.alt.multiplier).toFixed(1))} max={10_000} step={5} unit={units.alt.name} onCard width={110} disabled={busy} onChange={(v) => {
          setSep(Number((v / units.alt.multiplier).toFixed(3)))
          forget()
        }} /></Labeled>
        <div className="col g4"><span className="cap">Altitudes are</span><Segmented label="Altitudes are" look="card" value={frame} options={[{ value: 3, label: 'Relative', disabled: busy }, { value: 0, label: 'Absolute', disabled: busy }, { value: 10, label: 'Terrain', disabled: busy }]} onChange={(f) => {
          setFrame(f)
          forget()
        }} /></div>
      </div>
      <div className="tb" role="table" aria-label="Aircraft" style={{ overflowX: 'auto' }}>
        <div className="hd cap" role="row"><span style={{ width: 130 }}>Aircraft</span><span style={{ width: 110 }}>Mode</span><span style={{ width: 66 }}>Now</span><span style={{ width: 66 }}>Slot</span><span style={{ width: 54 }}>Params</span><span className="grow">Status</span></div>
        {list.length === 0 && <div className="row t2">No aircraft is connected.</div>}
        {list.map((v) => {
          const can = canStack(v)
          const why = blocked(v.key)
          const gone = why === 'No link' || why === 'Disconnected' || links === undefined
          const slot = plan.slots.find((s) => s.aircraft.key === v.key)
          const state = status[v.key]
          return (
            <div className="row" role="row" key={v.key} style={gone ? { opacity: 0.5 } : undefined}>
              <span style={{ width: 130 }}><Checkbox small checked={ticked.has(v.key) && can} disabled={!can || busy} tip={can ? vehicleName(v) : 'Only ArduPlane circles a point in Guided'} onChange={(on) => {
                useOrbit.setState({ ticked: new Set(on ? [...ticked, v.key] : [...ticked].filter((k) => k !== v.key)) })
                forget()
              }}>{v.sysid} {vehicleName(v)}</Checkbox></span>
              <span className="el s12" style={{ width: 110 }}>{readField<string>('mode', v.key) ?? '–'}{readField<boolean>('armed', v.key) ? '' : ' (disarmed)'}</span>
              <span className="n s12" style={{ width: 66 }}>{alt(nowIn(v.key))}</span>
              <span className="n cy" style={{ width: 66 }}>{slot ? alt(slot.target) : '–'}</span>
              <span className="n s12 t2" style={{ width: 54 }}>{v.paramCount || '–'}</span>
              <span className={`grow el s12 ${state?.ok ? 'gn' : state && state.text !== 'Sending...' ? 'yl' : 't2'}`} data-tip={state?.text}>{state?.text ?? (slot && why ? why : '')}</span>
            </div>
          )
        })}
      </div>
      <div className="s12" role="status">
        <div>{busy ? 'Sending...' : plan.slots.length === 0 ? 'Tick the aircraft to stack.' : `${plan.slots.length} aircraft, ${alt(plan.slots[0]!.target)} to ${alt(top!.target)}.`}</div>
        {plan.errors.map((e) => <div key={e} className="rd b">{e}</div>)}
        {plan.warnings.map((w) => <div key={w} className="yl">{w}</div>)}
        {center && plan.slots.length > 0 && ground?.at === at && Number.isNaN(groundAmsl) && frame !== 10 && <div className="yl">The ground at the center isn’t known (no elevation data), so the clearance above it isn’t checked.</div>}
      </div>
      <div className="fx g8">
        <Button variant="primary" disabled={busy || !center || fresh.slots.length === 0 || fresh.errors.length > 0} onClick={() => void send()}>Send Stacked Orbit</Button>
        {sent && left > 0 && !busy && <Button onClick={() => void retry()}>Retry</Button>}
        {busy && <Button onClick={() => { cancelled.current = true }}>Cancel</Button>}
      </div>
    </div>
  )
}
