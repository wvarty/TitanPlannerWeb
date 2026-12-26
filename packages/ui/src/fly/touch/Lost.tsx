import { useEffect, useMemo, useState } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { nameOf, whatHappens } from '@tgcs/core/setup/failsafe.ts'
import { Button, Icon } from '../../components/index.ts'
import { useMeta } from '../../params/index.ts'
import { Direction } from './Direction.tsx'
import { useTouchState } from '../../shell/touch/state.ts'
import { desktop, useField, useLinks, useParams, useUnits } from '../../stores/index.ts'

/** `link`: the module or the link is gone. `aircraft`: the link is there, and nothing is heard from the aircraft. */
export interface LostState { what: 'link' | 'aircraft'; since: number }

/** Nothing heard for this long says so: heartbeats come each second. */
const SILENT = 5000
export function useLost(v: VehicleInfo | undefined): LostState | undefined {
  const state = useLinks((s) => (v ? s.links[v.linkId]?.state : undefined)), heard = useField('connected', true)
  const what = !v ? undefined : state === 'closed' ? 'link' : state === 'open' && !heard ? 'aircraft' : undefined, key = v?.key
  const [since, setSince] = useState(0)
  const hidden = useTouchState((s) => s.lostHidden)
  useEffect(() => {
    useTouchState.setState({ lostHidden: false })
    // the state goes to not connected some seconds after the last that was heard
    setSince(Date.now() - (what === 'aircraft' ? SILENT : 0))
  }, [what, key])
  return what && since > 0 && !hidden ? { what, since } : undefined
}

function useAge(since: number): string {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const s = Math.max(0, Math.round((now - since) / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}
export const LostNote = ({ lost }: { lost: LostState }) => <span className="tlost-note" role="status">Last heard {useAge(lost.since)} ago</span>

/** What is lost, what the aircraft does next by its own parameters, and what helps. Shown until it is heard again, or put away. */
export function Lost({ lost, v }: { lost: LostState; v: VehicleInfo | undefined }) {
  const params = useParams(), meta = useMeta(), units = useUnits()
  const lat = useField('lat', 0), lng = useField('lng', 0), alt = useField('alt', 0), home = useField('DistToHome', 0)
  const next = useMemo(() => {
    const option = (name: string) => {
      const value = params.get(name)?.value
      return value === undefined ? undefined : meta(name)?.values?.all.find((o) => o.value === value)?.name ?? `${name} ${value}`
    }
    const known = nameOf(params, 'groundEnable') !== undefined
    return known ? whatHappens(params, 'ground', option).moments : undefined
  }, [params, meta])
  const link = lost.what === 'link'
  return (
    <section className="tpanel tlost" role="alert">
      <div className="fx g12"><span className="tlost-mark"><Icon name="warn" size={28} /></span><span className="h1">{link ? 'The link is gone' : 'Nothing from the aircraft'}</span></div>
      <span className="t2">{link ? 'This device can’t see or command the aircraft. If the module ran on its power, the radio is off too.' : 'It is out of range or off. The module is fine.'}</span>
      {!link && v && <div className="col"><span className="n s24">{(home * units.dist.multiplier).toFixed(0)} {units.dist.name} <span className="t2 s15">from home</span></span><span className="t2">{(alt * units.alt.multiplier).toFixed(0)} {units.alt.name} up when last heard</span></div>}
      {!link && (lat !== 0 || lng !== 0) && <Direction to={{ lat, lng }} />}
      <div className="tlost-next">{next ? next.map((m) => <div key={m.at + m.text}><b>{m.at}</b><span>{m.text}</span></div>) : <span>What the aircraft does next is not known: its parameters were not read.</span>}</div>
      <div className="fx g8">
        <Button size="large" onClick={() => useTouchState.setState({ lostHidden: true })}>Show on Map</Button>
        {link ? <Button size="large" onClick={() => useTouchState.setState({ page: 'link' })}>Connect</Button>
          : <Button size="large" onClick={() => void desktop.call('clipboard.write', { text: `${lat.toFixed(7)}, ${lng.toFixed(7)}` }).catch(console.error)}>Copy Position</Button>}
      </div>
    </section>
  )
}
