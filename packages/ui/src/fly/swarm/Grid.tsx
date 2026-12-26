import './swarm.css'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Offset } from '@tgcs/core/swarm/formation.ts'

export interface GridPoint { key: string; label: string; at: Offset; fixed?: boolean; plane?: boolean }
export interface GridImage { url: string; x: number; y: number; width: number; height: number }
const W = 640
const H = 440
/**
 * Places in meters about the middle, which are dragged; seen from above, or from behind with `vertical`. The background
 * pans, the wheel zooms. TP Swarm/Grid.cs.
 */
export function Grid({ points, vertical = false, image, onMove, label }: { points: readonly GridPoint[]; vertical?: boolean; image?: GridImage | undefined; onMove(key: string, at: Offset): void; label: string }) {
  // meters across
  const [span, setSpan] = useState(80)
  const [middle, setMiddle] = useState({ x: 0, y: 0 })
  const drag = useRef<{ key?: string; x: number; y: number; from: { x: number; y: number } }>(undefined)
  const svg = useRef<SVGSVGElement>(null)
  const scale = W / span
  const px = (p: { x: number; y: number }) => ({ x: W / 2 + (p.x - middle.x) * scale, y: H / 2 - (p.y - middle.y) * scale })
  const meters = (e: PointerEvent) => {
    const box = svg.current!.getBoundingClientRect()
    const k = Math.max(W / box.width, H / box.height) / scale
    return { x: (e.clientX - box.left - box.width / 2) * k, y: -(e.clientY - box.top - box.height / 2) * k }
  }
  useEffect(() => {
    const at = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setSpan((s) => Math.min(4000, Math.max(12, s * (e.deltaY > 0 ? 1.1 : 1 / 1.1))))
    }
    at.addEventListener('wheel', wheel, { passive: false })
    return () => at.removeEventListener('wheel', wheel)
  }, [])
  const flat = (o: Offset) => ({ x: o.x, y: vertical ? o.z : o.y })
  const down = (e: PointerEvent, p?: GridPoint) => {
    e.stopPropagation()
    if (p?.fixed) return
    svg.current!.setPointerCapture(e.pointerId)
    drag.current = { ...(p ? { key: p.key } : {}), ...meters(e), from: p ? flat(p.at) : middle }
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const m = meters(e), dx = m.x - d.x, dy = m.y - d.y
    if (d.key === undefined) return setMiddle({ x: d.from.x - dx, y: d.from.y - dy })
    const p = points.find((o) => o.key === d.key)
    const to = { x: Math.round((d.from.x + dx) * 10) / 10, y: Math.round((d.from.y + dy) * 10) / 10 }
    if (p) onMove(p.key, vertical ? { ...p.at, x: to.x, z: to.y } : { ...p.at, x: to.x, y: to.y })
  }
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((s) => s * scale >= 32) ?? 1000
  const lines = (from: number, to: number) => Array.from({ length: Math.floor(to / step) - Math.ceil(from / step) + 1 }, (_, i) => (Math.ceil(from / step) + i) * step)
  const tall = (H / scale) / 2
  const corner = image && px({ x: image.x, y: image.y })
  return (
    <svg ref={svg} className="swarm-grid" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={label} onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={() => { drag.current = undefined }} onPointerCancel={() => { drag.current = undefined }}>
      {image && corner && <image href={image.url} x={corner.x} y={corner.y} width={image.width * scale} height={image.height * scale} preserveAspectRatio="none" opacity={0.6} />}
      {lines(middle.x - span / 2, middle.x + span / 2).map((x) => <g key={`x${x}`}><line x1={px({ x, y: 0 }).x} x2={px({ x, y: 0 }).x} y2={H} stroke="var(--p4)" strokeWidth={x === 0 ? 2 : 1} /><text x={px({ x, y: 0 }).x + 3} y={H - 4} fontSize={10} fill="var(--t3)">{x}</text></g>)}
      {lines(middle.y - tall, middle.y + tall).map((y) => <g key={`y${y}`}><line y1={px({ x: 0, y }).y} y2={px({ x: 0, y }).y} x2={W} stroke="var(--p4)" strokeWidth={y === 0 ? 2 : 1} /><text x={3} y={px({ x: 0, y }).y - 3} fontSize={10} fill="var(--t3)">{y}</text></g>)}
      <text x={W - 6} y={14} fontSize={11} fill="var(--t2)" textAnchor="end">{vertical ? 'From behind: up is higher, in meters' : 'From above: up is ahead, in meters'}</text>
      {points.map((p) => {
        const at = px(flat(p.at))
        return (
          <g key={p.key} transform={`translate(${at.x} ${at.y})`} style={{ cursor: p.fixed ? 'default' : 'grab' }} onPointerDown={(e) => down(e, p)} data-point={p.label}>
            <circle r={15} fill={p.fixed ? 'var(--cy)' : 'var(--p4)'} stroke="var(--t1)" strokeWidth={1.5} />
            <path d={vertical ? 'M-8 0H8M0 -3V3' : p.plane ? 'M0 -9V7M-8 0H8M-4 6H4' : 'M0 -9L6 7L0 3L-6 7Z'} stroke="var(--t1)" strokeWidth={2} fill="none" />
            <text y={28} fontSize={12} fontWeight={700} fill="var(--t1)" textAnchor="middle">{p.label}</text>
          </g>
        )
      })}
    </svg>
  )
}
