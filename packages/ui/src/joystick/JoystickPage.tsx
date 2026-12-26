/** TP Joystick/JoystickSetup.cs and JoystickSetup.Layout.cs. */
import './joystick.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { noButton, configTypeFor, configTypeName, configTypes, configSaved, type Axis, type ButtonFunction, type JoyButton, type JoyChannel } from '@tgcs/core/joystick/config.ts'
import { MAX_RATE, MIN_RATE, mostMovedAxis, type Reading } from '@tgcs/core/joystick/engine.ts'
import { describeButton, functionInfo, hasSettings } from '@tgcs/core/joystick/functions.ts'
import { channelFunction } from '@tgcs/core/setup/channels.ts'
import type { Firmware } from '@tgcs/core/state/context.ts'
import { getModesList } from '@tgcs/core/state/modes.ts'
import { Button } from '../components/Button.tsx'
import { Checkbox } from '../components/Checkbox.tsx'
import { cx } from '../components/cx.ts'
import { EmptyState } from '../components/EmptyState.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { Select, type Option } from '../components/Select.tsx'
import { useMeta } from '../params/index.ts'
import { About, isRover, SetupPage, Table, Tr, useOptionName } from '../setup/pages/mandatory/parts.tsx'
import { readParam, useParams, useSelectedVehicle } from '../stores/index.ts'
import { useJoystick, useJoystickLive } from '../stores/joystick.ts'
import { editButton } from './ButtonDialog.tsx'
import { axisOptions, hatName, manualName } from './names.ts'
import { change, choose, chooseType, configStore, exportAll, followVehicle, importAll, previewWith, save, setRate, toggleEnabled, watchJoystick } from './session.ts'

/** TP shows 16; 17 and 18 were never to be had. */
const SHOWN = 16
const MOUNT_MODES = ['MNT1_DEFLT_MODE', 'MNT_DEFLT_MODE', 'MNT_MODE']
const value = (name: string) => readParam(name)?.value

/** Watches for what is moved or pressed; the button says how it goes, and a second press of it stops. */
function Detect({ about, say, none, ms, watch, onFound }: {
  about: string; say: string; none: string; ms: number
  /** gives a function that is called with each reading, and returns what it found; `last` when the time is up */
  watch(): (r: Reading, last: boolean) => (() => void) | undefined
  onFound?: () => void
}) {
  const [now, setNow] = useState<'idle' | 'watching' | 'none'>('idle')
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const idleIn = (time: number) => {
    const t = setTimeout(() => setNow('idle'), time)
    stop.current = () => clearTimeout(t)
  }
  const start = () => {
    stop.current?.()
    if (now === 'watching') return setNow('idle')
    const see = watch()
    let found = false
    const look = (last: boolean) => {
      const r = useJoystickLive.getState().reading
      const take = r && !found ? see(r, last) : undefined
      if (take) {
        found = true
        take()
        onFound?.()
      }
      if (found || last) {
        off()
        setNow(found ? 'idle' : 'none')
        if (!found) idleIn(2000)
      }
    }
    const unsubscribe = useJoystickLive.subscribe(() => look(false))
    const end = setTimeout(() => look(true), ms)
    const off = () => {
      unsubscribe()
      clearTimeout(end)
    }
    stop.current = off
    setNow('watching')
  }
  const plugged = useJoystick((s) => s.axes.length > 0)
  return <Button size="small" className="nowrap" aria-label={about} variant={now === 'watching' ? 'accent' : 'default'} disabled={!plugged} onClick={start}>{now === 'watching' ? say : now === 'none' ? none : 'Detect'}</Button>
}

/** TP's BarCell: how far a value is in its range, in the accent, with the value written on it. */
function Bar({ label, value, min, max, text }: { label: string; value: number; min: number; max: number; text: string }) {
  const share = Math.max(0, Math.min(1, (value - min) / (max - min)))
  return <span className="vb" role="meter" aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text || 'None'}><i style={{ width: `${share * 100}%` }} /><b>{text}</b></span>
}

