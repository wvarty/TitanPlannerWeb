import './inspector.css'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Icon, LinkButton, showError, toast, useContextMenu } from '../../components/index.ts'
import { desktop } from '../../stores/index.ts'
import { fieldDef, fieldKeyName, fieldKeyTitle, fieldValues, type FieldKey } from './fields.ts'
import {
  clockText, csvName, csvOf, graphUnits, makeGraph, roomFor, smoothChoices, STATS_ROWS, timeTicks, type Sample,
} from './graph.ts'
import { Plot, type PlotLine } from './Plot.tsx'
import { graphNumber, holdRange } from './series-analysis.ts'
import { readings, watch } from './watch.ts'
import { ToolButtons, useGraphTools } from '../../plots/LiveGraph.tsx'

const REDRAW = 100
/** the app's line colors, in the order graphs take them */
export const lineColors = ['--cy', '--mg', '--gn', '--yl', '--vi', '--t1'] as const

function samplesOf(k: FieldKey, points: number): Sample[] {
  const f = fieldDef(k)
  if (!f) return []
  return readings(k.vehicle, k.message).slice(-points).flatMap((r) => {
    const values = fieldValues(f, r.data)
    return values ? [{ time: r.time, values }] : []
  })
}

/** What a graph follows: a field of a message, or a status value (fly/status). */
export interface Series {
  /** short, over the graph and in its file's name; another one starts the value axis afresh */
  name: string
  /** in full: its tip, and what the graph is called */
  title: string
  units: string
  /** what its lines are called, with a number for each element of an array */
  field: string
  /** Has at least so many readings kept until the returned function is called. */
  watch(points: number): () => void
  samples(points: number): Sample[]
  /** other than the last time once there is a new reading */
  stamp(): readonly unknown[]
}
const fieldSeries = (k: FieldKey): Series => ({
  name: fieldKeyName(k), title: fieldKeyTitle(k), units: fieldDef(k)?.units ?? '', field: k.field,
  watch: (points) => watch(k.vehicle, k.message, points),
  samples: (points) => samplesOf(k, points),
  stamp: () => {
    const list = readings(k.vehicle, k.message)
    return [list.at(-1), list.length]
  },
})

