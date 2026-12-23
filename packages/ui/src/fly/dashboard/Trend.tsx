import { useEffect, useRef, useState } from 'react'
import { addToTrend, trendPoints, TREND_STEP_MS, type TrendPoint } from './trend-line.ts'

/** The last minute of a tile's value, behind its number. `of`: what is shown of which vehicle; another starts a new line. */
export function Trend({ value, of, decimals, live }: { value: number; of: string; decimals: number; live: boolean }) {
  const kept = useRef<{ of: string; points: TrendPoint[] }>({ of, points: [] }), now = useRef(value)
  const [line, setLine] = useState('')
  useEffect(() => { now.current = value }, [value])
  useEffect(() => {
    if (kept.current.of !== of) kept.current = { of, points: [] }
    if (!live) return
    const read = () => {
      const { points } = kept.current
      addToTrend(points, now.current, Date.now())
      setLine(trendPoints(points, Date.now(), decimals))
    }
    read()
    const t = setInterval(read, TREND_STEP_MS)
    return () => clearInterval(t)
  }, [of, live, decimals])
  return <svg className="trend" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><polyline points={line} /></svg>
}