const setChannel = (n: number, c: Partial<JoyChannel>) => change((old) => ({ ...old, channels: old.channels.map((ch, i) => (i === n ? { ...ch, ...c } : ch)) }))
const setButton = (slot: number, b: Partial<JoyButton>) => change((old) => ({ ...old, buttons: old.buttons.map((x, i) => (i === slot ? { ...x, ...b } : x)) }))

function Out({ n, manual }: { n: number; manual: boolean }) {
  const v = useJoystickLive((s) => s.channels[n - 1])
  const known = v !== null && v !== undefined, min = manual ? -1000 : 800, max = manual ? 1000 : 2200
  return <Bar label={`Channel ${n} output`} value={known ? v : min} min={min} max={max} text={known ? `${Math.round(v)}` : ''} />
}

function Channels() {
  const { config, axes, manual } = useJoystick()
  const optionName = useOptionName(), rover = isRover(useSelectedVehicle()?.firmware), params = useParams()
  const options = useMemo(() => axisOptions(axes), [axes])
  const detect = (n: number) => (
    <Detect about={`Detect the axis of channel ${n}`} say="Move it" none="None" ms={3000} watch={() => {
      const travel = new Map<Axis, { min: number; max: number }>()
      return (r, last) => {
        const see = (a: Axis, v: number) => {
          const t = travel.get(a)
          travel.set(a, { min: Math.min(v, t?.min ?? v), max: Math.max(v, t?.max ?? v) })
        }
        for (const [a, v] of Object.entries(r.axes)) see(a as Axis, v)
        // a hat is at rest, or all the way
        const on = (from: number, to: number) => r.hat >= 0 && (r.hat % 180 > from && r.hat % 180 < to)
        see('Hatlr2', on(0, 180) ? 65535 : 0)
        see('Hatud1', r.hat >= 0 && r.hat % 180 !== 90 ? 65535 : 0)
        const axis = mostMovedAxis(travel, 16000)
        return last && axis !== 'None' ? () => setChannel(n, { axis }) : undefined
      }
    }} />
  )
  return (
    <Table label="Channels" columns="minmax(78px,1fr) 170px 100px 68px 48px" heads={['Channel', 'Axis', 'Output', 'Expo', 'Reverse']} least={536}>
      {Array.from({ length: SHOWN }, (_, i) => {
        const n = i + 1, c = config.channels[n]!, set = c.axis !== 'None', name = manual ? manualName(n) : channelFunction(params, n, rover, optionName)
        return (
          <Tr key={n} label={`Channel ${n}`} off={!set} cells={[
            <><span className="no">{n}</span><span className="el">{name}</span></>,
            <><Select label={`Channel ${n} axis`} small value={c.axis} options={options} style={{ flex: 1, minWidth: 0 }} onChange={(axis: Axis) => setChannel(n, { axis })} />{detect(n)}</>,
            set && <Out n={n} manual={manual} />,
            set && <NumberField aria-label={`Channel ${n} expo`} small value={c.expo} min={-100} max={100} step={5} unit="%" width="100%" data-tip="Softens the channel around its middle. Below 0 it is the other way: quick there, and softer at the ends." onChange={(expo) => setChannel(n, { expo })} />,
            set && <Checkbox label={`Channel ${n} reverse`} checked={c.reverse} onChange={(reverse) => setChannel(n, { reverse })} />,
          ]} />
        )
      })}
    </Table>
  )
}

