import './touch-fly.css'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { defaults } from '@tpn/core/dashboard/tiles.ts'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { cx, Icon, type IconName } from '../../components/index.ts'
import { preload } from '../../components/lazy.ts'
import { tabId } from '../../plugins/parts.tsx'
import { useAdded } from '../../plugins/store.ts'
import { usePage } from '../../shell/navigation.ts'
import { Press } from '../../shell/touch/Press.tsx'
import { chooseMode } from '../../shell/touch/send.ts'
import { useCanSend } from '../../shell/touch/sheets.tsx'
import { useTouchState } from '../../shell/touch/state.ts'
import { useDisplay } from '../../stores/display.ts'
import { useForm } from '../../stores/form.ts'
import { useField, useParams, useSelectedVehicle, useSetting, useUnits } from '../../stores/index.ts'
import { WhoHasControl } from '../../connection/JoinLaptop.tsx'
import { useLaptop } from '../../connection/laptop.ts'
import { lookOf, useTheme } from '../dashboard/look.ts'
import { HudPane } from '../hud/HudPane.tsx'
import { FlyMap } from '../map/FlyMap.tsx'
import { MissionProgressBar } from '../map/MissionOnMap.tsx'
import { byId, Pages } from '../pages.tsx'
import { usePreflight } from '../preflight/checks.ts'
import { flyTabs, isDisplayed } from '../tabs.tsx'
import { NoLaptop } from './NoLaptop.tsx'
import { GoingSheet, RingInfo } from './Going.tsx'
import { Lost, LostNote, useLost } from './Lost.tsx'
import { GoingPin, Ring } from './Ring.tsx'

/** FLY on a phone and a tablet: the HUD, the mission, the map, and a panel with every tab. spec/reference/mobile/html/Fly.html */
export function TouchFly() {
  const { form, upright } = useForm(), v = useSelectedVehicle()
  const { up, ring, going, ask } = useTouchState()
  const [swapped, setSwapped] = useSetting('HudSwap', false)
  const [, setTab] = usePage<string>('fly', 'tabQuick')
  const laptop = useLaptop(), away = laptop.status === 'lost', watching = laptop.status === 'joined' && laptop.role === 'view'
  const heard = useLost(v), lost = away ? { what: 'link' as const, since: laptop.since } : heard
  useEffect(() => { preload(flyTabs.map((t) => t.View)) }, [])
  const busy = ring !== undefined || going !== undefined
  const pull = (to: boolean) => useTouchState.setState({ up: to, all: false })
  const hud = <div className="tfly-hud"><HudPane />{lost && <LostNote lost={lost} />}</div>
  const map = (
    <FlyMap touch={{ still: busy, onHold: (at) => useTouchState.setState({ ring: at, going: undefined, up: false }), children: <>{ring && <Ring at={ring} />}{going && <GoingPin at={going.at} />}</> }} />
  )
  // side by side there is room for the tabs under the HUD on a tablet
  // a phone on its side: what is known of a point held goes under the HUD, as the ring needs the whole of the map
  const low = form === 'phone' && !upright
  const beside = form === 'tablet' && !upright, open = up || (form === 'tablet' && upright)
  const panel = away ? <NoLaptop /> : lost ? <Lost lost={lost} v={v} /> : ring ? !low && <RingInfo at={ring} /> : going ? <GoingSheet v={v} going={going} /> : beside ? null : (
    <Panel up={up} onUp={pull}>{open ? <Tabs /> : <Values />}</Panel>
  )
  return (
    <div className="tfly" data-up={(up && !busy && !lost) || undefined} data-form={form} data-upright={upright || undefined} data-lost={lost !== undefined || undefined}>
      <div className="tfly-first">
        <div className="tfly-top">{swapped ? <div className="tfly-map">{map}</div> : hud}</div>
        {beside && <div className="tfly-tabs"><Tabs /></div>}
        {low && (ring ? <RingInfo at={ring} /> : <Line />)}
      </div>
      <div className="tfly-second">
        <Strip v={v} />
        <div className="tfly-rest">
          <div className="tfly-map">{swapped ? hud : map}</div>
          {!busy && !lost && <div className="tmap-left col g8">
            <button type="button" className="tmap" aria-pressed={swapped} onClick={() => setSwapped(!swapped)}><Icon name="swap" size={22} />Swap</button>
            <button type="button" className="tmap" onClick={() => { setTab('tabVideo'); pull(true) }}><Icon name="video" size={22} />Video</button>
          </div>}
          {panel}
        </div>
        {watching && !lost ? <WhoHasControl /> : !ask && !busy && !lost && <Commands v={v} up={up} onActions={() => { setTab('tabActions'); pull(!up && !open) }} />}
      </div>
    </div>
  )
}

