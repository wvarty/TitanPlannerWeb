import './status.css'
import { ProgressBar } from '../components/index.ts'
import { level } from './thresholds.ts'

/** A name, its value, and a bar with a mark at each limit. */
export function Gauge({ name, value, max, limits, decimals }: { name: string; value: number; max: number; limits: readonly [number, number]; decimals: number }) {
  const tone = level(value, limits)
  return (
    <div className="col g6">
      <div className="fx"><span className="t2">{name}</span><span className="grow" /><span className={`n s20 ${{ good: '', caution: 'yl', bad: 'rd' }[tone]}`}>{value.toFixed(decimals)}</span></div>
      <div className="gauge">
        <ProgressBar reading label={name} tone={tone} value={Math.max(0, (value / max) * 100)} />
        {limits.map((l, i) => <i key={l} className="gauge-mark" style={{ left: `${(l / max) * 100}%`, background: i ? 'var(--rd)' : 'var(--yl)' }} />)}
      </div>
    </div>
  )
}
