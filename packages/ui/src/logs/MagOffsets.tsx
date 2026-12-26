/** Compass offsets worked out from a flight. TP MagCalib.cs ProcessLog, under Mag Offsets from Log. */
import { useState } from 'react'
import type { MagOffsets as Found } from '@tgcs/core/api/services-logs.ts'
import { Button, showError } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { withProgress } from '../windows/maps/progress.tsx'
import { chooseLog, fileName } from './open.tsx'

const three = (v: readonly number[] | null, d = 1) => (v ? v.map((x) => x.toFixed(d)).join(', ') : 'not in the log')
export default function MagOffsets() {
  const [found, setFound] = useState<{ name: string; list: Found[] }>()
  const run = async () => {
    const path = await chooseLog('Mag Offsets from Log')
    if (!path) return
    try {
      setFound({ name: fileName(path), list: await withProgress('Mag Offsets from Log', (w) => services.call('logs.magOffsets', { path }, w)) })
    } catch (e) {
      if (!(e instanceof Error && e.name === 'AbortError')) await showError('Mag Offsets from Log', e)
    }
  }
  return (
    <div className="col g12">
      <span className="t2">Works out each compass’s offsets from the readings of a flight that turned through all directions. Nothing is written to a vehicle.</span>
      {found && <span className="b">{found.name}</span>}
      {found?.list.length === 0 && <span className="yl">The log has too few compass readings.</span>}
      {found?.list.map((m) => (
        <section key={m.compass} className="tile col g4 s12" aria-label={m.compass} style={{ userSelect: 'text' }}>
          <span className="b">{m.compass} <span className="t3">{m.points.toLocaleString()} readings, {m.error.toFixed(1)} off on average</span></span>
          <div className="kv"><span className="k">New offsets</span><span className="v n">{three(m.offsets)}</span></div>
          <div className="kv"><span className="k">Offsets in the log</span><span className="v n">{three(m.old)}</span></div>
          <div className="kv"><span className="k">Diagonals</span><span className="v n">{three(m.diagonals, 3)}</span></div>
          <div className="kv"><span className="k">Off-diagonals</span><span className="v n">{three(m.offDiagonals, 3)}</span></div>
        </section>
      ))}
      <div><Button variant="primary" onClick={() => void run()}>Pick a Log</Button></div>
    </div>
  )
}
