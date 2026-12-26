import './multiplot.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { formatPlots, parsePlots, plotCells, plotColumns, plotId, type Plotted } from '@tgcs/core/plots/multi-plot.ts'
import { Button, confirm, cx, Dialog, EmptyState, Field, IconButton } from '../../components/index.ts'
import { watch } from '../../fly/inspector/watch.ts'
import { followStatus, LiveGraph, ToolButtons, useGraphTools, type GraphTools } from '../../plots/index.ts'
import { link, readSetting, useSelectedVehicle, useSetting, useUnits, useVehicleList } from '../../stores/index.ts'
import { useCustomNames } from '../checklist/cells.tsx'
import { keyOf, offers, pick, searchOffers, sourceOf, textOf, type Offer } from './source.ts'

const KEY = 'MultiPlot_Graphs'
const GAP = 6

/** Multi Plot: graphs of Status values and MAVLink fields, laid out to fit. TP Controls/MultiPlot.cs. */
export default function MultiPlot() {
  const [saved, setSaved] = useSetting(KEY, '')
  const list = useMemo(() => parsePlots(saved), [saved])
  const tools = useGraphTools(parsePlots(readSetting(KEY, '')).some((p) => p.derivative))
  const [adding, setAdding] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = area.current!
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const save = (next: readonly Plotted[], derivative = tools.derivative) => setSaved(formatPlots(next.map((p) => ({ ...p, derivative }))))
  const all: GraphTools = { ...tools, setDerivative: (on) => {
    tools.setDerivative(on)
    save(list, typeof on === 'function' ? on(tools.derivative) : on)
  } }
  const add = (more: readonly Plotted[]) => {
    const have = new Set(list.map(plotId))
    save([...list, ...more.filter((p) => !have.has(plotId(p)))])
  }
  const removeAll = async () => {
    if (await confirm({ title: 'Multi Plot', text: `Remove ${list.length === 1 ? 'the one item' : `all ${list.length} items`} of data?`, action: 'Remove', danger: true })) save([])
  }
  const cells = plotCells(list.length, { left: 0, top: 0, right: size.width, bottom: size.height }, plotColumns(list.length, size, GAP), GAP)
  return (
    <div className="multiplot col g10">
      <div className="fx g6 wrap">
        <Button size="small" variant="primary" onClick={() => setAdding(true)}>Add Data</Button>
        <Button size="small" disabled={!list.length} onClick={() => void removeAll()}>Remove All</Button>
        <span className="grow" />
        <ToolButtons tools={all} />
      </div>
      <div className="grow rel" ref={area}>
        {list.length === 0 && <EmptyState icon="chart" title="No data yet">Add Data picks Status values and MAVLink fields to plot, each laid out to fit the window as you add it.</EmptyState>}
        {list.map((p, i) => {
          const c = cells[i]!
          return <div key={plotId(p)} className="abs col" style={{ left: c.left, top: c.top, width: c.right - c.left, height: c.bottom - c.top }}><One plot={p} color={i} tools={tools} onRemove={() => save(list.filter((o) => o !== p))} /></div>
        })}
      </div>
      {adding && <Picker onAdd={add} onClose={() => setAdding(false)} />}
    </div>
  )
}
function One({ plot, color, tools, onRemove }: { plot: Plotted; color: number; tools: GraphTools; onRemove(): void }) {
  const units = useUnits(), custom = useCustomNames(), selected = useSelectedVehicle(), vehicles = useVehicleList()
  const key = 'status' in plot ? undefined : keyOf(plot, vehicles, selected)
  const status = 'status' in plot ? plot.status : undefined
  useEffect(() => (status === undefined ? undefined : followStatus([status])), [status])
  const { vehicle, message } = key ?? {}
  useEffect(() => (vehicle !== undefined && message !== undefined ? watch(vehicle, message, tools.points) : undefined), [vehicle, message, tools.points])
  const text = textOf(plot, units, custom, selected)
  const of = JSON.stringify([plotId(plot), text, key])
  // all of them are new objects with every render
  const source = useMemo(() => sourceOf(plot, text, key), [of])
  return (
    <section className="tile grow col g6" aria-label={text.tip}>
      <LiveGraph source={source} tools={tools} label={text.tip} color={color}>
        {(graph, body) => {
          const one = graph.lines.length === 1 ? graph.lines[0] : undefined
          return <>
            <div className="fx g8">
              <span className="id s12 el" data-tip={text.tip}>{text.title}</span>
              <span className="s11 t3 nw">{tools.derivative ? (text.units ? `${text.units}/s` : 'per second') : text.units}</span>
              <span className="grow" />
              <span className="n s15 nw">{one?.stats[0]?.value}</span>
              <IconButton icon="x" iconSize={13} label={`Remove ${text.title}`} data-tip="Remove" style={{ width: 22, height: 22 }} onClick={onRemove} />
            </div>
            {body}
            <div className="plot-stats s11">
              {graph.x.length > 0 && graph.lines.slice(0, 4).map((l, i) => (
                <div className="fx g10 nw" key={i}>
                  {graph.lines.length > 1 && <span className="id t2">{source.names[i]}</span>}
                  {l.stats.slice(one ? 1 : 0).map((s) => <span key={s.name}><span className="t3">{s.name} </span><span className="n">{s.value}</span></span>)}
                </div>
              ))}
              {graph.lines.length > 4 && <span className="t3">and {graph.lines.length - 4} more</span>}
            </div>
          </>
        }}
      </LiveGraph>
    </section>
  )
}