const FUNCTIONS: readonly Option<ButtonFunction>[] = functionInfo.map((f) => ({ value: f.function, label: f.name, group: f.group }))
function Buttons() {
  const { config, type, connected, axes } = useJoystick()
  const count = useJoystickLive((s) => s.reading?.buttons.length ?? 0)
  const held = useJoystickLive((s) => s.reading?.buttons.flatMap((b, i) => (b ? [i] : [])).join() ?? '').split(',').filter(Boolean).map(Number)
  const firmware = useSelectedVehicle()?.firmware, meta = useMeta()
  const mounts: Option<number>[] = useMemo(() => {
    const listed = MOUNT_MODES.map((n) => meta(n)?.values?.all).find((v) => v !== undefined)
    // MAV_MOUNT_MODE of common.xml, where the vehicle's parameters don't tell
    return listed?.map((v) => ({ value: v.value, label: v.name, hint: v.value })) ?? ['Retracted', 'Neutral', 'MAVLink Targeting', 'RC Targeting', 'GPS Point'].map((label, value) => ({ value, label, hint: value }))
  }, [meta])
  const modes = getModesList((firmware as Firmware | undefined) ?? (type || 'ArduCopter2'))?.map((m) => m.name) ?? []
  const used = config.buttons.reduce((last, b, i) => (b.buttonno >= 0 ? i + 1 : last), 0)
  // TP LeastButtonRows: at least as many as the channels beside them
  const rows = Math.max(used, Math.min(count, Math.max(SHOWN, used + 1)))
  if (rows === 0) return <div className="card"><EmptyState title="Buttons">{connected && axes.length > 0 ? 'This joystick has no buttons.' : 'Its buttons show here once the joystick is found.'}</EmptyState></div>
  const numbers: Option<number>[] = [{ value: -1, label: 'None' }, ...Array.from({ length: Math.max(count, ...config.buttons.map((b) => b.buttonno + 1)) }, (_, i) => ({ value: i, label: `${i}` }))]
  const edit = async (slot: number, b: JoyButton) => {
    const next = await editButton(b, { modes, mounts })
    if (next) setButton(slot, next)
  }
  return (
    <Table label="Buttons" columns="140px minmax(140px,1.5fr) minmax(80px,1fr)" heads={['Button', 'Function', '']} least={408}>
      {config.buttons.slice(0, rows).map((b, slot) => {
        const set = b.buttonno >= 0
        return (
          <Tr key={slot} label={`Button row ${slot + 1}`} now={set && held.includes(b.buttonno)} cells={[
            <><Select label={`Row ${slot + 1} button`} small value={b.buttonno} options={numbers} style={{ flex: 1, minWidth: 0 }} onChange={(buttonno: number) => setButton(slot, buttonno < 0 ? noButton : { buttonno })} />
            <Detect about={`Detect the button of row ${slot + 1}`} say="Press it" none="None" ms={10_000} watch={() => {
              let before = useJoystickLive.getState().reading?.buttons
              return (r) => {
                // one held from the start counts once it was let go
                const n = before ? r.buttons.findIndex((on, i) => on && !before![i]) : -1
                before = r.buttons
                return n >= 0 ? () => setButton(slot, { buttonno: n }) : undefined
              }
            }} /></>,
            set && <Select label={`Row ${slot + 1} function`} small value={b.function} options={FUNCTIONS} width="100%" onChange={(f: ButtonFunction) => setButton(slot, { ...noButton, buttonno: b.buttonno, function: f })} />,
            // what it is set to, which opens its settings
            set && hasSettings(b.function) && <Button size="small" className="set" aria-label={`Row ${slot + 1} settings`} tip="Change what it is set to" onClick={() => void edit(slot, b)}>{describeButton(b, (n) => mounts.find((m) => m.value === n)?.label)}</Button>,
          ]} />
        )
      })}
    </Table>
  )
}

/** TP's Raw values: each input of the joystick where it is now. Nothing to show till it is found; found and not read yet, how to have it read. */
function Reads() {
  const axes = useJoystick((s) => s.axes), reading = useJoystickLive((s) => s.reading)
  const silent = useJoystick((s) => s.silent.includes(s.chosen))
  if (!reading && !silent) return null
  return (
    <section className="card col g8 reads" aria-label="Raw values">
      <h3 className="ct">Raw values</h3>
      {!reading && <About>Press any button on it</About>}
      {reading && axes.map(({ axis, name }) => {
        if (axis === 'Hatud1') return <div className="rv" key={axis}><span className="el">{name}</span><span className="hat">{hatName(reading.hat)}</span></div>
        const v = reading.axes[axis] ?? 0
        return <div className="rv" key={axis}><span className="el" data-tip={name}>{name}</span><Bar label={name} value={v} min={0} max={65535} text={`${Math.round((v / 65535) * 100)}%`} /></div>
      })}
      {reading && reading.buttons.length > 0 && <>
        <span className="rv">{reading.buttons.length} buttons</span>
        <div className="lamps" role="img" aria-label={`${reading.buttons.length} buttons, pressed: ${reading.buttons.flatMap((on, i) => (on ? [i] : [])).join(', ') || 'none'}`}>
          {reading.buttons.map((on, i) => <i key={i} className={on ? 'on' : ''}>{i}</i>)}
        </div>
      </>}
    </section>
  )
}

