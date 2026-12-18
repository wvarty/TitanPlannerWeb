import './status.css'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { nameAndUnit } from '@tpn/core/state/field-info.ts'
import { cx, EmptyState, Field } from '../../components/index.ts'
import { useAllFields, useUnits } from '../../stores/index.ts'
import { isLong, names, search, valueText } from './values.ts'

const Value = memo(function Value({ name, text, tip }: { name: string; text: string; tip: string }) {
  const long = isLong(name)
  // the number stays where there is no room for the name: battery_remaining2 to 9 differ in nothing else
  const cut = name.length - (/\d+$/.exec(name)?.[0].length ?? 0)
  return (
    <div className={cx('f', long && 'long')} role="listitem">
      <span className="k id s11 t2" data-tip={tip}><span className="el">{name.slice(0, cut)}</span>{name.slice(cut)}</span>
      <span className={cx('v', long && 'el')} data-tip={long && text ? text : undefined}>{text}</span>
    </div>
  )
})

const ROW = 30
const GAP = 10
const WIDTH = 134

type Found = { name: string; tip: string }
/** The rows in sight only: most of the 500 values change with every update. */
function Values({ found }: { found: readonly Found[] }) {
  const fields = useAllFields()
  const units = useUnits()
  const scroller = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(4)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const measure = () => {
      const grid = el.firstElementChild?.clientWidth
      if (grid) setCols(Math.max(1, Math.floor((grid + GAP) / (WIDTH + GAP))))
    }
    const observer = new ResizeObserver(measure)
    measure()
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const virtual = useVirtualizer({ count: Math.ceil(found.length / cols), getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 4 })
  const rows = virtual.getVirtualItems()
  const from = (rows[0]?.index ?? 0) * cols
  const to = ((rows.at(-1)?.index ?? -1) + 1) * cols
  return (
    <div className="list" ref={scroller} tabIndex={0} role="group" aria-label="Status values">
      <div style={{ height: virtual.getTotalSize() }}>
        <div className="grid" role="list" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))`, transform: `translateY(${rows[0]?.start ?? 0}px)` }}>
          {found.slice(from, to).map((f) => <Value key={f.name} {...f} text={valueText(f.name, fields[f.name], units)} />)}
        </div>
      </div>
    </div>
  )
}

/** Every value the vehicle's state has, five times a second. TP Controls/StatusControl.cs. */
export default function Status() {
  const units = useUnits()
  const [text, setText] = useState('')
  const found = useMemo(() => search(text, units).map((name) => ({ name, tip: nameAndUnit(name, units) })), [text, units])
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
