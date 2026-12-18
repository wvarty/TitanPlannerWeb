import './Row.css'
import './VirtualTable.css'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { cx } from './cx.ts'

export interface Column<R> {
  id: string
  header: ReactNode
  /** px; the first width when it can be changed */
  width: number
  /** takes what is left over */
  grow?: boolean
  align?: 'left' | 'right'
  render(row: R, index: number): ReactNode
  /** what to sort by; a column without it cannot be sorted */
  sort?: (row: R) => string | number | undefined
  resizable?: boolean
}
export interface Sort { column: string; descending: boolean }
export interface VirtualTableProps<R> {
  rows: readonly R[]
  columns: readonly Column<R>[]
  rowKey(row: R, index: number): string | number
  label: string
  rowHeight?: number
  selected?: string | number | undefined
  onSelect?: (row: R, index: number) => void
  /** Enter or a double click */
  onActivate?: (row: R, index: number) => void
  onRowContextMenu?: (row: R, e: MouseEvent) => void
  rowClass?: (row: R) => string | undefined
  initialSort?: Sort
  empty?: ReactNode
  /** these rows stand first, whatever the sort */
  pinned?: (row: R) => boolean
  /** widths that were kept, by column; one that isn't there has its own */
  widths?: Readonly<Record<string, number>>
  /** when a column was resized, to keep it; undefined puts it back (a double click) */
  onWidth?: (column: string, width: number | undefined) => void
  /** a key on the table itself, before its own: preventDefault keeps those from it */
  onKey?: (e: KeyboardEvent, row: R | undefined) => void
  ref?: Ref<VirtualTableHandle>
}
export interface VirtualTableHandle { focus(): void; scrollTo(key: string | number): void }
const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
/** Rows in order of one column; equal ones stay as they came, and those without a value go last either way. */
export function sortRows<R>(rows: readonly R[], by: (row: R) => string | number | undefined, descending: boolean): R[] {
  const d = descending ? -1 : 1
  return rows.map((r) => [by(r), r] as const).sort(([a], [b]) => {
    if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? 1 : -1
    return d * (typeof a === 'number' && typeof b === 'number' ? a - b : order.compare(String(a), String(b)))
  }).map(([, r]) => r)
}