/** The mission's strip, or before it the parameters that are still coming. */
function Strip({ v }: { v: VehicleInfo | undefined }) {
  const have = useParams().size, all = v?.paramCount ?? 0
  if (have > 0 && all > have) return (
    <div className="tparams" role="status"><div className="fx g8"><span className="b grow">Parameters {have.toLocaleString('en')} of {all.toLocaleString('en')}</span><span className="t2">You can fly while they load</span></div><i style={{ width: `${(have / all) * 100}%` }} /></div>
  )
  return <div className="tstrip"><MissionProgressBar /></div>
}

/** The values a flight is watched by, in the colors the dashboard starts with; the battery's percent has its voltage's. */
const colorOf = (value: string) => defaults.find((t) => t.value === value)!.color
const values = [['alt', 'Altitude', colorOf('alt')], ['groundspeed', 'Speed', colorOf('groundspeed')], ['DistToHome', 'To Home', colorOf('DistToHome')], ['battery_remaining', 'Battery', colorOf('battery_voltage')]] as const
function useValues() {
  const theme = useTheme(), units = useUnits(), v = useSelectedVehicle(), live = v !== undefined
  const read = [useField('alt', 0), useField('groundspeed', 0), useField('DistToHome', 0), useField('battery_remaining', 0)]
  const unit = [units.alt, units.speed, units.dist, { name: '%', multiplier: 1 }], decimals = [1, 1, 0, 0]
  return values.map(([id, name, color], i) => ({
    id, name, unit: unit[i]!.name, text: live ? (read[i]! * unit[i]!.multiplier).toFixed(decimals[i]) : '-',
    color: lookOf(theme, { color, mark: undefined, level: 'normal', live, only: false }).number,
  }))
}
const Values = () => <div className="tvalues">{useValues().map((x) => <div key={x.id} className="col"><span className="t2">{x.name}</span><span className="el"><b style={{ color: x.color }}>{x.text}</b> <small>{x.unit}</small></span></div>)}</div>
/** On its side the HUD has the altitude, and there is one line for the rest. */
const Line = () => <div className="tline">{useValues().slice(1).map((x) => <span key={x.id}><span className="t2">{x.name}</span> <b>{x.text}{x.id === 'groundspeed' ? '' : x.unit === '%' ? '%' : ` ${x.unit}`}</b></span>)}</div>

