import './swarm.css'
import { useEffect, useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { Button, Checkbox, confirm, EmptyState, Select } from '../../components/index.ts'
import { link, selectVehicle, useField, useLinks, useSelectedKey, useUnits, useVehicleList, vehicleName } from '../../stores/index.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import StackedOrbit from '../stacked-orbit/StackedOrbit.tsx'
import { useOrbit } from '../stacked-orbit/state.ts'
import { arm, each, flying, inSwarm, mode, nameWithId, useSaid } from './commands.ts'

/** The Swarm tab: every aircraft on every link, and commands to those ticked. TP Controls/SwarmControl.cs. */
export default function Swarm() {
  const all = useVehicleList().filter(inSwarm)
  // the same ticks as the Stacked Orbit's, as it is one list in TP
  const ticked = useOrbit((s) => s.ticked)
  const picked = all.filter((v) => ticked.has(v.key))
  const tick = (keys: readonly string[], on: boolean) => useOrbit.setState({ ticked: new Set(on ? [...ticked, ...keys] : [...ticked].filter((k) => !keys.includes(k))) })
  const [modes, setModes] = useState<string[]>([])
  const [chosen, setChosen] = useState('')
  const [busy, setBusy] = useState(false)
  const kinds = [...new Set(picked.map((v) => v.firmware))].join()
  useEffect(() => {
    let gone = false
    const of = [...new Map(picked.map((v) => [v.firmware, v.key])).values()]
    // those that every kind ticked has
    void Promise.all(of.map((vehicle) => link.call('vehicle.modes', { vehicle }).then((l) => l.map((m) => m.name), () => []))).then((lists) => {
      if (gone) return
      const [first = [], ...rest] = lists
      const same = first.filter((n) => rest.every((l) => l.some((o) => o.toUpperCase() === n.toUpperCase())))
      setModes(same)
      setChosen((c) => (same.includes(c) ? c : same.find((n) => n.toUpperCase() === 'LOITER') ?? same[0] ?? ''))
    })
    return () => { gone = true }
    // picked is a new list each time
  }, [kinds])
  const run = async (name: string, step: Parameters<typeof each>[2][number], ask?: string) => {
    if (ask && !(await confirm({ title: name, text: ask, action: name, danger: true }))) return
    setBusy(true)
    await each(picked, name, [step]).finally(() => setBusy(false))
  }
  const names = picked.map(nameWithId).join(', ')
  const none = picked.length === 0 || busy
  if (!all.length) return <EmptyState icon="fly" title="No aircraft">Connect to the aircraft of the swarm, on one link or several.</EmptyState>
  return (
    <div className="swarm">
      <div className="swarm-list">
        <table className="s13">
          <thead><tr>
            <th scope="col"><Checkbox small label="Tick all" checked={picked.length === all.length} mixed={picked.length > 0 && picked.length < all.length} onChange={(on) => tick(all.map((v) => v.key), on)} /></th>
            {['ID', 'Aircraft', 'Mode', 'Altitude', 'Params', 'Last command'].map((h) => <th scope="col" key={h}>{h}</th>)}
          </tr></thead>
          <tbody>{all.map((v) => <Row key={v.key} vehicle={v} ticked={ticked.has(v.key)} onTick={(on) => tick([v.key], on)} />)}</tbody>
        </table>
        <section className="swarm-orbit" aria-label="Stacked Orbit"><h2 className="b s14">Stacked Orbit</h2><StackedOrbit /></section>
      </div>
      <div className="swarm-bar">
        <Select label="Mode" width={130} value={chosen} options={modes.map((value) => ({ value, label: value }))} onChange={setChosen} disabled={none} />
        <Button disabled={none || !chosen} onClick={() => void run(chosen, mode(chosen))}>Set Mode</Button>
        <Button disabled={none} onClick={() => void run('Arm', arm(true), `Arm ${names}? The motors can turn.`)}>Arm</Button>
        <Button disabled={none} onClick={() => void run('Disarm', arm(false), `Disarm ${names}?${flying(picked).length ? ` ${flying(picked).length} of them fly.` : ''}`)}>Disarm</Button>
        <Button disabled={none} onClick={() => void run('RTL', mode('RTL'))}>RTL</Button>
        <Button variant="ghost" onClick={() => showWindow('formation')}>Formation…</Button>
        <span className="grow" />
        <span className="s12 t2" role="status">{picked.length === 0 ? 'Tick the aircraft to command' : `${picked.length} ticked`}</span>
      </div>
    </div>
  )
}
function Row({ vehicle: v, ticked, onTick }: { vehicle: VehicleInfo; ticked: boolean; onTick(on: boolean): void }) {
  const selected = useSelectedKey() === v.key
  const units = useUnits()
  const modeNow = useField('mode', '', v.key), armed = useField('armed', false, v.key), alt = useField('alt', 0, v.key)
  const open = useLinks((s) => Object.values(s.links).some((l) => l.state === 'open' && l.vehicles.includes(v.key)))
  const said = useSaid((s) => s.said[v.key])
  const name = nameWithId(v)
  return (
    <tr aria-selected={selected} style={{ cursor: 'pointer' }} onClick={() => void selectVehicle(v.key)}>
      <td onClick={(e) => e.stopPropagation()}><Checkbox small label={`Tick ${name}`} checked={ticked} onChange={onTick} /></td>
      <td className="n">{v.sysid}</td>
      <td className="b"><button type="button" className="linklike" style={{ all: 'unset' }} aria-label={`Select ${name}`}>{vehicleName(v)}</button></td>
      <td>{modeNow}{!armed && <span className="t3"> (disarmed)</span>}</td>
      <td className="n">{(alt * units.alt.multiplier).toFixed(0)} {units.alt.name}</td>
      <td><Params vehicle={v.key} /></td>
      <td className={!open || said?.state === 'bad' ? 'rd' : said?.state === 'sending' ? 'cy' : 't2'}>{open ? said?.text ?? '' : 'No link'}</td>
    </tr>
  )
}
/** How many of its parameters are here. */
function Params({ vehicle }: { vehicle: string }) {
  const [n, setN] = useState({ reported: 0, received: 0 })
  useEffect(() => {
    let gone = false
    const look = () => void link.call('params.counts', { vehicle }).then((c) => { if (!gone) setN(c) }, () => undefined)
    look()
    const timer = setInterval(look, 1000)
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [vehicle])
  if (!n.received) return <span className="t3">Not loaded</span>
  return n.received >= n.reported ? <span className="gn">Ready</span> : <span>{n.reported ? Math.floor((n.received * 100) / n.reported) : 0}%</span>
}
