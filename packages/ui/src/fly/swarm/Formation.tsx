import './swarm.css'
import { useState } from 'react'
import { create } from 'zustand'
import type { CraftState } from '@tpn/core/swarm/craft.ts'
import { freeOffset, offsetOf, type Offset } from '@tpn/core/swarm/formation.ts'
import { Button, Checkbox, EmptyState, Labeled, NumberField, showError } from '../../components/index.ts'
import { link, readField } from '../../stores/index.ts'
import { nameWithId } from './commands.ts'
import { Grid } from './Grid.tsx'
import { Commands, Ended, Person, useSwarmList, VehicleSelect } from './parts.tsx'
import { startSwarm, stopSwarm, useStopOnClose, useSwarmRun } from './run.ts'

/** Kept while the planner runs. */
export const useFormation = create<{ leader: string | undefined; offsets: Readonly<Record<string, Offset>>; out: ReadonlySet<string> }>(() => ({ leader: undefined, offsets: {}, out: new Set() }))
const ZERO: Offset = { x: 0, y: 0, z: 0 }
const now = (key: string) => {
  const f = (name: string) => readField(name, key) ?? 0
  return { lat: f('lat'), lng: f('lng'), alt: f('alt'), yaw: f('yaw'), home: readField<CraftState['home']>('HomeLocation', key) ?? { lat: 0, lng: 0, alt: 0 } } as CraftState
}

/** Vehicles that hold their places beside a leader. TP Swarm/FormationControl.cs. */
export default function Formation() {
  const list = useSwarmList()
  const state = useFormation()
  const [vertical, setVertical] = useState(false)
  const running = useSwarmRun((s) => s.kind)
  useStopOnClose('formation')
  const leader = list.find((v) => v.key === state.leader) ?? list[0]
  if (!leader || list.length < 2) return <EmptyState icon="fly" title="Formation">Connect to two vehicles or more, on one link or several.</EmptyState>
  // a place for each that has none
  const offsets: Record<string, Offset> = {}
  for (const v of list) if (v !== leader) offsets[v.key] = state.offsets[v.key] ?? freeOffset(Object.entries({ ...state.offsets, ...offsets }).filter(([k]) => k !== leader.key).map(([, o]) => o))
  const followers = list.filter((v) => v !== leader && !state.out.has(v.key))
  const place = (changed: Record<string, Offset>) => {
    useFormation.setState({ leader: leader.key, offsets: { ...state.offsets, ...offsets, ...changed } })
    if (running === 'formation') link.call('swarm.change', { offsets: Object.entries(changed).map(([vehicle, offset]) => ({ vehicle, offset })) }).catch((e: unknown) => showError('Formation', e))
  }
  const lead = (key: string) => {
    // everyone else keeps their place, seen from the new leader
    const base = offsets[key] ?? ZERO
    const moved = Object.fromEntries(list.filter((v) => v.key !== key).map((v) => {
      const o = offsets[v.key] ?? ZERO
      return [v.key, { x: o.x - base.x, y: o.y - base.y, z: o.z - base.z }]
    }))
    useFormation.setState({ leader: key, offsets: moved })
  }
  const updatePositions = () => {
    const from = now(leader.key)
    // TP: only those within 200 m
    place(Object.fromEntries(followers.map((v) => [v.key, offsetOf(from, now(v.key))] as const).filter(([, o]) => Math.hypot(o.x, o.y) < 200).map(([k, o]) => [k, { x: Math.round(o.x * 10) / 10, y: Math.round(o.y * 10) / 10, z: Math.round(o.z * 10) / 10 }])))
  }
  const start = () => startSwarm({ kind: 'formation', leader: leader.key, followers: followers.map((v) => ({ vehicle: v.key, offset: offsets[v.key]! })) })
  return (
    <div className="swarm-window">
      <div className="col g8" style={{ flex: 1, minWidth: 0 }}>
        <Grid label="Formation" vertical={vertical} onMove={(key, at) => place({ [key]: at })} points={[{ key: leader.key, label: String(leader.sysid), at: ZERO, fixed: true, plane: leader.firmware === 'ArduPlane' }, ...followers.map((v) => ({ key: v.key, label: String(v.sysid), at: offsets[v.key]!, plane: v.firmware === 'ArduPlane' }))]} />
        <div className="fx g12"><Checkbox checked={vertical} onChange={setVertical}>Vertical</Checkbox><span className="s12 t3">Drag a vehicle to its place. The wheel zooms, the background moves.</span></div>
        <p className="s12 yl">This is in beta, use it at your own risk.</p>
      </div>
      <div className="swarm-side">
        <Labeled label="Leader"><VehicleSelect label="Leader" value={leader.key} list={list} onChange={lead} disabled={running !== undefined} /></Labeled>
        <div className="swarm-people">
          <Person vehicle={leader} role="Leader" />
          {list.filter((v) => v !== leader).map((v) => (
            <Person key={v.key} vehicle={v}>
              <div className="fx g8" style={{ width: '100%' }}>
                <Checkbox small label={`${nameWithId(v)} takes part`} checked={!state.out.has(v.key)} disabled={running !== undefined} onChange={(on) => useFormation.setState({ out: new Set(on ? [...state.out].filter((k) => k !== v.key) : [...state.out, v.key]) })} />
                {([['x', 'Right'], ['y', 'Ahead'], ['z', 'Above']] as const).map(([axis, text]) => (
                  <NumberField key={axis} small aria-label={`${nameWithId(v)} ${text}`} start={text} width={102} decimals={1} step={1} min={-5000} max={5000} unit="m" value={offsets[v.key]![axis]} onChange={(n) => place({ [v.key]: { ...offsets[v.key]!, [axis]: n } })} />
                ))}
              </div>
            </Person>
          ))}
        </div>
        <Commands followers={followers} all={[leader, ...followers]} height={5} />
        <div className="fx g8">
          {running === 'formation' ? <Button variant="danger" onClick={stopSwarm}>Stop</Button> : <Button variant="primary" disabled={running !== undefined || followers.length === 0} onClick={() => void start()}>Start</Button>}
          <Button disabled={running !== undefined} tip="Take the places they have now, of those within 200 m of the leader" onClick={updatePositions}>Update Pos</Button>
        </div>
        <Ended />
      </div>
    </div>
  )
}