/** Pulled up by its grip, or with a tap on it. */
function Panel({ up, onUp, children }: { up: boolean; onUp(up: boolean): void; children: ReactNode }) {
  const from = useRef<{ y: number; moved: boolean }>(undefined)
  return (
    <section className={cx('tpanel', up && 'up')} aria-label="Vehicle">
      <button type="button" className="tgrip" aria-label={up ? 'Lower the panel' : 'Pull the panel up'} aria-expanded={up}
        onPointerDown={(e) => { from.current = { y: e.clientY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => {
          const f = from.current, by = f ? e.clientY - f.y : 0
          if (!f || f.moved || Math.abs(by) < 24) return
          f.moved = true
          onUp(by < 0)
        }}
        onPointerCancel={() => { from.current = undefined }}
        onClick={() => { if (!from.current?.moved) onUp(!up); from.current = undefined }}><i /></button>
      {children}
    </section>
  )
}

const icons: Partial<Record<string, IconName>> = {
  tabQuick: 'tools', tabActions: 'bolt', tabVideo: 'video', tabTuning: 'chart', tabStatus: 'list', tabInspector: 'search', tabPagePreFlight: 'check', tabScripts: 'file', tabTLogs: 'clock', tab3DMap: 'cube',
  tabPagemessages: 'warn', tabParams: 'config', tabLiveData: 'chart', tabGauges: 'compass', tabTransponder: 'radio', tabSwarm: 'net',
}
/** The strip on touch, by the tabs' names; every tab is in All, whatever is in it. */
const TABS = 'FlightData_TouchTabs', first = 'tabQuick,tabActions,tabPagePreFlight,tabPagemessages,tabStatus,tabVideo,tabParams'
function Tabs() {
  const display = useDisplay(), plugged = useAdded('tab')
  const names = useMemo(() => [...flyTabs.map((t) => t.id).filter((n) => isDisplayed(n, display)), ...plugged.map(tabId)], [display, plugged])
  const [kept, setKept] = useSetting(TABS, first), all = useTouchState((s) => s.all)
  const [open, setOpen] = usePage<string>('fly', 'tabQuick')
  const [editing, setEditing] = useState(false)
  const inStrip = kept.split(',').filter((n) => names.includes(n)), now = names.includes(open) ? open : names[0]
  const strip = now === undefined || inStrip.includes(now) ? inStrip : [...inStrip, now]
  const show = (to: boolean) => { useTouchState.setState({ all: to }); setEditing(false) }
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [now, all])
  if (all) return (
    <div className="tall">
      <div className="fx g8 thead"><span className="h1 grow">{editing ? 'Tabs in the strip' : 'All tabs'}</span><button type="button" className="btn" aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button>{!editing && <button type="button" className="ib f" aria-label="Close" onClick={() => show(false)}><Icon name="x" size={20} /></button>}</div>
      <div className="tall-tabs">
        {names.map((n) => {
          const at = inStrip.indexOf(n)
          return <button key={n} type="button" className={cx('tcard', editing && at >= 0 && 'on')} aria-pressed={editing ? at >= 0 : undefined}
            onClick={() => { if (editing) setKept((at >= 0 ? inStrip.filter((x) => x !== n) : [...inStrip, n]).join(',')); else { setOpen(n); show(false) } }}>
            <Icon name={icons[n] ?? 'plug'} size={22} /><span className="el">{byId.get(n)?.label}</span>{editing && at >= 0 && <em>{at + 1}</em>}</button>
        })}
      </div>
    </div>
  )
  return (
    <>
      <div className="fx g8 thead">
        <div className="tabs grow" role="tablist" aria-label="Vehicle" ref={box}>{strip.map((n) => <button key={n} type="button" role="tab" aria-selected={n === now} className={cx('tab', n === now && 'on')} onClick={() => setOpen(n)}>{byId.get(n)?.label}</button>)}</div>
        <button type="button" className="btn" onClick={() => show(true)}><Icon name="tools" size={18} />All</button>
      </div>
      <Pages ids={names} open={now} />
    </>
  )
}

/** Always in reach. Loiter is one tap; the others are asked with a slide. */
function Commands({ v, up, onActions }: { v: VehicleInfo | undefined; up: boolean; onActions(): void }) {
  const can = useCanSend(v), armed = useField('armed', false), mode = useField('mode', '').toLowerCase()
  const { done, count } = usePreflight()
  const [, setTab] = usePage<string>('fly', 'tabQuick')
  if (!v) return <div className="trow"><button type="button" className="tcmd main" onClick={() => useTouchState.setState({ page: 'link' })}>Connect</button></div>
  return (
    <div className="trow" data-part="command-row">
      <button type="button" className="tcmd wide" aria-expanded={up} onClick={onActions}><Icon name={up ? 'down' : 'up'} size={18} />Actions</button>
      {armed ? ['Auto', 'Loiter', 'RTL'].map((m) => <Press key={m} className={cx('tcmd', mode === m.toLowerCase() && 'on')} aria-pressed={mode === m.toLowerCase()} disabled={!can} onPress={() => void chooseMode(v.key, m)}>{m}</Press>) : <>
        {count > 0 && <button type="button" className="tcmd wide" onClick={() => { setTab('tabPagePreFlight'); useTouchState.setState({ up: true, all: false }) }}>PreFlight <span className={done === count ? 'gn' : 'yl'}>{done}/{count}</span></button>}
        <button type="button" className="tcmd main" disabled={!can} onClick={() => useTouchState.setState({ sheet: 'arm' })}>Arm</button>
      </>}
    </div>
  )
}
