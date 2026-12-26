/** TP ConfigBatteryMonitoring.cs, BatteryCard.cs. */
import { useRef, useState } from 'react'
import {
  batteriesOf, batteryNames, calibrated, currentText, hasAmps, hasModule, isDroneCan, isOn, isUnknownCurrent, missesSettings, moduleOf, needsReboot, portOf, powerModules, powerPorts, readsCurrent, readsVoltage, remainingText,
  sendsItself, setMonitor, startNames,
} from '@tgcs/core/setup/battery.ts'
import { Button, Card, Checkbox, confirm, NumberField, Select, showError, type Option } from '../../../components/index.ts'
import { ParamNumber, useMeta, writeParam } from '../../../params/index.ts'
import { link, readField, useField, useParams, useSelectedKey, useSetting, writeSetting, readSetting } from '../../../stores/index.ts'
import { About, ParamRow, reboot, Setting, SetupPage, useArmed, writeAll } from './parts.tsx'

/** By vehicle: what it started with, as first seen here. What differs now waits for a reboot. */
const started = new Map<string, Map<string, number>>()
link.on('rebooted', ({ key }) => started.delete(key))

export default function Battery() {
  const key = useSelectedKey() ?? '', params = useParams()
  const [rebooting, setRebooting] = useState(false)
  let was = started.get(key)
  if (!was && params.size > 0) started.set(key, (was = new Map()))
  for (const n of startNames(params)) if (was && !was.has(n)) was.set(n, params.get(n)!.value)
  const restart = async () => {
    if (!(await confirm({ title: 'Reboot', text: 'Are you sure you want to reboot the autopilot?', action: 'Reboot' })) || !(await reboot(key))) return
    started.delete(key)
    setRebooting(true)
    // an autopilot has gone down by then, so one that is heard is back; its parameters are those of the monitor it started with
    await new Promise((r) => setTimeout(r, 6000))
    try { await link.call('params.refresh', { vehicle: key }) } catch (e) { void showError('Error receiving parameters', e) }
    setRebooting(false)
  }
  const list = batteriesOf(params)
  return (
    <SetupPage title="Battery Monitor">
      {list.length === 0 ? <About>This vehicle has no battery monitors.</About> : <div className="cards" style={{ '--least': '400px' } as React.CSSProperties}>
        {list.map((n) => <BatteryCard key={`${key}${n}`} n={n} waits={!rebooting && needsReboot(params, n, was ?? new Map())} rebooting={rebooting} onReboot={() => void restart()} />)}
      </div>}
      <Alert />
    </SetupPage>
  )
}

