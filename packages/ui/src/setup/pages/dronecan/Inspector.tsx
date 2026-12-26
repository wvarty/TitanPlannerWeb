/** Every message on the bus, by node, with its values and a graph of one. TP Controls/DroneCANInspector.cs. */
import './dronecan.css'
import type { CanMessage } from '@tgcs/core/api/dronecan.ts'
import { useEffect, useState } from 'react'
import { Button, VirtualTable } from '../../../components/index.ts'
import { TimePlot } from '../../../plots/index.ts'
import { link } from '../../../stores/index.ts'

const keyOf = (m: CanMessage) => `${m.node} ${m.type} ${m.kind}`
/** "ned_velocity.0" and its like, with its value */
function flat(v: unknown, at = ''): [string, unknown][] {
  return v !== null && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => flat(x, at ? `${at}.${k}` : k)) : [[at, v]]
}
export default function Inspector() {
  const [rows, setRows] = useState<CanMessage[]>([]), [picked, setPicked] = useState<string>(), [field, setField] = useState<string>(), [problem, setProblem] = useState('')
  const [points, setPoints] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] })
  useEffect(() => {
    const stop = new AbortController()
    link.call('dronecan.inspect', {}, { signal: stop.signal, onProgress: setRows }).catch((e: unknown) => !stop.signal.aborted && setProblem(e instanceof Error ? e.message : String(e)))
    return () => stop.abort()
  }, [])
  const one = rows.find((m) => keyOf(m) === picked)
  const now = field === undefined ? undefined : flat(one?.data).find(([k]) => k === field)?.[1]
  // a point for each time they come, the same value or not
  const [last, setLast] = useState(rows)
  if (last !== rows) {
    setLast(rows)
    if (typeof now === 'number') setPoints(({ x, y }) => ({ x: [...x.slice(-599), performance.now() / 1000], y: [...y.slice(-599), now] }))
  }
  const graph = (f: string | undefined) => {
    setPoints({ x: [], y: [] })
    setField(f)
  }
  return (
    <div className="can-inspect">
      <VirtualTable label="Messages" rows={rows} rowKey={keyOf} selected={picked} onSelect={(m) => {
        setPicked(keyOf(m))
        graph(undefined)
      }} empty={problem || 'Nothing has come yet.'} columns={[
        { id: 'node', header: 'Node', width: 56, render: (m) => m.node, sort: (m) => m.node },
        { id: 'type', header: 'Message', width: 230, grow: true, render: (m) => `${m.type}${m.kind === 'message' ? '' : `, ${m.kind}`}`, sort: (m) => m.type },
        { id: 'rate', header: 'Rate', width: 74, render: (m) => `${m.rate.toFixed(1)} Hz`, sort: (m) => m.rate },
        { id: 'size', header: 'Bytes', width: 60, render: (m) => m.size, sort: (m) => m.size },
      ]} />
      <div className="col" style={{ minHeight: 0, overflow: 'auto', background: 'var(--p1)', padding: 12, gap: 4 }}>
        {!one ? <span className="t2">Pick a message to see what is in it.</span> : <>
          <span className="b">{one.type}</span><span className="t2 s12">{`From node ${one.node}, ${one.count} so far. Press a number to graph it.`}</span>
          {flat(one.data).map(([k, v]) => <div key={k} className="fx g8 s12"><span className="t2 grow">{k}</span>{typeof v === 'number' ? <Button size="small" variant={k === field ? 'accent' : 'ghost'} aria-label={`Graph ${k}`} onClick={() => graph(k === field ? undefined : k)}>{Number.isInteger(v) ? v : Number(v.toPrecision(7))}</Button> : <span>{String(v)}</span>}</div>)}
          {field && points.x.length > 1 && <div style={{ height: 180, flex: 'none' }}><TimePlot label={field} series={[{ label: field, color: '--ac' }]} data={[points.x, points.y]} xText={(x) => `${Math.round(x - points.x.at(-1)!)} s`} /></div>}
        </>}
      </div>
    </div>
  )
}
