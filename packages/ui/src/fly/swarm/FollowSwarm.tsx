import './swarm.css'
import { useState } from 'react'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { waypointDefaults, type WaypointOptions } from '@tgcs/core/swarm/waypoint-leader.ts'
import { Button, Checkbox, confirm, EmptyState, Labeled, NumberField, showError, showMessage } from '../../components/index.ts'
import { link, useField } from '../../stores/index.ts'
import { each, flying, nameWithId } from './commands.ts'
import { Commands, Ended, Person, useSwarmList, VehicleSelect } from './parts.tsx'
import { startSwarm, stopSwarm, useStopOnClose, useSwarmRun } from './run.ts'

const HOW_TO = `1. Connect all the vehicles, on one link or several.
2. Set the ground master: the vehicle the person on the ground carries.
3. Set the air master: the first one in the air.
4. Write the path to the air master, as a mission.
5. Set the separation and the lead.
6. Wait for a GPS lock on all of them, and calibrate them.
7. Have the ground master wait on the path.
8. Press Start.`
const fields: [keyof WaypointOptions, string, string, number, number, number][] = [
  ['separation', 'Line Separation', 'm', 1, 200, 1], ['lead', 'Lead', 'm', 0, 500, 1], ['offPath', 'User Offline trig', 'm', 1, 1000, 1],
  ['takeoffSeparation', 'Altitude separation', 'm', 0, 50, 0.5], ['accel', 'WPNAV_ACCEL', 'm/s/s', 0.5, 5, 0.1],
]
/** Copters that fly a mission ahead of somebody on the ground. TP Swarm/WaypointLeader/WPControl.cs. */
export default function FollowSwarm() {
  const list = useSwarmList().filter((v) => v.firmware !== 'ArduPlane')
  const [groundKey, setGround] = useState<string>()
  const [airKey, setAir] = useState<string>()
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const [options, setOptions] = useState(waypointDefaults)
  const running = useSwarmRun((s) => s.kind)
  useStopOnClose('waypoint')
  if (list.length < 2) return <EmptyState icon="fly" title="Follow Swarm">Connect to two copters or more, on one link or several.</EmptyState>
  const ground = list.find((v) => v.key === groundKey), air = list.find((v) => v.key === airKey)
  const others = list.filter((v) => v !== ground && v !== air && !out.has(v.key))
  const up = [...(air ? [air] : []), ...others]
  const change = (o: WaypointOptions) => {
    setOptions(o)
    if (running === 'waypoint') link.call('swarm.change', { options: o }).catch((e: unknown) => showError('Follow Swarm', e))
  }
  const phase = (to: 'idle' | 'RTH' | 'LandAlt') => link.call('swarm.change', { phase: to }).catch((e: unknown) => showError('Follow Swarm', e))
  const start = async () => {
    if (!ground || !air) return
    if (flying(up).length && !(await confirm({ title: 'Follow Swarm', text: 'There appears to be a drone in the air at the moment. Are you sure you want to continue?', action: 'Continue', danger: true }))) return
    if (!(await confirm({ title: 'Follow Swarm', text: `${up.map(nameWithId).join(', ')} will be put in Guided, armed, and take off by themselves.\nRTL_ALT (or RTL_ALT_M) is set to 0 and WPNAV_ACCEL (or WP_ACC) to 1 m/s/s on each; they are not put back.`, action: 'Start', danger: true }))) return
    void startSwarm({ kind: 'waypoint', ground: ground.key, air: air.key, others: others.map((v) => v.key), options })
  }
  const navGuided = () => each(up, 'NAV guided', [(v) => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.GUIDED_ENABLE, params: [1], requireAck: true })])
  return (
    <div className="swarm-window">
      <div className="col g12" style={{ flex: 1, minWidth: 0 }}>
        <div className="fx g12">
          <Labeled label="Ground master"><VehicleSelect label="Ground master" value={groundKey} list={list.filter((v) => v !== air)} onChange={setGround} disabled={running !== undefined} /></Labeled>
          <Labeled label="Air master"><VehicleSelect label="Air master" value={airKey} list={list.filter((v) => v !== ground)} onChange={setAir} disabled={running !== undefined} /></Labeled>
        </div>
        <div className="swarm-people">
          {list.map((v) => {
            const role = v === ground ? 'Ground master' : v === air ? 'Air master' : undefined
            return <Person key={v.key} vehicle={v} {...(role ? { role } : {})}>{!role && <Checkbox small checked={!out.has(v.key)} disabled={running !== undefined} label={`${nameWithId(v)} takes part`} onChange={(on) => setOut(new Set(on ? [...out].filter((k) => k !== v.key) : [...out, v.key]))} />}</Person>
          })}
        </div>
        <Heights vehicles={up.map((v) => v.key)} />
        <Ended />
      </div>
      <div className="swarm-side" style={{ width: 300 }}>
        {fields.map(([name, text, unit, min, max, step]) => (
          <div key={name} className="fx g8 s13"><span className="grow">{text}</span><NumberField aria-label={text} small value={options[name] as number} min={min} max={max} step={step} decimals={1} unit={unit} width={120} onChange={(n) => change({ ...options, [name]: n })} /></div>
        ))}
        <Checkbox checked={options.v} onChange={(v) => change({ ...options, v })}>V</Checkbox>
        <Checkbox checked={options.altInterleave} onChange={(altInterleave) => change({ ...options, altInterleave })}>Alt Interleave</Checkbox>
        <div className="fx g8" style={{ flexWrap: 'wrap' }}>
          {running === 'waypoint' ? <Button variant="danger" onClick={stopSwarm}>Stop</Button> : <Button variant="primary" disabled={running !== undefined || !ground || !air} {...(!ground || !air ? { tip: 'Choose the ground master and the air master first' } : {})} onClick={() => void start()}>Start</Button>}
          <Button onClick={() => void showMessage('How to Use', HOW_TO)}>How to Use</Button>
        </div>
        <div className="fx g8" style={{ flexWrap: 'wrap' }}>
          <Button size="small" disabled={running !== 'waypoint'} tip="Fly the rest of the path, and land" onClick={() => void phase('RTH')}>Return along the path</Button>
          <Button size="small" disabled={running !== 'waypoint'} tip="Begin again with taking off" onClick={() => void phase('idle')}>Reset Mode</Button>
          <Button size="small" variant="danger-text" disabled={running !== 'waypoint'} onClick={() => void confirm({ title: 'RTL', text: 'Abandon the mission? They spread out in height where they are, and return to land.', action: 'RTL', danger: true }).then((yes) => (yes ? phase('LandAlt') : undefined))}>RTL (abandon mission)</Button>
        </div>
        <Commands followers={up} all={up} height={5} land={false} />
        <div><Button size="small" disabled={!up.length} onClick={() => void navGuided()}>NAV guided</Button></div>
      </div>
    </div>
  )
}
/** The path's height, and the height of each above it as far along as it is. */
function Heights({ vehicles }: { vehicles: string[] }) {
  const path = useSwarmRun((s) => s.status?.path)
  if (!path || path.alt.length < 2) return <p className="s12 t3">The path's heights are drawn here while it flies.</p>
  const low = Math.min(...path.alt, 0), high = Math.max(...path.alt) + 5
  const at = (i: number, alt: number) => `${((i / (path.alt.length - 1)) * 100).toFixed(2)},${(60 - ((alt - low) / (high - low)) * 56).toFixed(2)}`
  const every = Math.max(1, Math.floor(path.alt.length / 400))
  return (
    <figure className="col g8" style={{ margin: 0 }}>
      <svg viewBox="0 0 100 62" preserveAspectRatio="none" style={{ height: 120, width: '100%', background: 'var(--p2)', borderRadius: 7 }} role="img" aria-label={`Altitude along ${path.alt.length} m of path, up to ${(high - 5).toFixed(0)} m`}>
        <polyline points={path.alt.flatMap((a, i) => (i % every === 0 ? [at(i, a)] : [])).join(' ')} fill="none" stroke="var(--cy)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="fx g12 s12 t2">Altitude, {low.toFixed(0)} to {(high - 5).toFixed(0)} m, over a distance of {path.alt.length} m {vehicles.map((k) => <Height key={k} vehicle={k} />)}</figcaption>
    </figure>
  )
}
const Height = ({ vehicle }: { vehicle: string }) => <span className="n">{useField('alt', 0, vehicle).toFixed(1)} m</span>
