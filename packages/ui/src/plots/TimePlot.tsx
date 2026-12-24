import 'uplot/dist/uPlot.min.css'
import './plots.css'
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import uPlot from 'uplot'
import { cx } from '../components/index.ts'
import { clockText, timeTicks } from '../fly/inspector/graph.ts'
import { clampView, extent, fitRange, pan, readingAt, zoomAt, type Column, type Range } from './scale.ts'

export interface PlotSeries {
  label: string
  /** a token's name, "--cy", or a color */
  color: string
  /** the left value axis unless said */
  axis?: 'left' | 'right'
  width?: number
  dash?: number[] | undefined
  /** 0..1 */
  alpha?: number
  /** a dot at each reading, with no line */
  dots?: boolean
  hidden?: boolean
  /** left out of what the pointer reads: a helper of another line */
  helper?: boolean
}
/** A moment to mark: an event, an error, a change of mode. */
export interface PlotMark { x: number; label?: string; color?: string; /** the line its label is on, from the top, so that one kind leaves room for another */ row?: number }
/** A stretch to tint: a mode, a failsafe. */
export interface PlotBand { from: number; to: number; color: string; label?: string }
export interface TimePlotProps {
  /** what it is, for who can't see it */
  label: string
  series: readonly PlotSeries[]
  /** x in rising order, then a column for each series: null is a gap, undefined a reading there isn't (joinColumns) */
  data: readonly Column[]
  /** all there is to see; the first x to the last unless said */
  all?: Range | undefined
  /** the value axes' ranges; what is in view unless said */
  left?: Range | undefined
  right?: Range | undefined
  /** x is seconds since 1970 and shown as the clock's unless this says otherwise; `exact` for the pointer's */
  xText?: (x: number, exact: boolean) => string
  xTicks?: (from: number, to: number) => number[]
  yText?: (y: number, axis: 'left' | 'right') => string
  /** what the value axes may step by; whatever fits unless said */
  ySteps?: number[]
  marks?: readonly PlotMark[]
  bands?: readonly PlotBand[]
  /** what is in view, to keep several plots together. Without onView the plot keeps its own. */
  view?: Range | undefined
  onView?: ((view: Range | undefined) => void) | undefined
  /** the pointer's x, or undefined when it left */
  onCursor?: ((x: number | undefined) => void) | undefined
  /** a press on the graph that was no drag */
  onPick?: ((x: number) => void) | undefined
  /** plots with the same one show the pointer together */
  sync?: string
  children?: ReactNode
}
/** Below this height there is only room for the lines. */
const ROOM_FOR_AXES = 110
const colorOf = (el: Element, color: string) => (color.startsWith('--') ? getComputedStyle(el).getPropertyValue(color).trim() : color)
export const cssColor = (color: string): string => (color.startsWith('--') ? `var(${color})` : color)
const zone = () => -new Date().getTimezoneOffset() * 60
const clockTicks = (from: number, to: number) => (to - from < 4 ? undefined : timeTicks(from, to, zone()))
const plain = (y: number) => String(Number(y.toPrecision(6)))

/**
 * Lines over time that fill their parent: two value axes, and a crosshair that reads them. Drag to zoom, drag with Shift or the
 * middle button to move, the wheel to zoom at the pointer, double-click for all of it; arrows, + and - and 0 do the same.
 */
