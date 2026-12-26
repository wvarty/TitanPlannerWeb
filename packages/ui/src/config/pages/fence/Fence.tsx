import './fence.css'
import { useState, type ReactNode } from 'react'
import { isBitSet, toggleBit } from '@tgcs/core/params/choices.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { Button, Card, Checkbox, confirm, showMessage } from '../../../components/index.ts'
import { ParamBits, ParamCheck, ParamNumber, ParamSelect, useMeta, useParamValue } from '../../../params/index.ts'
import { link, useField, useItems, useParams, useSelectedKey, useUnits, type KnownItem } from '../../../stores/index.ts'

const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="fn-row"><span className="grow t2">{label}</span>{children}</div>
/** Where an altitude is counted from. @Values of FENCE_ALT_MAX_TP, AC_Fence.cpp */
const FRAMES = ['Above sea level', 'Above home', 'Above origin', 'Above terrain'].map((label, value) => ({ value, label }))
/** @Bitmask of FENCE_OPTIONS, AC_Fence.cpp, for while its documentation hasn't come. */
const OPTIONS = ['Disable mode change following fence action until fence breach is cleared', 'Allow union of inclusion areas', 'Notify on margin breaches']
const AUTO = ['No', 'From takeoff until landing', 'From takeoff, all but the lowest while landing', 'While armed'].map((label, value) => ({ value, label }))
/** What firmware from before 4.5 lists only while the fence is on. */
const BEHIND = ['FENCE_TYPE', 'FENCE_ACTION', 'FENCE_ALT_MAX', 'FENCE_ALT_MIN', 'FENCE_RADIUS', 'FENCE_MARGIN', 'FENCE_TOTAL', 'FENCE_AUTOENABLE', 'FENCE_OPTIONS', 'FENCE_ALT_MAX_TP', 'FENCE_ALT_MIN_TP']

/** Polygons and circles: a polygon comes as its corners, each with how many there are. */
function areas(items: readonly KnownItem[]): number {
  let n = 0
  for (let i = 0; i < items.length; n++) {
    const { command, p1 } = items[i]!.item
    i += command === MAV_CMD.FENCE_POLYGON_VERTEX_INCLUSION || command === MAV_CMD.FENCE_POLYGON_VERTEX_EXCLUSION ? Math.max(1, p1) : 1
  }
  return n
}

