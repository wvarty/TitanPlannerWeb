import './status.css'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { nameAndUnit } from '@tpn/core/state/field-info.ts'
import { cx, EmptyState, Field } from '../../components/index.ts'
import { useAllFields, useUnits } from '../../stores/index.ts'
import { lines, unitOf } from './groups.ts'
import { isLong, isNothing, names, search, shownText, valueText } from './values.ts'

/** `about`: TP's description, with the unit. `full`: the value with all its digits. */
const Value = memo(function Value({ name, text, full, unit, about }: { name: string; text: string; full: string; unit: string; about: string }) {
  const nothing = isNothing(text)
  // the number stays where there is no room for the name: battery_remaining2 to 9 differ in nothing else
  const cut = name.length - (/\d+$/.exec(name)?.[0].length ?? 0)
  return (
    <div className={cx('value', isLong(name) && 'long', nothing && 'nothing')} role="listitem" data-tip={[about === name ? name : `${name}: ${about}`, text !== full && full].filter(Boolean).join('\n')}>
      <span className="name id"><span className="el">{name.slice(0, cut)}</span>{name.slice(cut)}</span>
      <span className="now"><b>{text || '–'}</b>{unit && text && <i>{unit}</i>}</span>
    </div>
  )
})

const PILL = 32, HEADING = 34, GAP = 6, WIDTH = 172

/** The rows in sight only: most of the 500 values change with every update. */
function Values({ found }: { found: readonly string[] }) {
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
  // the headings are somewhere else with another number of columns
  useLayoutEffect(() => { virtual.measure() }, [virtual, all])
  return (
    <div className="list" ref={scroller} tabIndex={0} role="group" aria-label="Status values">
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map(({ index, start }) => {
          const line = all[index]!, style = { transform: `translateY(${start}px)` }
          return 'names' in line
            ? <div key={index} className="values" role="list" aria-label={line.title} style={{ ...style, gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>
              {line.names.map((n) => <Value key={n} name={n} text={shownText(n, fields[n], units)} full={valueText(n, fields[n], units)} {...about.get(n)!} />)}
            </div>
            : <h3 key={index} className="group" style={style}>{line.title}<span className="n t3">{line.count}</span></h3>
        })}
      </div>
    </div>
  )
}

/** Every value the vehicle's state has, five times a second. TP Controls/StatusControl.cs. */
export default function Status() {
  const units = useUnits()
  const [text, setText] = useState('')
  const found = useMemo(() => search(text, units), [text, units])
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
      {found.length ? <Values key={text} found={found} /> : <EmptyState icon="search" title="Nothing found">No status value has “{text.trim()}” in its name.</EmptyState>}
    </div>
  )
}