/** A live graph of one field, a line for each element of an array. TP MAVLinkFieldGraph.cs. */
export function FieldGraph({ k, onPopOut }: { k: FieldKey; onPopOut?: () => void }) {
  const series = useMemo(() => fieldSeries(k), [k])
  return <SeriesGraph series={series} onPopOut={onPopOut} />
}
/** The graph itself, of whatever it is given to follow. */
export function SeriesGraph({ series, onPopOut }: { series: Series; onPopOut?: (() => void) | undefined }) {
  const tools = useGraphTools(), { points, smooth, bestFit, derivative } = tools
  const [zoom, setZoom] = useState<[number, number]>()
  const [tick, redraw] = useReducer((n: number) => n + 1, 0)
  const held = useRef<{ of: string; range: [number, number] }>(undefined)
  const { name, title } = series

  useEffect(() => series.watch(points), [series, points])
  useEffect(() => {
    let drawn: readonly unknown[] = []
    const timer = setInterval(() => {
      const now = series.stamp()
      if (now.length === drawn.length && now.every((v, i) => v === drawn[i])) return
      drawn = now
      redraw()
    }, REDRAW)
    return () => clearInterval(timer)
  }, [series])

  const graph = useMemo(
    () => makeGraph(series.field, series.samples(points), { window: smoothChoices[smooth]!.window, bestFit, derivative }),
    // tick stands for the readings, which React does not see
    [series, points, smooth, bestFit, derivative, tick],
  )
  const units = graphUnits(series.units, derivative)
  const of = `${name} ${derivative}`
  const [low, high] = roomFor(graph.min, graph.max)
  const y = held.current?.of === of ? holdRange(...held.current.range, low, high) : ([low, high] as [number, number])
  useEffect(() => {
    if (graph.min <= graph.max) held.current = { of, range: y }
  })
  const first = graph.x[0] ?? 0, last = graph.x.at(-1) ?? 1
  const x: [number, number] = zoom ?? [first, Math.max(last, first + 1)]

  const several = graph.lines.length > 1
  const lines: PlotLine[] = [], data: (readonly (number | null)[])[] = [graph.x]
  const add = (column: readonly (number | null)[], line: PlotLine) => {
    lines.push(line)
    data.push(column)
  }
  graph.lines.forEach((l, i) => add(l.raw, { label: l.name, color: lineColors[i % lineColors.length]!, ...(l.smooth ? { width: 1, alpha: 80 / 255, helper: true } : {}) }))
  graph.lines.forEach((l, i) => l.smooth && add(l.smooth, { label: l.name, color: lineColors[i % lineColors.length]! }))
  graph.lines.forEach((l, i) => l.fit && add(l.fit, { label: l.name, color: lineColors[i % lineColors.length]!, width: 1.5, dash: [6, 4], helper: true }))

  const save = async () => {
    try {
      const saved = await desktop.call('file.save', { title: 'Save Data', name: csvName(name, Date.now()), filters: [{ name: 'CSV', extensions: ['csv'] }], text: csvOf(series.field, series.samples(points)) })
      if (saved) toast({ tone: 'success', title: 'Saved', text: saved.path })
    } catch (e) {
      await showError('Save Data As CSV', e)
    }
  }
  const menu = useContextMenu([{ label: 'Reset', disabled: !zoom, onSelect: () => setZoom(undefined) }, { label: 'Save Data As CSV…', disabled: graph.x.length === 0, onSelect: () => void save() }], 'Graph')

  return (
    <section className="tile grow col g6 field-graph" aria-label={title}>
      <div className="fx g8 wrap">
        <span className="id s12 el" data-tip={title}>{name}</span>
        <span className="t3 s11">{units}</span>
        <span className="grow" />
        <ToolButtons tools={tools} onCard />
        {onPopOut && <LinkButton className="s12 fx g4" onClick={onPopOut}><Icon name="pop" size={13} />Pop out</LinkButton>}
      </div>
      {several && (
        <div className="fx g12 wrap s11 t2">
          {graph.lines.map((l, i) => <span key={l.name} className="fx g6"><i className="plot-key" style={{ background: `var(${lineColors[i % lineColors.length]})` }} />{l.name}</span>)}
        </div>
      )}
      <div className="col grow plot-box" tabIndex={0} role="group" aria-label={`Graph of ${title}. Its menu resets the view and saves the data.`} onContextMenu={menu.onContextMenu}>
        <Plot
          label={`${name}, the last ${graph.x.length} readings`} lines={lines} data={data} x={x} y={y} onZoom={setZoom}
          xText={clockText} yText={graphNumber} xTicks={(a, b) => timeTicks(a, b, -new Date().getTimezoneOffset() * 60)}
        />
      </div>
      {menu.menu}
      {several ? (
        <div className="col g2 s12">
          {graph.lines.slice(0, STATS_ROWS).map((l) => (
            <div className="fx g12 nw" key={l.name}>
              <span className="id t2">{l.name}</span>
              {l.stats.length ? l.stats.map((s) => <span key={s.name}><span className="t3 s11">{s.name} </span><span className="n">{s.value}</span></span>) : <span className="t3">No readings</span>}
            </div>
          ))}
          {graph.lines.length > STATS_ROWS && <span className="t3 s11">and {graph.lines.length - STATS_ROWS} more</span>}
        </div>
      ) : (
        <div className="fx g20 wrap">
          {graph.lines[0]?.stats.length ? graph.lines[0].stats.map((s) => <div className="col" key={s.name}><span className="n s15 nw">{s.value}</span><span className="cap">{s.name}</span></div>) : <span className="t3 s12">No readings</span>}
        </div>
      )}
    </section>
  )
}
