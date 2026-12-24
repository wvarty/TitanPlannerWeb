/** A tile's gauge: its range as an arc of 270 degrees round its number, open at the bottom. TP QuickView.cs DrawGauge, for a radius of 100. */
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

/** `share`: how much is filled from its low end, 0 to 1. */
export function Arc({ text, share, longest, color, faint, min, max }: { text: string; share: number; longest: number; color: string; /** how much of the rest there is, 0 to 1 */ faint: number; min: string; max: string }) {
  const size = Math.min(40, 140 / (Math.max(4, longest) * 0.6))
  return (
    <svg className="arc" viewBox="-112 -112 224 196" aria-hidden="true">
      <path className="track" d={track} strokeWidth={STROKE} opacity={faint} />
      {share > 0 && <path d={arc(share)} stroke={color} strokeWidth={STROKE} />}
      <path className="tick" d={major} strokeWidth={3} opacity={faint} />
      <path className="tick" d={minor} strokeWidth={1.5} opacity={faint} />
      <text className="num" y={-5 + size * 0.36} fontSize={size}>{text}</text>
      <text className="end" x={-52} y={80} opacity={faint}>{min}</text>
      <text className="end" x={52} y={80} opacity={faint}>{max}</text>
    </svg>
  )
}
