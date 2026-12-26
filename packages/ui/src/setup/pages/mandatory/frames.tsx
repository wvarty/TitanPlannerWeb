/** The motor diagrams ArduPilot's guide has, which ship with the app, drawn in the app's own colors. */
import { useEffect, useState } from 'react'
import { frameFile, parseMotorFrame, PROPELLER, type MotorFrame } from '@tgcs/core/setup/motor-frame.ts'

const files = import.meta.glob<string>('../../../../../core/data/MotorFrames/*.svg', { query: '?raw', import: 'default' })
const read = new Map<string, MotorFrame | undefined>()
export function useFrame(frameClass: number, frameType: number): MotorFrame | undefined {
  const file = frameFile(frameClass, frameType)
  const [, setCount] = useState(0)
  useEffect(() => {
    if (!file || read.has(file)) return
    let gone = false
    const load = Object.entries(files).find(([p]) => p.endsWith(`/${file}`))?.[1]
    void load?.().then((svg) => {
      read.set(file, parseMotorFrame(svg))
      if (!gone) setCount((c) => c + 1)
    })
    return () => { gone = true }
  }, [file])
  return file ? read.get(file) : undefined
}
export interface FrameDrawingProps {
  frame: MotorFrame | undefined
  label: string
  letters?: boolean
  /** letters of those that turn now */
  spinning?: readonly string[]
  /** press one to say it was that one */
  onPick?: ((letter: string) => void) | undefined
  size?: number | string
}
/** A frame to pick: its drawing, its name and a word about it, pressed while it is the vehicle's. One with no drawing has its first letter. */
export function FramePick({ frame, name, about, on, disabled, onPick }: { frame: MotorFrame | undefined; name: string; about: string; on: boolean; disabled?: boolean; onPick(): void }) {
  return (
    <button type="button" className="pick" aria-pressed={on} aria-label={`${name}, ${about}`} disabled={disabled} onClick={onPick}>
      <span className="art" aria-hidden>{frame ? <FrameDrawing frame={frame} label="" /> : <span className="t3" style={{ fontSize: 26 }}>{name[0]}</span>}</span>
      <span className="n">{name}</span><small>{about}</small>
    </button>
  )
}
export function FrameDrawing({ frame, label, letters, spinning = [], onPick, size = 78 }: FrameDrawingProps) {
  if (!frame) return <span className="t3">No diagram</span>
  const all = [...frame.motors.flatMap((m) => [[m.x - PROPELLER, m.y - PROPELLER], [m.x + PROPELLER, m.y + PROPELLER]]), [-60, -60], [60, 60]] as [number, number][]
  const x0 = Math.min(...all.map((p) => p[0])) - 8, x1 = Math.max(...all.map((p) => p[0])) + 8, y0 = Math.min(...all.map((p) => p[1])) - 8, y1 = Math.max(...all.map((p) => p[1])) + 8
  return (
    <svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} width={size} height={size} role="img" aria-label={label}>
      {frame.arms.map((a, i) => <line key={i} {...a} stroke="var(--t3)" strokeWidth={14} strokeLinecap="round" />)}
      <path d="M0,-46 L34,34 L0,16 L-34,34 Z" fill="var(--t2)" />
      {frame.motors.map((m, i) => {
        const color = m.servo ? 'var(--t3)' : m.turns === 'CW' ? 'var(--gn)' : 'var(--cy)', on = m.letter !== undefined && spinning.includes(m.letter), r = m.servo ? 40 : PROPELLER - (m.level < 0 ? 26 : 4)
        const pick = onPick && m.letter !== undefined ? () => onPick(m.letter!) : undefined
        return (
          <g key={i} transform={`translate(${m.x} ${m.y})`} {...(pick && { role: 'button', tabIndex: 0, 'aria-label': `Motor ${m.letter!}, ${m.place}`, style: { cursor: 'pointer' }, onClick: pick, onKeyDown: (e: React.KeyboardEvent) => void ((e.key === 'Enter' || e.key === ' ') && pick()) })}>
            <circle r={r} fill={color} fillOpacity={on ? 0.75 : 0.16} stroke={color} strokeWidth={on ? 12 : 5} />
            {letters && <text textAnchor="middle" y={m.level === 0 ? 22 : m.level > 0 ? -14 : 62} fontSize={62} fontWeight={700} fill="var(--t1)">{m.letter ?? m.number}</text>}
          </g>
        )
      })}
    </svg>
  )
}
