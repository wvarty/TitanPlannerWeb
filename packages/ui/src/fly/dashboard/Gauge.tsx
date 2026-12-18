/** A 270-degree arc, open at the bottom. TP QuickView.cs DrawGauge, for a radius of 100. */
const R = 100, STROKE = 12, START = 135, SWEEP = 270
const at = (degrees: number, r: number): string => {
  const a = (degrees * Math.PI) / 180
  return `${(r * Math.cos(a)).toFixed(2)} ${(r * Math.sin(a)).toFixed(2)}`
}
const arc = (share: number) => `M${at(START, R)}A${R} ${R} 0 ${share * SWEEP > 180 ? 1 : 0} 1 ${at(START + share * SWEEP, R)}`
const outer = R + STROKE / 2 + 2
const ticks = Array.from({ length: 21 }, (_, i) => ({ major: i % 5 === 0, angle: START + (i * SWEEP) / 20 }))
const line = (major: boolean) => ticks.filter((t) => t.major === major).map((t) => `M${at(t.angle, outer - (major ? STROKE + 4 : STROKE / 2 + 2))}L${at(t.angle, outer)}`).join('')
const track = arc(1), major = line(true), minor = line(false)

export function Gauge({ text, share, widest, blink, min, max }: { text: string; share: number; widest: number; blink: boolean; min: string; max: string }) {
  const size = Math.min(40, 140 / (widest * 0.6))
  return (
    <svg className="gauge" viewBox="-112 -112 224 196" aria-hidden="true">
      <path className="track" d={track} strokeWidth={STROKE} />
      {share > 0 && <path className="fill" d={arc(share)} strokeWidth={STROKE} />}
      <path className="tick" d={major} strokeWidth={3} />
      <path className="tick" d={minor} strokeWidth={1.5} />
      <text className={blink ? 'num blink' : 'num'} y={-5 + size * 0.36} fontSize={size}>{text}</text>
      <text className="end" x={-52} y={80} textAnchor="end" dx={0}>{min}</text>
      <text className="end" x={52} y={80} textAnchor="start">{max}</text>
    </svg>
  )
}
