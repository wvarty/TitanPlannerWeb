import './swarm.css'
import { useState } from 'react'
import { Button, Checkbox, EmptyState, Labeled, NumberField, showError } from '../../components/index.ts'
import { link, useSetting } from '../../stores/index.ts'
import { nameWithId } from './commands.ts'
import { Commands, Ended, Person, useSwarmList, VehicleSelect } from './parts.tsx'
import { startSwarm, stopSwarm, useStopOnClose, useSwarmRun } from './run.ts'

/** Vehicles that go where the leader went, one behind the other. TP Swarm/FollowPathControl.cs. */
export default function FollowLeader() {
  const list = useSwarmList()
  const [chosen, setChosen] = useState<string>()
  const [out, setOut] = useState<ReadonlySet<string>>(new Set())
  const [gap, setGap] = useSetting('swarm_follow_distance', 10)
  const running = useSwarmRun((s) => s.kind)
  useStopOnClose('path')
  const leader = list.find((v) => v.key === chosen) ?? list[0]
  if (!leader || list.length < 2) return <EmptyState icon="fly" title="Follow the Leader">Connect to two vehicles or more, on one link or several.</EmptyState>
  const followers = list.filter((v) => v !== leader && !out.has(v.key))
  return (
    <div className="swarm-side" style={{ width: '100%' }}>
      <div className="fx g12">
        <Labeled label="Leader"><VehicleSelect label="Leader" value={leader.key} list={list} onChange={setChosen} disabled={running !== undefined} /></Labeled>
        <Labeled label="Distance between them"><NumberField aria-label="Distance between them" value={gap} min={1} max={1000} step={1} decimals={0} unit="m" width={130} onChange={(n) => {
          setGap(n)
          if (running === 'path') link.call('swarm.change', { gap: n }).catch((e: unknown) => showError('Follow the Leader', e))
        }} /></Labeled>
      </div>
      <div className="swarm-people">
        <Person vehicle={leader} role="Leader" />
        {list.filter((v) => v !== leader).map((v) => (
          <Person key={v.key} vehicle={v}><Checkbox small checked={!out.has(v.key)} disabled={running !== undefined} label={`${nameWithId(v)} takes part`} onChange={(on) => setOut(new Set(on ? [...out].filter((k) => k !== v.key) : [...out, v.key]))} /></Person>
        ))}
      </div>
      <Commands followers={followers} all={[leader, ...followers]} height={5} />
      <p className="s12 t2">Start puts those that follow in Guided. One whose pilot takes it out of Guided is left alone.</p>
      <div className="fx g8">{running === 'path' ? <Button variant="danger" onClick={stopSwarm}>Stop</Button> : <Button variant="primary" disabled={running !== undefined || followers.length === 0} onClick={() => void startSwarm({ kind: 'path', leader: leader.key, followers: followers.map((v) => v.key), gap })}>Start</Button>}</div>
      <Ended />
    </div>
  )
}
