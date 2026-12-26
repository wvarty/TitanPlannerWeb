import './status.css'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { nameAndUnit } from '@tgcs/core/state/field-info.ts'
import { cx, Dialog, EmptyState, Field, Splitter } from '../../components/index.ts'
import { followStatus, recorder } from '../../plots/index.ts'
import { useAllFields, useUnits } from '../../stores/index.ts'
import { closeWindow, showNode } from '../../windows/WindowHost.tsx'
import { SeriesGraph, type Series } from '../inspector/FieldGraph.tsx'
import { lines, unitOf } from './groups.ts'
import { isGraphable, isLong, isNothing, names, search, shownText, valueText } from './values.ts'

/** `about`: TP's description, with the unit. `full`: the value with all its digits. `on`: the one that is picked, whose graph is beside the list. */
const Value = memo(function Value({ name, text, full, unit, about, on, onPick }: { name: string; text: string; full: string; unit: string; about: string; on: boolean; onPick(name: string | undefined): void }) {
  const nothing = isNothing(text)
  // the number stays where there is no room for the name: battery_remaining2 to 9 differ in nothing else
  const cut = name.length - (/\d+$/.exec(name)?.[0].length ?? 0)
  return (
    <div
      className={cx('value', isLong(name) && 'long', nothing && 'nothing', on && 'on')} role="listitem" aria-current={on || undefined} data-tip={[about === name ? name : `${name}: ${about}`, text !== full && full].filter(Boolean).join('\n')}
      // a press picks it and another lets it go; one that ends a selection of its text is for the text
      onClick={() => { if (!window.getSelection()?.toString()) onPick(on ? undefined : name) }}
    >
      <span className="name id"><span className="el">{name.slice(0, cut)}</span>{name.slice(cut)}</span>
      <span className="now"><b>{text || '–'}</b>{unit && text && <i>{unit}</i>}</span>
    </div>
  )
})

const PILL = 32, HEADING = 34, GAP = 6, WIDTH = 172

