import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import type { LogRow } from '@tgcs/core/logs/query.ts'
import { cx } from '../components/index.ts'
import { services } from '../stores/index.ts'
import { firstRow, rowTime } from './model.ts'

const ROW = 24
const PAGE = 200
/** Chromium draws nothing taller than some 16 million pixels */
const TALLEST = 8_000_000

export interface TableHandle { /** to the row, and picks it */ show(row: number): void }
/** The log's messages, as many as there are: only the pages in sight are fetched. `types` of none is all of them. */
export function LogTable({ id, types, bootTime, onPick, ref }: { id: string; types: readonly string[]; bootTime: number | null; onPick(row: LogRow): void; ref?: Ref<TableHandle> }) {
  const box = useRef<HTMLDivElement>(null)
  const [first, setFirst] = useState(0)
  const [size, setSize] = useState({ rows: 10, total: 0 })
  const [pages, setPages] = useState<ReadonlyMap<number, LogRow[]>>(new Map())
  const [fields, setFields] = useState<Readonly<Record<string, string[]>>>({})
  const [picked, setPicked] = useState<number>()
  const asked = useRef(new Set<number>())
  const byCode = useRef(false)
  const { rows: seen, total } = size
  const most = () => Math.max(0, (box.current?.scrollHeight ?? 0) - (box.current?.clientHeight ?? 0))
  const last = Math.max(0, total - seen)

  const fetchPage = useEffectEvent((p: number) => {
    if (asked.current.has(p)) return
    asked.current.add(p)
    services.call('logs.rows', { id, types: [...types], from: p * PAGE, count: PAGE }).then((r) => {
      setSize((s) => (s.total === r.total ? s : { ...s, total: r.total }))
      setFields((f) => ({ ...f, ...r.fields }))
      setPages((was) => {
        const next = new Map(was).set(p, r.rows)
        // what was looked at long ago is asked for again
        if (next.size > 40) {
          const old = next.keys().next().value!
          next.delete(old)
          asked.current.delete(old)
        }
        return next
      })
    }).catch((e: unknown) => {
      asked.current.delete(p)
      console.warn('The log could not be read', e)
    })
  })
  useEffect(() => {
    const top = Math.floor(first / PAGE)
    const to = Math.floor((first + seen) / PAGE)
    // dragging the bar through a long log passes most of it
    const timer = setTimeout(() => {
      for (let p = top; p <= to; p++) fetchPage(p)
    }, pages.size === 0 ? 0 : 40)
    return () => clearTimeout(timer)
  }, [first, seen, pages.size])
  useEffect(() => {
    const el = box.current!
    const fit = () => setSize((s) => ({ ...s, rows: Math.max(1, Math.floor((el.clientHeight - ROW) / ROW)) }))
    const sizes = new ResizeObserver(fit)
    sizes.observe(el)
    return () => sizes.disconnect()
  }, [])

  const go = (row: number) => {
    const to = Math.max(0, Math.min(last, Math.round(row)))
    setFirst(to)
    byCode.current = true
    if (box.current) box.current.scrollTop = last ? (to / last) * most() : 0
  }
  const goLatest = useEffectEvent(go)
  useEffect(() => {
    const el = box.current!
    // a row at a time however much of the log a pixel of the bar is
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) return
      e.preventDefault()
      goLatest(Number(el.dataset['first']) + Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / ROW)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const rowOf = (i: number) => pages.get(Math.floor(i / PAGE))?.[i % PAGE]
  // a row asked for before the table knows how long it is: gone to once it does (Go to Line on a table just made)
  const wanted = useRef<number | undefined>(undefined)
  const pick = (i: number) => {
    setPicked(i)
    if (total === 0) wanted.current = i
    else if (i < first || i >= first + seen) go(i - Math.floor(seen / 2))
  }
  const pickWanted = useEffectEvent(() => {
    const i = wanted.current
    wanted.current = undefined
    if (i !== undefined) pick(Math.min(i, total - 1))
  })
  useEffect(() => {
    if (total > 0) pickWanted()
  }, [total])
  useImperativeHandle(ref, () => ({ show: pick }))
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: seen, PageUp: -seen, Home: -total, End: total }[e.key]
    const row = picked === undefined ? undefined : rowOf(picked)
    if (step !== undefined && total === 0) wanted.current = e.key === 'End' ? Infinity : 0
    else if (step !== undefined) pick(Math.max(0, Math.min(total - 1, (picked ?? first) + step)))
    else if (e.key === 'Enter' && row) onPick(row)
    else return
    e.preventDefault()
  }
  const head = fields[(picked === undefined ? undefined : rowOf(picked))?.type ?? types[0] ?? ''] ?? []
  const shown = Array.from({ length: Math.min(seen + 1, total - first) }, (_, i) => first + i)
  return (
    <div
      className="lb-table" ref={box} role="grid" aria-label="Messages of the log" aria-rowcount={total} tabIndex={0} onKeyDown={keys} data-first={first}
      onScroll={() => {
        if (byCode.current) byCode.current = false
        else setFirst(Math.round(firstRow(box.current!.scrollTop, most(), total, seen)))
      }}
    >
      <div style={{ height: Math.min(TALLEST, (total + 1) * ROW), width: 'max-content', minWidth: '100%' }}>
        <div className="in">
          <div className="r cap" role="row"><span className="no" role="columnheader">Line</span><span className="tm" role="columnheader">Time</span><span className="ty" role="columnheader">Message</span>{head.map((f, i) => <span key={i} role="columnheader" className="v">{f}</span>)}</div>
          {shown.map((i) => {
            const r = rowOf(i)
            return (
              <div key={i} role="row" aria-rowindex={i + 2} aria-selected={i === picked} className={cx('r n s12', i === picked && 'on')} onClick={() => setPicked(i)} onDoubleClick={() => r && onPick(r)}>
                {r ? <><span className="no t3" role="gridcell">{r.line + 1}</span><span className="tm t2" role="gridcell">{rowTime(r.timeMs, bootTime)}</span><span className="ty" role="gridcell">{r.type}</span>{r.values.map((v, j) => <span key={j} role="gridcell" className="v">{v}</span>)}</> : <span className="no t3">…</span>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