/** In a window of its own, which has the title (TP JoystickSetup.Window, HideTitle). */
const ownWindow = typeof location !== 'undefined' && new URLSearchParams(location.search).get('view') === 'window:joystick'

/**
 * TP JoystickSetup.Layout.cs BuildPage: on one line the joystick, Enable, which settings of it, Import, Export and Save, and at
 * the right how it is sent; under it, side by side, what the joystick reads, the channels with the axis each takes, and its buttons.
 */
export default function JoystickPage() {
  const s = useJoystick()
  const vehicle = useSelectedVehicle()
  useEffect(watchJoystick, [])
  useEffect(() => {
    previewWith(value)
    void followVehicle(vehicle ? configTypeFor(vehicle.firmware) : undefined)
  }, [vehicle?.key, vehicle?.firmware])
  const found = s.devices.includes(s.chosen)
  // an autopilot of a copter or a rover mixes nothing that elevons could be
  const elevons = s.elevons || !(s.type === 'ArduCopter2' || s.type === 'ArduRover')
  const hint = (d: string) => (!s.devices.includes(d) ? { hint: 'not plugged in' } : s.silent.includes(d) ? { hint: 'press a button on it' } : {})
  const page = (
    <div className={cx('joy col g12', ownWindow && 'own')}>
      <section className="card which" aria-label="Which joystick">
        <Select label="Joystick" value={s.chosen || undefined} placeholder="No joystick found" options={[...s.devices, ...(found || !s.chosen ? [] : [s.chosen])].map((d) => ({ value: d, label: d, ...hint(d) }))} width={260} disabled={s.enabled} onChange={(d: string) => void choose(d)} />
        <Button variant="primary" onClick={() => void toggleEnabled()} disabled={!s.enabled && !found}>{s.enabled ? 'Disable' : 'Enable'}</Button>
        <label><span className="lab">Settings for</span>
          <Select label="Settings for" value={s.type} options={configTypes.map((t) => ({ value: t, label: configTypeName(t), ...(!configSaved(configStore, t, s.chosen) && { hint: 'None saved yet' }) }))} width={150} disabled={s.enabled || vehicle !== undefined}
            onChange={(t) => void chooseType(t)} />
        </label>
        <Button onClick={() => void importAll()} disabled={s.enabled} tip="Takes the settings of every joystick from a file that was exported">Import</Button>
        <Button onClick={() => void exportAll()} tip="Puts the settings of every joystick in one file, to keep or to use on another computer">Export</Button>
        <Button variant={s.dirty ? 'primary' : 'default'} aria-pressed={s.dirty} onClick={save} tip="Keeps these as this joystick's for this type of vehicle">Save</Button>
        <span className="grow" />
        {elevons && <Checkbox checked={s.elevons} tip="For a flying wing whose autopilot doesn't mix its elevons: channels 1 and 2 are each sent as the two axes put together" onChange={(v) => change({ elevons: v })}>Elevons</Checkbox>}
        <Checkbox checked={s.manual} tip="Sends channels 1 to 4 as how far each stick is, which is how ArduSub is driven, in place of the transmitter's channels" onChange={(v) => change({ manual: v })}>Manual</Checkbox>
        <label><span className="lab">Send rate</span><NumberField aria-label="Send rate" value={s.rate} min={MIN_RATE} max={MAX_RATE} step={5} unit="Hz" width={96} data-tip="How often it is read and sent to the vehicle" onChange={setRate} /></label>
      </section>
      <div className="maps"><Reads /><Channels /><Buttons /></div>
    </div>
  )
  return ownWindow ? page : <SetupPage title="Joystick">{page}</SetupPage>
}