function BatteryCard({ n, waits, rebooting, onReboot }: { n: number; waits: boolean; rebooting: boolean; onReboot(): void }) {
  const params = useParams(), meta = useMeta(), armed = useArmed()
  const at = n === 1 ? '' : `${n}`
  const voltage = useField(`battery_voltage${at}`, 0), current = useField(`current${at}`, 0), left = useField(`battery_remaining${at}`, 0), used = useField(`battery_usedmah${at}`, 0)
  const unknown = useRef(false)
  unknown.current = isUnknownCurrent(current, unknown.current)
  const names = batteryNames(params, n)
  const of = (name?: string) => (name ? params.get(name)?.value ?? 0 : 0)
  const monitor = Math.round(of(names.monitor)), on = isOn(params, n), v = readsVoltage(monitor), c = readsCurrent(monitor)
  const kinds = meta(names.monitor)?.values?.all.map((o) => ({ value: o.value, label: o.name, hint: o.value })) ?? []
  const pins = (name: string): Option<number>[] => {
    const all = meta(name)?.values?.all.map((o) => (o.value < 0 ? { value: o.value, label: o.name } : { value: o.value, label: `${o.value}`, hint: o.name })) ?? []
    const now = Math.round(of(name))
    return all.some((o) => o.value === now) ? all : [...all, { value: now, label: `${now}` }]
  }
  const pin = (title: string, name: string | undefined, when: boolean) => name && when && (
    <Setting name={title} indent={n === 1}>
      <Select label={`Battery ${n} ${title}`} value={Math.round(of(name))} width={130} options={pins(name)} onChange={(x) => void writeParam(name, x)} />
      <NumberField aria-label={`Battery ${n} ${title}, another`} value={Math.round(of(name))} min={-1} max={127} decimals={0} width={64} onChange={(x) => void writeParam(name, x)} />
    </Setting>
  )
  const digital = on && !v && !c && started.get(useSelectedKey() ?? '')?.get(names.monitor) === monitor
  return (
    <Card title={`Battery ${n}`} aria-label={`Battery ${n}`}>
      {on && <div className="fx g24 wrap" style={{ padding: '2px 0 6px' }}>
        <Reading name="Voltage" value={voltage.toFixed(2)} unit="V" /><Reading name="Current" value={currentText(current, unknown.current)} unit="A" /><Reading name="Remaining" value={remainingText(left, used)} unit="%" />
      </div>}
      <Setting name="Monitor" hint={sendsItself(monitor) ? 'It sends what it measures: if the voltage is off, calibrate the monitor itself' : undefined}>
        <Select label={`Battery ${n} monitor`} value={monitor} options={kinds.some((k) => k.value === monitor) ? kinds : [...kinds, { value: monitor, label: `${monitor}`, hint: monitor }]} width={230} onChange={(x) => void writeAll(setMonitor(params, n, x))} />
      </Setting>
      {(waits || rebooting) && on && <Setting name="Reboot the autopilot to use this" hint={missesSettings(params, n) ? 'Its other settings show then' : undefined}>
        <Button variant="primary" busy={rebooting} disabled={armed} tip={armed ? 'Disarm the vehicle first' : undefined} onClick={onReboot}>{rebooting ? 'Rebooting' : 'Reboot'}</Button>
      </Setting>}
      {names.divider && names.amps && hasModule(monitor) && <Setting name="Sensor">
        <Select label={`Battery ${n} sensor`} width={230} value={moduleOf(of(names.divider), of(names.amps))} options={powerModules.map((m, value) => ({ value, label: m.name }))}
          onChange={(i) => { if (i > 0) void writeAll([{ name: names.amps!, value: powerModules[i]!.amps }, { name: names.divider!, value: powerModules[i]!.divider }]) }} />
      </Setting>}
      {n === 1 && names.voltagePin && names.currentPin && (v || c) && <Setting name="HW Ver">
        <Select label="Autopilot" width={230} value={portOf(of(names.voltagePin), of(names.currentPin), monitor)} options={[{ value: -1, label: 'Other' }, ...powerPorts.map((p, value) => ({ value, label: p.name }))]}
          onChange={(i) => { if (i >= 0) void writeAll([{ name: names.voltagePin!, value: powerPorts[i]!.voltage }, { name: names.currentPin!, value: powerPorts[i]!.current }]) }} />
      </Setting>}
      {pin('Voltage pin', names.voltagePin, v)}
      {pin('Current pin', names.currentPin, c)}
      {digital && <>
        <ParamRow title="I2C bus" of={names.bus ?? ''} min={0} max={3} decimals={0} /><ParamRow title="I2C address" of={names.address ?? ''} min={0} max={127} decimals={0} />
        <ParamRow title="Highest current it measures" of={names.maxAmps ?? ''} unit="A" min={0} max={1000} decimals={1} /><ParamRow title="Shunt resistor" of={names.shunt ?? ''} unit="Ω" min={0} max={1} step={0.0001} decimals={6} />
      </>}
      {on && names.capacity && <Setting name="Capacity"><ParamNumber name={names.capacity} label={`Battery ${n} capacity`} unit="mAh" min={0} max={10_000_000} step={50} decimals={0} width={120} /></Setting>}
      {names.divider && v && <><Measured n={n} what="voltage" unit="V" reading={`battery_voltage${at}`} factor={names.divider} unknown={false} /><Factor title="Voltage divider (Calced)" name={names.divider} /></>}
      {names.amps && hasAmps(monitor) && <><Measured n={n} what="current" unit="A" reading={`current${at}`} factor={names.amps} unknown={unknown.current} /><Factor title="Amperes per volt" name={names.amps} unit="A/V" /></>}
      {names.multiplier && isDroneCan(monitor) && <><Measured n={n} what="current" unit="A" reading={`current${at}`} factor={names.multiplier} unknown={unknown.current} /><Factor title="Current multiplier" name={names.multiplier} /></>}
    </Card>
  )
}
const Reading = ({ name, value, unit }: { name: string; value: string; unit: string }) => <div className="col g2"><span className="cap">{name}</span><span className="big">{value} <small className="t2" style={{ fontSize: 13 }}>{value === '–' ? '' : unit}</small></span></div>
const Factor = ({ title, name, unit }: { title: string; name: string; unit?: string }) => <Setting name={title} indent><ParamNumber name={name} label={title} min={-10_000} max={10_000} step={0.1} decimals={6} width={130} {...(unit && { unit })} /></Setting>

