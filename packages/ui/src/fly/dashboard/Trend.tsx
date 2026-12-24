import { useEffect, useRef, useState } from 'react'
import type { TileLook } from './look.ts'
import { addToTrend, trendPoints, TREND_STEP_MS, type TrendPoint } from './trend-line.ts'

/** The readings by the vehicle and value they are of: a tile moved, or another tab opened for a while, leaves them. */
const kept = new Map<string, TrendPoint[]>()
const pointsOf = (of: string) => { const p = kept.get(of) ?? []; kept.set(of, p); return p }

/** The last minute of a tile's value, behind its number: in its base unit, `least` the least span drawn over the whole height. */
export function Trend({ value, of, least, live, width, height, look }: { value: number; of: string; least: number; live: boolean; width: number; height: number; look: TileLook }) {
  const now = useRef(value)
  const [line, setLine] = useState<[number, number][]>([])
  useEffect(() => { now.current = value }, [value])
  useEffect(() => {
    const read = () => {
      const points = pointsOf(of), at = Date.now()
      // two tiles can show the same value
      if (live && at - (points.at(-1)?.at ?? 0) > TREND_STEP_MS / 2) addToTrend(points, now.current, at)
      setLine(trendPoints(points, live ? at : points.at(-1)?.at ?? at, { width, height }, least))
    }
    read()
    if (!live) return
    const t = setInterval(read, TREND_STEP_MS)
    return () => clearInterval(t)
  }, [of, live, least, width, height])
  const first = line[0], last = line.at(-1)
  if (!first || !last) return null
  const text = line.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  return (
    <svg className="trend" width={width} height={height} aria-hidden>
      <polygon points={`${text} ${last[0].toFixed(1)},${height} ${first[0].toFixed(1)},${height}`} fill={look.trendFill} />
      <polyline points={text} stroke={look.trend} />
      {look.dot && <circle cx={last[0]} cy={last[1]} r={2.5} fill={look.dot} />}
    </svg>
  )
}