export function TimePlot(props: TimePlotProps) {
  const { label, series, data, left, right, marks, bands, children } = props
  const box = useRef<HTMLDivElement>(null)
  const plot = useRef<uPlot>(undefined)
  const now = useRef(props)
  const [own, setOwn] = useState<Range>()
  const [at, setAt] = useState<{ index: number; left: number; width: number }>()
  const [panning, setPanning] = useState(false)
  const view = props.onView ? props.view : own
  const shown = useRef(view)
  const all = props.all ?? extent(data[0] ?? [])
  const bounds = useRef(all)
  const look = JSON.stringify([props.sync, ...series.map((s) => [s.label, s.color, s.axis, s.width, s.dash, s.alpha, s.dots, s.hidden])])
  const place = JSON.stringify([view, all, left, right, marks, bands])

  useEffect(() => {
    now.current = props
    shown.current = view
    bounds.current = all
  })
  const go = useEffectEvent((next: Range | undefined) => {
    const to = next && clampView(next, bounds.current)
    // the next wheel step can come before React has rendered this one
    shown.current = to
    if (props.onView) props.onView(to)
    else setOwn(to)
  })
  const point = useEffectEvent((x: number | undefined) => props.onCursor?.(x))
  const pick = useEffectEvent((x: number) => props.onPick?.(x))
  const inView = () => shown.current ?? bounds.current

  useEffect(() => {
    const el = box.current!
    let tall = el.clientHeight >= ROOM_FOR_AXES
    const make = () => {
      const { series, data, sync } = now.current
      const font = `500 11px ${getComputedStyle(el).fontFamily}`
      const base: uPlot.Axis = { stroke: () => colorOf(el, '--t3'), font, gap: 6, ticks: { show: false } }
      const grid = { stroke: () => colorOf(el, '--sep'), width: 1 }
      const yText = (y: number, axis: 'left' | 'right') => (now.current.yText ?? plain)(y, axis)
      const valueAxis = (axis: 'left' | 'right'): uPlot.Axis => ({
        ...base, scale: axis, side: axis === 'left' ? 3 : 1, grid: axis === 'left' ? grid : { show: false },
        values: (_u, ticks) => ticks.map((t) => yText(t, axis)), ...(now.current.ySteps && { incrs: now.current.ySteps }),
        size: (u, values) => {
          u.ctx.font = `500 ${11 * devicePixelRatio}px ${getComputedStyle(el).fontFamily}`
          return Math.ceil(Math.max(0, ...(values ?? []).map((v) => u.ctx.measureText(v).width)) / devicePixelRatio) + 12
        },
      })
      const two = series.some((s) => s.axis === 'right'), one = !two || series.some((s) => s.axis !== 'right')
      plot.current?.destroy()
      const u = plot.current = new uPlot({
        width: el.clientWidth || 1, height: el.clientHeight || 1, legend: { show: false }, padding: tall ? [8, two ? 0 : 12, 0, one ? 0 : 12] : [3, 0, 3, 0],
        scales: {
          x: { time: false, range: () => [...inView()] as [number, number] },
          left: { range: (_u, min, max) => [...(now.current.left ?? fitRange(min, max))] as [number, number] },
          right: { range: (_u, min, max) => [...(now.current.right ?? fitRange(min, max))] as [number, number] },
        },
        axes: tall ? [
          {
            ...base, size: 24, grid, values: (_u, ticks) => ticks.map((t) => (now.current.xText ?? clockText)(t, false)),
            splits: (u, i, from, to, step, space) => (now.current.xTicks ?? (now.current.xText ? () => undefined : clockTicks))(from, to) ?? evenly(u, i, from, to, step, space),
          },
          ...(one ? [valueAxis('left')] : []), ...(two ? [valueAxis('right')] : []),
        ] : [{ show: false }],
        series: [{}, ...series.map((s): uPlot.Series => ({
          label: s.label, scale: s.axis ?? 'left', show: !s.hidden, width: s.dots ? 0 : s.width ?? 2, alpha: s.alpha ?? 1, stroke: () => colorOf(el, s.color),
          points: s.dots ? { show: true, size: 4, width: 0, fill: () => colorOf(el, s.color) } : { show: false }, ...(s.dash ? { dash: s.dash } : {}),
        }))],
        cursor: {
          y: false, drag: { x: true, y: false, setScale: false }, points: { size: 7 }, ...(sync === undefined ? {} : { sync: { key: sync, setSeries: false } }),
          // another button, or Shift, moves it (below)
          bind: { mousedown: (_u, _t, handler) => (e: MouseEvent) => (e.button === 0 && !e.shiftKey ? handler(e) : null) },
        },
        hooks: {
          drawClear: [(u) => paint(u, el, now.current.bands ?? [])],
          draw: [(u) => mark(u, el, font, now.current.marks ?? [])],
          setCursor: [(u) => {
            const index = u.cursor.idx, x = u.cursor.left ?? -1
            const on = index != null && x >= 0
            setAt(on ? { index, left: u.over.offsetLeft + x, width: el.clientWidth } : undefined)
            point(on ? u.posToVal(x, 'x') : undefined)
          }],
          setSelect: [(u) => {
            if (u.select.width < 4) return
            go([u.posToVal(u.select.left, 'x'), u.posToVal(u.select.left + u.select.width, 'x')])
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false)
          }],
        },
      }, [data[0] ?? [], ...data.slice(1)] as unknown as uPlot.AlignedData, el)
      const { over } = u
      over.addEventListener('dblclick', () => go(undefined))
      let down = 0
      over.addEventListener('mousedown', (e) => (down = e.clientX))
      over.addEventListener('click', (e) => {
        if (!e.shiftKey && Math.abs(e.clientX - down) < 4) pick(u.posToVal(e.clientX - over.getBoundingClientRect().left, 'x'))
      })
      over.addEventListener('wheel', (e) => {
        e.preventDefault()
        const { left, width } = over.getBoundingClientRect()
        const [from, to] = inView()
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return go(pan([from, to], (e.deltaX / width) * (to - from), bounds.current))
        go(zoomAt([from, to], from + ((e.clientX - left) / width) * (to - from), Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.005), bounds.current))
      }, { passive: false })
      over.addEventListener('pointerdown', (e) => {
        if (e.button !== 1 && !(e.button === 0 && e.shiftKey)) return
        e.preventDefault()
        over.setPointerCapture(e.pointerId)
        const [from, to] = inView(), x = e.clientX, width = over.clientWidth
        const move = (m: PointerEvent) => go(pan([from, to], ((x - m.clientX) / width) * (to - from), bounds.current))
        setPanning(true)
        over.addEventListener('pointermove', move)
        over.addEventListener('lostpointercapture', () => {
          over.removeEventListener('pointermove', move)
          setPanning(false)
        }, { once: true })
      })
    }
    make()
    const sizes = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return
      if (tall !== el.clientHeight >= ROOM_FOR_AXES) {
        tall = !tall
        make()
      } else plot.current?.setSize({ width: el.clientWidth, height: el.clientHeight })
    })
    sizes.observe(el)
    // a canvas doesn't follow the theme by itself
    const theme = new MutationObserver(() => plot.current?.redraw())
    theme.observe(document.documentElement, { attributeFilter: ['data-theme', 'style'] })
    return () => {
      sizes.disconnect()
      theme.disconnect()
      plot.current?.destroy()
      plot.current = undefined
      setAt(undefined)
    }
  }, [look])
  useEffect(() => {
    plot.current?.setData(data as unknown as uPlot.AlignedData)
  }, [data, look])
  useEffect(() => {
    // the scales' ranges say what it becomes
    plot.current?.setScale('x', { min: 0, max: 1 })
  }, [place, look])

  const keys = (e: KeyboardEvent) => {
    const [from, to] = inView(), width = to - from, middle = (from + to) / 2
    const next = { ArrowLeft: () => pan([from, to], -width / 10, all), ArrowRight: () => pan([from, to], width / 10, all), '+': () => zoomAt([from, to], middle, 1.5, all), '=': () => zoomAt([from, to], middle, 1.5, all), '-': () => zoomAt([from, to], middle, 1 / 1.5, all), 0: () => undefined, Home: () => undefined }[e.key]
    if (!next || e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault()
    go(next())
  }
  const xs = data[0] ?? []
  const x = at && xs[at.index]
  return (
    <div className={cx('tplot', panning && 'panning')} ref={box} role="img" aria-label={label} tabIndex={0} onKeyDown={keys}>
      {at && x != null && !panning && (
        <div className="tplot-tip s11" style={at.left > at.width / 2 ? { right: at.width - at.left + 10 } : { left: at.left + 10 }}>
          <span className="t2">{(props.xText ?? clockText)(x, true)}</span>
          {series.map((s, i) => {
            if (s.helper || s.hidden) return null
            const value = readingAt(xs, data[i + 1] ?? [], at.index, (inView()[1] - inView()[0]) / 20)
            return <div key={i}><PlotKey color={s.color} /><span className="t2 el">{s.label}</span><span className="n">{value === undefined ? '–' : (props.yText ?? plain)(value, s.axis ?? 'left')}</span></div>
          })}
        </div>
      )}
      {children}
    </div>
  )
}
/** uPlot's own splits for the step it found. */
function evenly(_u: uPlot, _i: number, from: number, to: number, step: number, _space: number): number[] {
  const ticks: number[] = []
  for (let n = Math.ceil(from / step); n * step <= to; n++) ticks.push(Number((n * step).toPrecision(12)))
  return ticks
}
function paint(u: uPlot, el: Element, bands: readonly PlotBand[]): void {
  const { left, top, width, height } = u.bbox
  u.ctx.save()
  for (const b of bands) {
    const from = Math.max(left, u.valToPos(b.from, 'x', true)), to = Math.min(left + width, u.valToPos(b.to, 'x', true))
    if (to <= from) continue
    u.ctx.globalAlpha = 0.14
    u.ctx.fillStyle = colorOf(el, b.color)
    u.ctx.fillRect(from, top, to - from, height)
  }
  u.ctx.restore()
}
function mark(u: uPlot, el: Element, font: string, marks: readonly PlotMark[]): void {
  const { left, top, width, height } = u.bbox, dpr = devicePixelRatio, { ctx } = u
  ctx.save()
  ctx.font = font.replace('11px', `${11 * dpr}px`)
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  // a label only where the last one leaves room for it
  const free: number[] = []
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    const x = Math.round(u.valToPos(m.x, 'x', true)) + 0.5
    if (x < left || x > left + width) continue
    ctx.strokeStyle = ctx.fillStyle = colorOf(el, m.color ?? '--t3')
    ctx.lineWidth = dpr
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.lineTo(x, top + height)
    ctx.stroke()
    const row = m.row ?? 0
    if (!m.label || x < (free[row] ?? left)) continue
    ctx.fillText(m.label, x + 4 * dpr, top + (2 + row * 14) * dpr)
    free[row] = x + ctx.measureText(m.label).width + 10 * dpr
  }
  ctx.restore()
}

export const PlotKey = ({ color }: { color: string }) => <i className="plot-mark" style={{ background: cssColor(color) }} />
export interface LegendItem { label: string; color: string; text?: string; hidden?: boolean; tip?: string }
/** Each line's name and what `text` says of it. With onToggle a press hides or shows it. */
export function PlotLegend({ items, onToggle, children }: { items: readonly LegendItem[]; onToggle?: (index: number) => void; children?: ReactNode }) {
  return (
    <div className="plot-legend">
      {items.map((s, i) => {
        const inner = <><PlotKey color={s.color} /><span>{s.label}</span>{s.text !== undefined && <span className="n t2">{s.text}</span>}</>
        return onToggle ? <button key={i} type="button" aria-pressed={!s.hidden} data-tip={s.tip} onClick={() => onToggle(i)}>{inner}</button> : <span key={i} data-tip={s.tip}>{inner}</span>
      })}
      {children}
    </div>
  )
}