/** The rows in sight only: most of the 500 values change with every update. */
function Values({ found, current, onPick }: { found: readonly string[]; current: string | undefined; onPick(name: string | undefined): void }) {
  const fields = useAllFields()
  const units = useUnits()
  const scroller = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(4)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => {
      const width = el.firstElementChild?.clientWidth
      if (width) setCols(Math.max(1, Math.floor((width + GAP) / (WIDTH + GAP))))
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const all = useMemo(() => lines(found, cols), [found, cols])
  const about = useMemo(() => new Map(found.map((n) => [n, { unit: unitOf(n, units), about: nameAndUnit(n, units) }])), [found, units])
  const virtual = useVirtualizer({ count: all.length, getScrollElement: () => scroller.current, estimateSize: (i) => ('names' in all[i]! ? PILL : HEADING), overscan: 4 })
  const picked = useRef(current)
  useLayoutEffect(() => { picked.current = current })
  // the headings are somewhere else with another number of columns, and so is the one that is picked: it stays in sight
  useLayoutEffect(() => {
    virtual.measure()
    const at = all.findIndex((l) => 'names' in l && picked.current !== undefined && l.names.includes(picked.current))
    if (at >= 0) virtual.scrollToIndex(at, { align: 'center' })
  }, [virtual, all])
  // with one picked the arrows go from it to those around it, as in the inspector's list; without one they scroll
  const keys = (e: KeyboardEvent) => {
    if (current === undefined) return
    const rows = all.flatMap((l, index) => ('names' in l ? [{ index, names: l.names }] : []))
    const r = rows.findIndex((row) => row.names.includes(current)), c = rows[r]?.names.indexOf(current) ?? 0
    const flat = rows.flatMap((row) => row.names), i = flat.indexOf(current)
    const to = e.key === 'Escape' ? [undefined] : e.key === 'ArrowLeft' ? [flat[i - 1]] : e.key === 'ArrowRight' ? [flat[i + 1]]
      : e.key === 'ArrowUp' ? [rows[r - 1]?.names[Math.min(c, rows[r - 1]!.names.length - 1)]] : e.key === 'ArrowDown' ? [rows[r + 1]?.names[Math.min(c, rows[r + 1]!.names.length - 1)]] : undefined
    if (!to) return
    e.preventDefault()
    const [name] = to
    if (name === undefined && e.key !== 'Escape') return
    onPick(name)
    const row = rows.find((x) => name !== undefined && x.names.includes(name))
    if (row) virtual.scrollToIndex(row.index, { align: 'auto' })
  }
  return (
    <div className="list" ref={scroller} tabIndex={0} role="group" aria-label="Status values" onKeyDown={keys}>
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map(({ index, start }) => {
          const line = all[index]!, style = { transform: `translateY(${start}px)` }
          return 'names' in line
            ? <div key={index} className="values" role="list" aria-label={line.title} style={{ ...style, gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>
              {line.names.map((n) => <Value key={n} name={n} text={shownText(n, fields[n], units)} full={valueText(n, fields[n], units)} {...about.get(n)!} on={n === current} onPick={onPick} />)}
            </div>
            : <h3 key={index} className="group" style={style}>{line.title}<span className="n t3">{line.count}</span></h3>
        })}
      </div>
    </div>
  )
}

/** A value's graph, the inspector's own: of the selected vehicle's readings, which TP's graph takes 20 times a second (MAVLinkFieldGraph.cs SampleStatus). */
function StatusGraph({ name, onPopOut }: { name: string; onPopOut?: () => void }) {
  const units = useUnits()
  const series = useMemo((): Series => {
    const about = nameAndUnit(name, units)
    return {
      name, title: about === name ? name : `${name}: ${about}`, units: unitOf(name, units), field: name,
      watch: () => followStatus([name]),
      samples: (points) => recorder.last([name], points),
      stamp: () => [recorder.times.at(-1), recorder.times.length],
    }
  }, [name, units])
  return <SeriesGraph series={series} onPopOut={onPopOut} />
}
/** In a window of its own, which goes on when the tab shows something else: as the inspector's. */
function showGraph(name: string): void {
  const id = `graph:status ${name}`
  showNode(id, (at) => (
    <Dialog title={name} width={720} modal={false} at={at} onClose={() => closeWindow(id)}>
      <div className="col graph-window"><StatusGraph name={name} /></div>
    </Dialog>
  ))
}

/**
 * Every value the vehicle's state has, five times a second. TP Controls/StatusControl.cs. One that is pressed has its graph
 * beside the list, as a field of the inspector's has: ours, TP's status has none.
 */
export default function Status() {
  const units = useUnits()
  const [text, setText] = useState('')
  const [current, setCurrent] = useState<string>()
  const [shape, setShape] = useState({ across: false, size: 250 })
  const box = useRef<HTMLDivElement>(null)
  const found = useMemo(() => search(text, units), [text, units])
  useEffect(() => {
    const el = box.current
    if (!el) return
    // beside the list where there is clearly more width than height, with a little over half of it: the inspector's rule
    const fit = () => {
      const across = el.clientWidth > el.clientHeight * 1.2
      setShape({ across, size: Math.round((across ? el.clientWidth : el.clientHeight) * 0.55) })
    }
    fit()
    const sizes = new ResizeObserver(fit)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [])
  // words and dates are picked as the others are, and have nothing to graph
  const graphed = current !== undefined && isGraphable(current) ? current : undefined
  const list = found.length
    ? <Values key={`list ${text}`} found={found} current={current} onPick={setCurrent} />
    : <EmptyState key="none" icon="search" title="Nothing found">No status value has “{text.trim()}” in its name.</EmptyState>
  return (
    <div className="status-tab">
      <div className="fx g6">
        <Field
          className="grow" style={{ height: 28 }} onCard icon="search" clearable value={text} onChange={setText} placeholder="Search the status values" aria-label="Search the status values"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !text) return
            e.preventDefault()
            setText('')
          }}
        />
        <span className="n s12 t3" aria-live="polite">{found.length} of {names.length}</span>
      </div>
      <div className="col grow box" ref={box}>
        {graphed ? (
          <Splitter key={String(shape.across)} id={shape.across ? 'StatusAcross' : 'StatusDown'} direction={shape.across ? 'across' : 'down'} sized="second" initial={shape.size} min={shape.across ? 260 : 190} minOther={shape.across ? 220 : 90} label="Size of the graph">
            {[list, <StatusGraph key={graphed} name={graphed} onPopOut={() => showGraph(graphed)} />]}
          </Splitter>
        ) : list}
      </div>
    </div>
  )
}
