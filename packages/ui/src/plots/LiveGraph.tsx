import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, cx, MenuButton, NumberField, showError, toast, useContextMenu } from '../components/index.ts'
import { csvName, csvOf, DEFAULT_POINTS, graphUnits, keptPoints, makeGraph, MAX_POINTS, MIN_POINTS, roomFor, smoothChoice, smoothChoices, timeTicks, type Graph, type Sample } from '../fly/inspector/graph.ts'
import { graphNumber, holdRange, valueSteps } from '../fly/inspector/series-analysis.ts'
import { desktop, useSetting } from '../stores/index.ts'
import { plotColor, plotDash, type Column, type Range } from './scale.ts'
import { TimePlot, type PlotSeries } from './TimePlot.tsx'

/** How the graphs are drawn, the same for all of them and kept (but for the derivative). TP MAVLinkFieldGraph.cs. */
export function useGraphTools(startDerivative = false) {
  const [savedPoints, setPoints] = useSetting('MAVLinkInspector_GraphPoints', DEFAULT_POINTS)
  const [savedSmooth, setSmooth] = useSetting('MAVLinkInspector_GraphSmooth', 0)
  const [bestFit, setBestFit] = useSetting('MAVLinkInspector_GraphBestFit', false)
  const [derivative, setDerivative] = useState(startDerivative)
  return { points: keptPoints(savedPoints), smooth: smoothChoice(savedSmooth), bestFit, derivative, setPoints, setSmooth, setBestFit, setDerivative }
}
export type GraphTools = ReturnType<typeof useGraphTools>

/** `onCard`: on a card's ground */
export const ToolButtons = ({ tools, onCard = false }: { tools: GraphTools; onCard?: boolean }) => (
  <>
    <MenuButton
      className={cx('btn sm', tools.smooth > 0 && 'lit')} label="Smooth: averages each reading with those around it, to show the trend under the noise. The readings stay faint behind it."
      entries={smoothChoices.map((c, i) => ({ label: c.name, checked: i === tools.smooth, onSelect: () => tools.setSmooth(i) }))}
    >
      {tools.smooth ? `Smooth: ${smoothChoices[tools.smooth]!.name}` : 'Smooth'}
    </MenuButton>
    <Button size="small" className={cx(tools.bestFit && 'lit')} aria-pressed={tools.bestFit} tip="The straight line of best fit through the readings shown." onClick={() => tools.setBestFit(!tools.bestFit)}>Best fit</Button>
    <Button size="small" className={cx(tools.derivative && 'lit')} aria-pressed={tools.derivative} tip="Graphs how fast the value changes, per second, in place of the value." onClick={() => tools.setDerivative(!tools.derivative)}>Derivative</Button>
    <NumberField value={tools.points} onChange={tools.setPoints} min={MIN_POINTS} max={MAX_POINTS} step={50} decimals={0} small onCard={onCard} width={112} start="Points" aria-label="Points" data-tip="How many readings the graph keeps." />
  </>
)

export interface LiveSource {
  /** another one starts the value axis afresh */
  id: string
  /** what its file is called */
  file: string
  /** the lines' names; one line for each */
  names: readonly string[]
  units: string
  samples(points: number): Sample[]
}
export async function saveCsv(source: LiveSource, points: number): Promise<void> {
  try {
    // csvOf numbers the lines of an array; these have names
    const text = csvOf('', source.samples(points)).replace(/^[^\r\n]*/, ['time', ...source.names].map((n) => (/[",]/.test(n) ? `"${n.replaceAll('"', '""')}"` : n)).join(','))
    const saved = await desktop.call('file.save', { title: 'Save Data', name: csvName(source.file, Date.now()), filters: [{ name: 'CSV files', extensions: ['csv'] }], text })
    if (saved) toast({ tone: 'success', title: 'Saved', text: saved.path })
  } catch (e) {
    await showError('Couldn’t save the data', e)
  }
}
/** The fifth of the time at most goes into drawing, however many readings there are. */
function useLive<T>(make: () => T, deps: string): T {
  const [value, setValue] = useState(make)
  const latest = useRef(make)
  useEffect(() => { latest.current = make })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const run = () => {
      const start = performance.now()
      setValue(latest.current())
      timer = setTimeout(run, Math.max(100, 5 * (performance.now() - start)))
    }
    run()
    return () => clearTimeout(timer)
  }, [deps])
  return value
}

const ticks = (from: number, to: number) => timeTicks(from, to, -new Date().getTimezoneOffset() * 60)

/** A graph that follows its source. `children` gets what is drawn, for a title or a legend, and the plot to put by it. */
export function LiveGraph({ source, tools, label, color = 0, children }: {
  source: LiveSource; tools: Pick<GraphTools, 'points' | 'smooth' | 'bestFit' | 'derivative'>; label: string; color?: number; children?: (graph: Graph, plot: ReactNode) => ReactNode
}) {
  const { points, smooth, bestFit, derivative } = tools
  const held = useRef<{ of: string; range: Range }>(undefined)
  const of = `${source.id} ${derivative}`
  const { graph, y } = useLive(() => {
    const graph = makeGraph('', source.samples(points), { window: smoothChoices[smooth]!.window, bestFit, derivative })
    const [low, high] = roomFor(graph.min, graph.max)
    const y: Range = held.current?.of === of ? holdRange(...held.current.range, low, high) : [low, high]
    if (graph.min <= graph.max) held.current = { of, range: y }
    return { graph, y }
  }, `${of} ${points} ${smooth} ${bestFit}`)
  const [view, setView] = useState<Range>()

  const { series, data } = useMemo(() => {
    const series: PlotSeries[] = [], data: Column[] = [graph.x]
    const add = (column: Column, s: PlotSeries) => {
      series.push(s)
      data.push(column)
    }
    graph.lines.forEach((l, i) => {
      const look = { label: source.names[i] ?? l.name, color: plotColor(color + i), dash: plotDash(i) }
      add(l.raw, { ...look, ...(l.smooth && { width: 1, alpha: 80 / 255, helper: true }) })
      if (l.smooth) add(l.smooth, look)
      if (l.fit) add(l.fit, { ...look, width: 1.5, dash: [6, 4], helper: true })
    })
    return { series, data }
  }, [graph, source.names, color])
  const units = graphUnits(source.units, derivative)
  const menu = useContextMenu([
    { label: 'Reset', disabled: !view, onSelect: () => setView(undefined) },
    { label: 'Save Data As CSV…', disabled: graph.x.length === 0, onSelect: () => void saveCsv(source, points) },
  ], 'Graph')
  const plot = graph.x.length === 0 ? <div className="grow live-plot none t3 s12">{derivative ? 'No changes to graph yet' : 'No readings yet'}</div> : (
    <div className="col grow live-plot" onContextMenu={menu.onContextMenu}>
      <TimePlot label={`${label}, the last ${graph.x.length} readings${units && ` in ${units}`}`} series={series} data={data} left={y} view={view} onView={setView} yText={graphNumber} ySteps={valueSteps} xTicks={ticks} />
      {menu.menu}
    </div>
  )
  return children ? children(graph, plot) : plot
}
