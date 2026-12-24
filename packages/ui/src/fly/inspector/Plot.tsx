import 'uplot/dist/uPlot.min.css'
import './Plot.css'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import uPlot from 'uplot'
import { valueSteps } from './series-analysis.ts'

export interface PlotLine {
  label: string
  /** a token's name, "--cy", or a color */
  color: string
  width?: number
  dash?: number[]
  /** 0..1 */
  alpha?: number
  /** left out of what the pointer reads: a helper of another line */
  helper?: boolean
}
export interface PlotProps {
  label: string
  lines: readonly PlotLine[]
  /** x, then a column for each line */
  data: readonly (readonly (number | null)[])[]
  x: readonly [number, number]
  y: readonly [number, number]
  xText(x: number, exact: boolean): string
  yText(y: number): string
  xTicks?: (from: number, to: number) => number[]
  /** part of the x axis was marked with the pointer, or undefined to show all again (a double click) */
  onZoom?: (x: [number, number] | undefined) => void
}
/** Below this height there is only room for the lines. */
const ROOM_FOR_AXES = 110
const colorOf = (el: Element, color: string) => (color.startsWith('--') ? getComputedStyle(el).getPropertyValue(color).trim() : color)

/** Lines over a common x, with a crosshair that reads them. It fills its parent, and redraws when given new data. */
export function Plot(props: PlotProps) {
  const { label, lines, data, x, y } = props
  const box = useRef<HTMLDivElement>(null)
  const plot = useRef<uPlot>(undefined)
  const now = useRef(props)
  const [at, setAt] = useState<{ index: number; left: number; width: number }>()
  const look = JSON.stringify(lines.map((l) => [l.color, l.width, l.dash, l.alpha]))
  const zoom = useEffectEvent((range: [number, number] | undefined) => props.onZoom?.(range))

  useEffect(() => {
    now.current = props
  })
  useEffect(() => {
    const el = box.current!
    let tall = el.clientHeight >= ROOM_FOR_AXES
    const make = () => {
      const { lines, data } = now.current
      const font = `500 11px ${getComputedStyle(el).fontFamily}`
      const axis = { stroke: () => colorOf(el, '--t3'), font, grid: { stroke: () => colorOf(el, '--sep'), width: 1 }, ticks: { show: false } }
      plot.current?.destroy()
      plot.current = new uPlot({
        width: el.clientWidth, height: el.clientHeight, legend: { show: false }, padding: tall ? [8, 12, 0, 0] : [3, 0, 3, 0],
        scales: { x: { time: false, range: () => [...now.current.x] as [number, number] }, y: { range: () => [...now.current.y] as [number, number] } },
        axes: tall ? [
          { ...axis, size: 24, gap: 6, values: (_u, ticks) => ticks.map((t) => now.current.xText(t, false)), ...(now.current.xTicks ? { splits: (_u: uPlot, _i: number, from: number, to: number) => now.current.xTicks!(from, to) } : {}) },
          {
            ...axis, gap: 6, incrs: valueSteps, values: (_u, ticks) => ticks.map((t) => now.current.yText(t)),
            size: (u, values) => {
              u.ctx.font = `500 ${11 * devicePixelRatio}px ${getComputedStyle(el).fontFamily}`
              return Math.ceil(Math.max(0, ...(values ?? []).map((v) => u.ctx.measureText(v).width)) / devicePixelRatio) + 12
            },
          },
        ] : [{ show: false }, { show: false }],
        series: [{}, ...lines.map((l) => ({
          label: l.label, width: l.width ?? 2, alpha: l.alpha ?? 1, stroke: () => colorOf(el, l.color), points: { show: false }, ...(l.dash ? { dash: l.dash } : {}),
        }))],
        cursor: { y: false, drag: { x: now.current.onZoom !== undefined, y: false, setScale: false }, points: { size: 7 } },
        hooks: {
          setCursor: [(u) => setAt(u.cursor.idx == null || (u.cursor.left ?? -1) < 0 ? undefined : { index: u.cursor.idx, left: u.over.offsetLeft + u.cursor.left!, width: el.clientWidth })],
          setSelect: [(u) => {
            if (u.select.width < 4) return
            zoom([u.posToVal(u.select.left, 'x'), u.posToVal(u.select.left + u.select.width, 'x')])
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false)
          }],
        },
      }, [data[0] ?? [], ...data.slice(1)] as unknown as uPlot.AlignedData, el)
      plot.current.over.addEventListener('dblclick', () => zoom(undefined))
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
  }, [data, look, x, y])

  const xs = data[0] ?? []
  const index = at && at.index < xs.length ? at.index : undefined
  return (
    <div className="plot" ref={box} role="img" aria-label={label}>
      {index !== undefined && (
        <div className="plot-tip s11" style={at!.left > at!.width / 2 ? { right: at!.width - at!.left + 10 } : { left: at!.left + 10 }}>
          <span className="t2">{props.xText(xs[index]!, true)}</span>
          {lines.map((l, i) => (l.helper ? null : (
            <div key={i}>
              <i className="plot-key" style={{ background: l.color.startsWith('--') ? `var(${l.color})` : l.color }} />
              <span className="t2 el">{l.label}</span><span className="n">{data[i + 1]?.[index] == null ? '–' : props.yText(data[i + 1]![index]!)}</span>
            </div>
          )))}
        </div>
      )}
    </div>
  )
}
