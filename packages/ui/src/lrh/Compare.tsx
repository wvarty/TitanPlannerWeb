import { bestRangeSpeed, maxAirspeed, minAirspeed, type Pps } from '@tgcs/core/lrh/pps.ts'
import { EmptyState } from '../components/index.ts'
import type { LiveFlight } from './flight.ts'
import { css } from '../theme/tokens.ts'

/** .NET's "+0;-0": what rounds to nothing is +0. */
export const signed = (v: number, digits: number): string => {
  if (!Number.isFinite(v)) return '–'
  const text = Math.abs(v).toFixed(digits)
  return `${v < 0 && Number(text) !== 0 ? '-' : '+'}${text}`
}
const W = 560, H = 260, LEFT = 46, BOTTOM = 34
/** The aircraft beside what PPS said of it. TP Controls/PPS/PpsDeltaPanel.cs. */
export function Compare({ pps, live }: { pps: Pps | undefined; live: LiveFlight }) {
  if (!pps) return <EmptyState icon="chart" title="No PPS export loaded">Load a PPS export to compare the aircraft with its prediction.</EmptyState>
  const d = live.delta
  const state = !live.connected ? 'Not connected' : d.steady ? `Steady at ${d.airspeed.toFixed(1)} m/s: comparing the last 10 s with PPS` : `Not steady: ${d.notSteady}. The table holds until level, straight, steady flight.`
  const n = (v: number, digits: number) => (Number.isFinite(v) ? v.toFixed(digits) : '–')
  const best = bestRangeSpeed(pps)
  const low = minAirspeed(pps), high = maxAirspeed(pps)
  const top = Math.max(...pps.sweep.map((p) => p.power).filter(Number.isFinite), ...d.points.map((p) => p.watts)) * 1.08
  const x = (v: number) => LEFT + ((v - low) / (high - low)) * (W - LEFT - 10)
  const y = (w: number) => H - BOTTOM - (w / top) * (H - BOTTOM - 12)
  const step = [50, 100, 200, 500, 1000, 2000].find((s) => top / s <= 5) ?? 5000
  const marks = ([['cruise', pps.cruiseSpeed], ['best range', best]] as const).filter(([, v]) => v >= low && v <= high)
  return (
    <div className="lrh">
      <p className="s13">{[pps.name, `AUW ${n(pps.auw, 2)} kg`, `${pps.prop} on ${pps.motor}`, `stall ${n(pps.stallSpeed, 1)}, cruise ${n(pps.cruiseSpeed, 1)}, best range ${n(best, 1)} m/s`, Number.isFinite(pps.usableWh) ? `${pps.usableWh.toFixed(0)} Wh` : 'battery energy not given'].join(' · ')}</p>
      <p role="status" className={`s13 ${live.connected && d.steady ? 'gn' : 't2'}`}>{state}</p>
      <div className="swarm-window" style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div className="lrh-table" style={{ flex: '1 1 420px' }}>
          <table className="s13 n">
            <thead><tr>{['Parameter', 'PPS', 'Actual', 'Δ', 'Δ %'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{d.rows.map((r) => <tr key={r.name}><td>{r.name} <span className="t3">{r.unit}</span></td><td>{n(r.predicted, r.decimals)}</td><td>{n(r.actual, r.decimals)}</td><td>{signed(r.delta, r.decimals)}</td><td>{Number.isFinite(r.percent) ? `${signed(r.percent, 0)}%` : '–'}</td></tr>)}</tbody>
          </table>
          {d.rows.length === 0 && <p className="s12 t3" style={{ padding: 12 }}>Nothing to compare yet: this needs 10 s of level, straight, steady flight.</p>}
        </div>
        <figure className="lrh-chart" style={{ margin: 0, flex: '1 1 460px' }}>
          <div className="s12 fx g12"><span className="b">Power vs Airspeed</span><span className="t2 s11"><i className="lrh-dot" style={{ background: css('chartLine.sweep') }} />PPS</span><span className="t2 s11"><i className="lrh-dot" style={{ background: css('chartLine.steady'), height: 8, borderRadius: 'var(--r2)' }} />steady flight</span></div>
          <svg viewBox={`0 0 ${W} ${H}`} style={{ height: 'auto' }} role="img" aria-label={`Power in watts against airspeed, ${low.toFixed(0)} to ${high.toFixed(0)} m/s`}>
            {Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step).map((w) => <g key={w}><line x1={LEFT} x2={W - 10} y1={y(w)} y2={y(w)} stroke="var(--sep)" /><text x={LEFT - 6} y={y(w) + 4} fontSize={11} fill="var(--t2)" textAnchor="end">{w} W</text></g>)}
            {Array.from({ length: 6 }, (_, i) => low + ((high - low) * i) / 5).map((v) => <text key={v} x={x(v)} y={H - BOTTOM + 14} fontSize={11} fill="var(--t2)" textAnchor="middle">{v.toFixed(0)}</text>)}
            <text x={W / 2} y={H - 4} fontSize={11} fill="var(--t3)" textAnchor="middle">airspeed, m/s</text>
            {marks.map(([name, v], i) => <g key={name}><line x1={x(v)} x2={x(v)} y1={12} y2={H - BOTTOM} stroke="var(--t3)" strokeDasharray="4 4" /><text x={x(v) + 4} y={22 + i * 14} fontSize={11} fill="var(--t2)">{name}</text></g>)}
            <polyline fill="none" style={{ stroke: css('chartLine.sweep') }} strokeWidth={2} points={pps.sweep.filter((p) => Number.isFinite(p.power)).map((p) => `${x(p.airspeed).toFixed(1)},${y(p.power).toFixed(1)}`).join(' ')} />
            {d.points.filter((p) => p.airspeed >= low && p.airspeed <= high).map((p, i) => <circle key={i} cx={x(p.airspeed)} cy={y(p.watts)} r={3} style={{ fill: css('chartLine.steady') }} />)}
          </svg>
        </figure>
      </div>
    </div>
  )
}