/** Add Data. TP Controls/MultiPlotPicker.cs. */
function Picker({ onAdd, onClose }: { onAdd(list: readonly Plotted[]): void; onClose(): void }) {
  const vehicles = useVehicleList(), custom = useCustomNames()
  const [heard, setHeard] = useState<Parameters<typeof offers>[0]>([])
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<{ rows: ReadonlySet<number>; at: number; from: number }>({ rows: new Set(), at: -1, from: -1 })
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let on = true
    void Promise.all(vehicles.map(async (vehicle) => ({ vehicle, msgids: await link.call('inspector.rates', { vehicle: vehicle.key }).then((r) => r.map((m) => m.msgid), () => []) }))).then((h) => on && setHeard(h))
    return () => { on = false }
  }, [vehicles])
  const found = useMemo(() => searchOffers(offers(heard, custom), search), [heard, custom, search])
  const virtual = useVirtualizer({ count: found.length, getScrollElement: () => box.current, estimateSize: () => 28, overscan: 8 })
  const done = (rows: readonly Offer[]) => {
    if (!rows.length) return
    onAdd(rows.map((o) => o.plot))
    onClose()
  }
  const selected = [...chosen.rows].sort((a, b) => a - b).flatMap((i) => found[i] ?? [])
  const enter = () => done(selected.length ? selected : found.slice(0, 1))
  const move = (to: number, range: boolean) => {
    const at = Math.max(0, Math.min(found.length - 1, to))
    const from = range && chosen.from >= 0 ? chosen.from : at
    setChosen({ rows: pick(chosen.rows, at, from, { toggle: false, range }), at, from })
    virtual.scrollToIndex(at)
  }
  return (
    <Dialog title="Add Data" width={620} onClose={onClose} footer={<><Button variant="primary" disabled={!found.length} onClick={enter}>Add</Button><Button onClick={onClose}>Cancel</Button><span className="t3 s12">Ctrl or Shift to choose several</span></>}>
      <Field
        onCard icon="search" autoFocus placeholder="Search Status values and MAVLink fields" aria-label="Search Status values and MAVLink fields" value={search}
        onChange={(s) => {
          setSearch(s)
          setChosen({ rows: new Set(), at: -1, from: -1 })
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') enter()
          else if (e.key === 'ArrowDown' && found.length) {
            box.current?.focus()
            move(Math.max(0, chosen.at), false)
          } else return
          e.preventDefault()
        }}
      />
      <div
        className="offers scroll" ref={box} tabIndex={0} role="listbox" aria-multiselectable="true" aria-label="Data" aria-activedescendant={chosen.at >= 0 ? `offer-${chosen.at}` : undefined}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') move(chosen.at + (e.key === 'ArrowDown' ? 1 : -1), e.shiftKey)
          else if (e.key === 'Enter') enter()
          else return
          e.preventDefault()
        }}
      >
        {found.length === 0 && <p className="t2">Nothing has these words.</p>}
        <div className="rel" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((row) => {
            const i = row.index, on = chosen.rows.has(i)
            return (
              <div
                key={plotId(found[i]!.plot)} id={`offer-${i}`} role="option" aria-selected={on} className={cx('offer el', on && 'on')} style={{ top: row.start }}
                onClick={(e) => setChosen((c) => ({ rows: pick(c.rows, i, c.from, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey }), at: i, from: e.shiftKey && c.from >= 0 ? c.from : i }))}
                onDoubleClick={() => done([found[i]!])}
              >
                {found[i]!.text}
              </div>
            )
          })}
        </div>
      </div>
    </Dialog>
  )
}