/** TP ConfigAC_Fence.cs. Each is written as it is changed. */
export default function Fence() {
  const vehicle = useSelectedKey()
  const params = useParams(), meta = useMeta(), units = useUnits()
  const type = useParamValue('FENCE_TYPE', 400)
  const options = useParamValue('FENCE_OPTIONS', 400)
  const items = useItems(1)
  const armed = useField<boolean>('armed', false)
  const [reboot, setReboot] = useState(false)
  if (!params.has('FENCE_ENABLE')) return <><h1 className="h1">GeoFence</h1><p className="t2">This vehicle's firmware has no geofence.</p></>

  const has = (name: string) => params.has(name)
  const wrote = (name: string) => () => {
    if (meta(name)?.rebootRequired) setReboot(true)
  }
  const kinds = type.value ?? 0
  const kind = (bit: number, label: string) => (
    <Checkbox checked={isBitSet(kinds, bit)} label={label} onChange={() => void type.set(toggleBit(kinds, bit, type.param!.type))} />
  )
  /** one of the fence's limits: its tick, then how much while that is on */
  const limit = (bit: number, label: string, name: string, unit: { multiplier: number; name: string }, frame?: string) => has(name) && has('FENCE_TYPE') && (
    <Row label={label}>
      {kind(bit, label)}
      {isBitSet(kinds, bit) && frame !== undefined && has(frame) && <ParamSelect name={frame} label={`${label}, counted`} options={FRAMES} width={140} onWritten={wrote(frame)} />}
      {isBitSet(kinds, bit) && <ParamNumber name={name} label={`${label}, limit`} scale={1 / unit.multiplier} unit={unit.name} step={1} width={108} onWritten={wrote(name)} />}
    </Row>
  )
  const readBehind = () => {
    for (const name of BEHIND) if (!has(name)) link.call('params.read', { vehicle: vehicle!, name }).catch(() => undefined) // one this firmware doesn't have
  }
  const total = params.get('FENCE_TOTAL')?.value
  const count = items.length > 0 ? `${areas(items)} on the vehicle` : total === 0 ? 'None on the vehicle' : 'Draw them in PLAN'
  return (
    <>
      <h1 className="h1">GeoFence</h1>
      {reboot && (
        <Card row title={undefined} style={{ maxWidth: 1000 }}>
          <span className="grow">Reboot to use the changes. The flight controller only takes them as it starts.</span>
          <Button onClick={() => void (async () => {
            if (armed) return showMessage('Reboot', 'Disarm the vehicle to reboot it.')
            if (!(await confirm({ title: 'Reboot', text: 'Reboot the flight controller?', action: 'Reboot', danger: true }))) return
            const r = await link.call('vehicle.reboot', { vehicle: vehicle!, bootloader: false }).catch((e: unknown) => ({ outcome: 'error', text: String(e) }))
            if (r.outcome === 'accepted') setReboot(false)
            else void showMessage('Error', `The Command failed to execute (${r.text || r.outcome})`)
          })()}>Reboot</Button>
        </Card>
      )}
      <div className="fn">
        <Card title="The fence">
          <Row label="Use the fence"><ParamCheck name="FENCE_ENABLE" label="Use the fence" look="switch" onWritten={(v) => v !== 0 && readBehind()} /></Row>
          {limit(0, 'No higher than', 'FENCE_ALT_MAX', units.alt, 'FENCE_ALT_MAX_TP')}
          {limit(3, 'No lower than', 'FENCE_ALT_MIN', units.alt, 'FENCE_ALT_MIN_TP')}
          {limit(1, 'No farther from home than', 'FENCE_RADIUS', units.dist)}
          {has('FENCE_TYPE') && <Row label="Areas and circles of your own">{kind(2, 'Areas and circles of your own')}<span>{count}</span></Row>}
          {has('FENCE_MARGIN') && <Row label="Stop before it by"><ParamNumber name="FENCE_MARGIN" label="Stop before it by" scale={1 / units.dist.multiplier} unit={units.dist.name} step={0.5} width={108} onWritten={wrote('FENCE_MARGIN')} /></Row>}
        </Card>
        <div className="col g6">
          <Card title="When it is crossed">
            {has('FENCE_ACTION') && <Row label="Do"><ParamSelect name="FENCE_ACTION" label="Do" width={230} onWritten={wrote('FENCE_ACTION')} /></Row>}
            {(has('RTL_ALT_M') || has('RTL_ALT')) && (
              <Row label="RTL altitude"><ParamNumber name={['RTL_ALT_M', 'RTL_ALT']} label="RTL altitude" scale={(has('RTL_ALT_M') ? 1 : 100) / units.alt.multiplier} unit={units.alt.name} step={1} width={108} /></Row>
            )}
            {has('FENCE_AUTOENABLE') && <Row label="Turn it on by itself"><ParamSelect name="FENCE_AUTOENABLE" label="Turn it on by itself" options={AUTO} width={230} onWritten={wrote('FENCE_AUTOENABLE')} /></Row>}
          </Card>
          {options.param && (
            <Card title="Options">
              {meta('FENCE_OPTIONS')?.bitmask ? <ParamBits name="FENCE_OPTIONS" onWritten={wrote('FENCE_OPTIONS')} /> : OPTIONS.map((name, bit) => (
                <Checkbox key={name} checked={isBitSet(options.value ?? 0, bit)} onChange={() => void options.set(toggleBit(options.value ?? 0, bit, options.param!.type))}>{name}</Checkbox>
              ))}
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
