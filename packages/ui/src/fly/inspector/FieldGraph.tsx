import './inspector.css'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { formatG } from '@tpn/core/mission/dotnet.ts'
import { Button, cx, Icon, LinkButton, MenuButton, NumberField, showError, toast, useContextMenu } from '../../components/index.ts'
import { desktop, useSetting } from '../../stores/index.ts'
import { fieldDef, fieldKeyName, fieldKeyTitle, fieldValues, type FieldKey } from './fields.ts'
import {
  clockText, csvName, csvOf, DEFAULT_POINTS, graphUnits, keptPoints, makeGraph, MAX_POINTS, MIN_POINTS, roomFor, smoothChoice, smoothChoices, STATS_ROWS, timeTicks, type Sample,
} from './graph.ts'
import { Plot, type PlotLine } from './Plot.tsx'
import { holdRange } from './series-analysis.ts'
import { readings, watch } from './watch.ts'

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

/** A live graph of one field, a line for each element of an array. TP MAVLinkFieldGraph.cs. */
export function FieldGraph({ k, onPopOut }: { k: FieldKey; onPopOut?: () => void }) {
  const [savedPoints, setPoints] = useSetting('MAVLinkInspector_GraphPoints', DEFAULT_POINTS)
  const [savedSmooth, setSmooth] = useSetting('MAVLinkInspector_GraphSmooth', 0)
  const [bestFit, setBestFit] = useSetting('MAVLinkInspector_GraphBestFit', false)
  const [derivative, setDerivative] = useState(false)
  const [zoom, setZoom] = useState<[number, number]>()
  const [tick, redraw] = useReducer((n: number) => n + 1, 0)
  const held = useRef<{ of: string; range: [number, number] }>(undefined)
  const points = keptPoints(savedPoints), smooth = smoothChoice(savedSmooth)
  const name = fieldKeyName(k)

  useEffect(() => watch(k.vehicle, k.message, points), [k.vehicle, k.message, points])
  useEffect(() => {
    let drawn: unknown, length = 0
    const timer = setInterval(() => {
      const list = readings(k.vehicle, k.message)
      if (list.at(-1) === drawn && list.length === length) return
      drawn = list.at(-1)
      length = list.length
      redraw()
    }, REDRAW)
    return () => clearInterval(timer)
  }, [k.vehicle, k.message])

  const graph = useMemo(
    () => makeGraph(k.field, samplesOf(k, points), { window: smoothChoices[smooth]!.window, bestFit, derivative }),
    // tick stands for the readings, which React does not see
    [k, points, smooth, bestFit, derivative, tick],
  )
  const units = graphUnits(fieldDef(k)?.units ?? '', derivative)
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
      const saved = await desktop.call('file.save', { title: 'Save Data', name: csvName(name, Date.now()), filters: [{ name: 'CSV', extensions: ['csv'] }], text: csvOf(k.field, samplesOf(k, points)) })
      if (saved) toast({ tone: 'success', title: 'Saved', text: saved.path })
    } catch (e) {
      await showError('Save Data As CSV', e)
    }
  }
  const menu = useContextMenu([{ label: 'Reset', disabled: !zoom, onSelect: () => setZoom(undefined) }, { label: 'Save Data As CSV…', disabled: graph.x.length === 0, onSelect: () => void save() }], 'Graph')

  return (
    <section className="tile grow col g6 field-graph" aria-label={fieldKeyTitle(k)}>
      <div className="fx g8 wrap">
        <span className="id s12 el" data-tip={fieldKeyTitle(k)}>{name}</span>
        <span className="t3 s11">{units}</span>
        <span className="grow" />
        <MenuButton
          className={cx('btn sm', smooth > 0 && 'lit')} label="Averages each reading with those around it, to show the trend under the noise. The readings stay faint behind it."
          entries={smoothChoices.map((c, i) => ({ label: c.name, checked: i === smooth, onSelect: () => setSmooth(i) }))}
        >
          {`Smooth: ${smoothChoices[smooth]!.name}`}
        </MenuButton>
        <Button size="small" className={cx(bestFit && 'lit')} aria-pressed={bestFit} tip="The straight line of best fit through the readings shown. Its slope, the change per second, is under the graph." onClick={() => setBestFit(!bestFit)}>Best fit</Button>
        <Button size="small" className={cx(derivative && 'lit')} aria-pressed={derivative} tip="Graphs how fast the value changes, per second, in place of the value." onClick={() => setDerivative(!derivative)}>Derivative</Button>
        <NumberField value={points} onChange={setPoints} min={MIN_POINTS} max={MAX_POINTS} step={50} decimals={0} onCard small width={58} aria-label="Points: how many readings the graph keeps" />
        {onPopOut && <LinkButton className="s12 fx g4" onClick={onPopOut}><Icon name="pop" size={13} />Pop out</LinkButton>}
      </div>
      {several && (
        <div className="fx g12 wrap s11 t2">
          {graph.lines.map((l, i) => <span key={l.name} className="fx g6"><i className="plot-key" style={{ background: `var(${lineColors[i % lineColors.length]})` }} />{l.name}</span>)}
        </div>
      )}
      <div className="col grow plot-box" tabIndex={0} role="group" aria-label={`Graph of ${fieldKeyTitle(k)}. Its menu resets the view and saves the data.`} onContextMenu={menu.onContextMenu}>
        <Plot
          label={`${name}, the last ${graph.x.length} readings`} lines={lines} data={data} x={x} y={y} onZoom={setZoom}
          xText={clockText} yText={(v) => formatG(v, 7)} xTicks={(a, b) => timeTicks(a, b, -new Date().getTimezoneOffset() * 60)}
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