/** The factor is set by what a meter reads, and not twice by the same reading: it is by the factor there was. */
function Measured({ n, what, unit, reading, factor, unknown }: { n: number; what: 'voltage' | 'current'; unit: string; reading: string; factor: string; unknown: boolean }) {
  const now = useField(reading, 0), params = useParams()
  const [measured, setMeasured] = useState<number>(), [used, setUsed] = useState<number>(), [hint, setHint] = useState<string>()
  const how = what === 'voltage' ? "Measure the battery's voltage with a multimeter and enter it" : 'Measure the current with a clamp meter while the battery is under load, and enter it'
  const reads = Math.abs(now) > 0 && !unknown
  const calibrate = async () => {
    if (!measured || measured <= 0) return setHint(`${how} first`)
    const by = readField(reading) ?? 0, was = params.get(factor)!.value
    if (by === 0) return
    setUsed(by)
    const ok = await writeParam(factor, calibrated(was, measured, by))
    setHint(ok ? 'Calibrated: the reading above follows in a moment' : how)
    if (!ok) setUsed(undefined)
  }
  return (
    <Setting name={`Measured ${what}`} hint={hint ?? how}>
      <NumberField aria-label={`Battery ${n} measured ${what}`} value={measured} min={0} max={10_000} decimals={2} width={100} unit={unit} onChange={setMeasured} />
      <Button disabled={!reads || now === used} tip={reads ? undefined : what === 'voltage' ? 'Plug the battery in first' : 'No current is flowing'} onClick={() => void calibrate()}>Calibrate</Button>
    </Setting>
  )
}
/** Whether this computer says when battery 1 is low; what it says is under speech in the Planner settings. */
function Alert() {
  const [battery, setBattery] = useSetting('speechbatteryenabled', false), [speech] = useSetting('speechenable', false)
  const [volt, setVolt] = useSetting('speechbatteryvolt', 9.6), [percent, setPercent] = useSetting('speechbatterypercent', 20)
  const on = battery && speech
  return (
    <div className="fx g10 wrap" style={{ minHeight: 34 }}>
      <Checkbox checked={on} tip="This computer says when battery 1 is low, every 30 seconds while it is" onChange={(x) => {
        setBattery(x)
        if (!x) return
        // nothing is said with speech off
        writeSetting('speechenable', true)
        for (const [k, usual] of [['speechbattery', 'WARNING, Battery at {batv} Volt, {batp} percent'], ['speechbatteryvolt', 9.6], ['speechbatterypercent', 20]] as const) if (readSetting<string>(k, '') === '') writeSetting(k, usual)
      }}>Low battery alert</Checkbox>
      {on && <><NumberField aria-label="Alert below this voltage" value={volt} min={0} max={1000} step={0.1} decimals={1} unit="V" width={96} onChange={setVolt} /><NumberField aria-label="Or with less than this left" value={percent} min={0} max={1000} decimals={0} unit="%" width={96} onChange={setPercent} /></>}
    </div>
  )
}
