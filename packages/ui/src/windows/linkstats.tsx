import './status.css'
import { useEffect, useReducer, useState } from 'react'
import type { LinkInfo } from '@tpn/core/api/link.ts'
import { Button, Card, Checkbox, EmptyState, showError } from '../components/index.ts'
import { useLinkList, useLinks, useSelectedVehicle } from '../stores/index.ts'
import { Plot, type PlotLine } from '../fly/inspector/Plot.tsx'
import { longestGap, protocolOf, setProtocol, type Protocol } from './host.ts'
import { byteCount, LinkCounter, SHOWN, shownSeconds } from './link-stats.ts'
import { showWindow } from './WindowHost.tsx'

export const showLinkStats = (): void => showWindow('linkstats')
const lines: PlotLine[] = [{ label: 'From the vehicle', color: '--ti' }, { label: 'To the vehicle', color: '--cy' }]
const NONE = '–'

const Big = ({ value, name }: { value: string; name: string }) => <div className="col" style={{ gap: 1 }}><span className="n nw stat-big">{value}</span><span className="cap">{name}</span></div>
const Line = ({ name, children }: { name: string; children: React.ReactNode }) => <div className="kv"><span className="t2 grow">{name}</span><span className="n s14">{children}</span></div>

/** What goes over the selected vehicle's link. TP ConnectionStats.cs. */
export default function LinkStats() {
  const vehicle = useSelectedVehicle()
  const links = useLinkList()
  const link = links.find((l) => l.id === vehicle?.linkId) ?? links[0]
  if (!link) return <EmptyState icon="plug" title="Not connected">Connect to a vehicle to see this.</EmptyState>
  return <Stats key={link.id} link={link} />
}

function Stats({ link }: { link: LinkInfo }) {
  const [counter] = useState(() => new LinkCounter())
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [end, setEnd] = useState(SHOWN)
  useEffect(() => {
    const take = (l: LinkInfo | undefined) => {
      if (!l) return
      counter.add(performance.now(), l)
      const t = counter.graph.t.at(-1) ?? 0
      setEnd((max) => (t === 0 ? SHOWN : shownSeconds(t, max)[1]))
      redraw()
    }
    take(useLinks.getState().links[link.id])
    return useLinks.subscribe((s, before) => {
      if (s.links[link.id] !== before.links[link.id]) take(s.links[link.id])
    })
  }, [counter, link.id])

  const s = counter.stats
  const protocol = protocolOf(link)
  const change = (c: Partial<Protocol>) => void setProtocol(link, c).catch((e: unknown) => showError('Link Stats', e))
  const { t, in: rx, out: tx } = counter.graph
  const from = Math.max(0, end - SHOWN)
  const top = Math.max(100, ...rx.filter((_, i) => t[i]! >= from), ...tx.filter((_, i) => t[i]! >= from)) * 1.1
  return (
    <div className="col g12 status-page link-stats">
      <div className="fx g6" style={{ alignItems: 'stretch' }}>
        <Card title="From the vehicle" style={{ flex: '4 1 0' }}>
          <div className="fx g20">
            <Big name="a second" value={s.inPerSecond === undefined ? NONE : byteCount(s.inPerSecond)} />
            <Big name="quality" value={s.quality === undefined ? NONE : `${(s.quality * 100).toFixed(0).padStart(2, '0')}%`} />
            <Big name="packets/s" value={s.packetsPerSecond?.toFixed(0) ?? NONE} />
          </div>
          <Line name="Received">{byteCount(s.received)}</Line>
          <Line name="Packets">{s.packets}</Line>
          <Line name="Lost packets">{s.lost}</Line>
          <Line name="Longest gap between packets">{longestGap(link).toFixed(0)} ms</Line>
        </Card>
        <Card title="To the vehicle" style={{ flex: '3 1 0' }}>
          <div className="fx g20"><Big name="a second" value={s.outPerSecond === undefined ? NONE : byteCount(s.outPerSecond)} /></div>
          <Line name="Sent">{byteCount(s.sent)}</Line>
          <Line name="MAVLink 2"><Checkbox label="MAVLink 2" checked={protocol.mavlink2} onChange={(mavlink2) => change({ mavlink2 })} /></Line>
          <Line name="Signing"><Checkbox label="Signing" checked={protocol.signing} onChange={(signing) => change({ signing })} /></Line>
          <Line name="Counts and graph">
            <Button size="small" onClick={() => {
              counter.reset()
              setEnd(SHOWN)
              redraw()
            }}>
              Start over
            </Button>
          </Line>
        </Card>
      </div>
      <div className="fx g16">
        <span className="h3 grow">Bytes a second</span>
        {lines.map((l) => <span key={l.label} className="fx g6 s11"><i className="plot-key" style={{ background: l.color.startsWith('--') ? `var(${l.color})` : l.color }} />{l.label}</span>)}
      </div>
      <div className="plot-frame">
        <Plot label="Bytes a second from and to the vehicle" lines={lines} data={[[...t], [...rx], [...tx]]} x={[from, Math.max(SHOWN, end)]} y={[0, top]} xText={(x) => `${x.toFixed(0)} s`} yText={(y) => y.toFixed(0)} />
      </div>
    </div>
  )
}