/** A table of any length: only the rows in sight exist. It fills its parent, which must have a height. */
export function VirtualTable<R>({
  rows, columns, rowKey, label, rowHeight = 34, selected, onSelect, onActivate, onRowContextMenu, rowClass, initialSort, empty, pinned, widths: kept, onWidth, onKey, ref,
}: VirtualTableProps<R>) {
  const scroller = useRef<HTMLDivElement>(null)
  const [sort, setSort] = useState(initialSort)
  const [own, setWidths] = useState<Record<string, number>>({})
  const widths: Record<string, number | undefined> = { ...kept, ...own }
  const drag = useRef<{ id: string; from: number; width: number }>(undefined)
  const by = columns.find((c) => c.id === sort?.column)?.sort
  // a column's `sort` is a new function with each render: what it sorts by is the same
  const latest = useRef({ by, pinned })
  latest.current = { by, pinned }
  const shown = useMemo(() => {
    const { by, pinned } = latest.current
    const sorted = sort && by ? sortRows(rows, by, sort.descending) : rows
    return pinned && sorted !== rows ? [...sorted.filter(pinned), ...sorted.filter((r) => !pinned(r))] : sorted
  }, [rows, sort])
  const virtual = useVirtualizer({ count: shown.length, getScrollElement: () => scroller.current, estimateSize: () => rowHeight, overscan: 8, paddingStart: 30, scrollPaddingStart: 30 })
  useEffect(() => virtual.measure(), [virtual, rowHeight])

  const now = selected === undefined ? -1 : shown.findIndex((r, i) => rowKey(r, i) === selected)
  const keys = (e: KeyboardEvent) => {
    if (e.target !== scroller.current) return
    onKey?.(e, shown[now])
    if (e.defaultPrevented) return
    const page = Math.max(1, Math.floor((scroller.current.clientHeight - 30) / rowHeight) - 1)
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -shown.length, End: shown.length }[e.key]
    if (move !== undefined && onSelect) {
      const to = Math.max(0, Math.min(shown.length - 1, now + move))
      const row = shown[to]
      if (row === undefined) return
      onSelect(row, to)
      virtual.scrollToIndex(to)
    } else if (e.key === 'Enter' && shown[now] !== undefined) onActivate?.(shown[now], now)
    else return
    e.preventDefault()
  }
  useImperativeHandle(ref, () => ({
    focus: () => scroller.current?.focus({ preventScroll: true }),
    scrollTo(key) {
      const i = shown.findIndex((r, j) => rowKey(r, j) === key)
      if (i >= 0) virtual.scrollToIndex(i)
    },
  }))
  const box = (c: Column<R>) => ({ width: widths[c.id] ?? c.width, ...(c.grow && widths[c.id] === undefined ? { flex: `1 1 ${c.width}px` } : {}) })
  return (
    <div className="vt" style={{ background: 'inherit' }}>
      <div className="scroller" ref={scroller} role="grid" aria-label={label} aria-rowcount={shown.length + 1} tabIndex={0} onKeyDown={keys} style={{ background: 'inherit' }}>
        <div className="inner" role="presentation" style={{ height: virtual.getTotalSize(), background: 'inherit' }}>
          <div className="hd cap" role="row" aria-rowindex={1}>
            {columns.map((c) => {
              const on = sort?.column === c.id
              return (
                <span key={c.id} role="columnheader" aria-sort={on ? (sort.descending ? 'descending' : 'ascending') : undefined} className={cx('c', c.align === 'right' && 'r')} style={box(c)}>
                  {c.sort ? (
                    <button type="button" className="s el" tabIndex={-1} onClick={() => setSort(!on ? { column: c.id, descending: false } : sort.descending ? initialSort : { column: c.id, descending: true })}>{c.header}</button>
                  ) : <span className="el">{c.header}</span>}
                  {on && <Icon name={sort.descending ? 'down' : 'up'} size={11} />}
                  {c.resizable && (
                    <span
                      className="grip"
                      onPointerDown={(e) => {
                        drag.current = { id: c.id, from: e.clientX, width: e.currentTarget.parentElement?.offsetWidth ?? c.width }
                        e.currentTarget.setPointerCapture(e.pointerId)
                      }}
                      onPointerMove={(e) => {
                        const d = drag.current
                        if (d) setWidths((w) => ({ ...w, [d.id]: Math.max(30, d.width + e.clientX - d.from) }))
                      }}
                      onPointerUp={() => {
                        const id = drag.current?.id
                        drag.current = undefined
                        if (id === undefined || !onWidth || own[id] === undefined) return
                        onWidth(id, Math.round(own[id]))
                        setWidths({})
                      }}
                      onDoubleClick={() => {
                        setWidths(({ [c.id]: _, ...rest }) => rest)
                        onWidth?.(c.id, undefined)
                      }}
                    />
                  )}
                </span>
              )
            })}
          </div>
          {virtual.getVirtualItems().map((v) => {
            const row = shown[v.index]
            if (row === undefined) return null
            const key = rowKey(row, v.index)
            return (
              <div
                key={key} role="row" aria-rowindex={v.index + 2} aria-selected={onSelect ? key === selected : undefined} className={cx('row', key === selected && 'on', rowClass?.(row))}
                style={{ top: v.start, height: v.size }} onClick={() => onSelect?.(row, v.index)} onDoubleClick={() => onActivate?.(row, v.index)}
                onContextMenu={onRowContextMenu && ((e) => {
                  onSelect?.(row, v.index)
                  onRowContextMenu(row, e)
                })}
              >
                {columns.map((c) => <span key={c.id} role="gridcell" className={cx('c', c.align === 'right' && 'r')} style={box(c)}>{c.render(row, v.index)}</span>)}
              </div>
            )
          })}
        </div>
      </div>
      {/* over the whole table, headings and all, so that it is in the middle of it; they still take presses */}
      {shown.length === 0 && empty !== undefined && empty !== false && <div className="vt-empty">{empty}</div>}
    </div>
  )
}
