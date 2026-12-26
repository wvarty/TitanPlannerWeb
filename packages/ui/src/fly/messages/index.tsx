import './messages.css'
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import type { StatusMessage, VehicleKey } from '@tgcs/core/api/link.ts'
import { cx, SeverityTag, useContextMenu } from '../../components/index.ts'
import { desktop, useMessages, useSelectedKey } from '../../stores/index.ts'
import { isMenuKey, openMenu } from '../dashboard/menu-key.ts'
import { afterClear, asText, clock, keepPlace, ROW } from './list.ts'

const look = (severity: number) => (severity <= 3 ? 'crit' : severity === 4 ? 'warn' : severity === 7 && 'debug')
const copy = (text: string) => void desktop.call('clipboard.write', { text }).catch(console.error)

/** The vehicle's messages, the newest on top. TP Controls/MessagesList.cs. */
export default function Messages() {
  const vehicle = useSelectedKey()
  const all = useMessages()
  const [cleared, setCleared] = useState<ReadonlyMap<VehicleKey, StatusMessage>>(new Map())
  const until = vehicle === undefined ? undefined : cleared.get(vehicle)
  const list = useMemo(() => afterClear(all, until), [all, until])
  const [selected, setSelected] = useState<StatusMessage>()
  const scroller = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({ count: list.length, getScrollElement: () => scroller.current, estimateSize: () => ROW, overscan: 10, paddingStart: 4, paddingEnd: 4 })
  const row = (i: number) => list[list.length - 1 - i]

  const last = useRef({ vehicle, list })
  // Where the list was put. A screen scaled by a half keeps a place only to its own dots, a third of a pixel off for a row of
  // 27: counted from what the list says it has, each message that came would move the rest by that, a row in a hundred
  const put = useRef<number>(undefined)
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && last.current.list !== list) {
      const from = put.current !== undefined && Math.abs(el.scrollTop - put.current) < 1 ? put.current : el.scrollTop
      const top = last.current.vehicle === vehicle ? keepPlace(from, last.current.list, list) : 0
      if (top !== el.scrollTop) el.scrollTop = top
      put.current = top
    }
    last.current = { vehicle, list }
  }, [vehicle, list])

  const { onContextMenu, menu } = useContextMenu(() => [
    { label: 'Copy Message', shortcut: 'Ctrl+C', disabled: !selected || !list.includes(selected), onSelect: () => selected && copy(asText(selected)) },
    { label: 'Copy All Messages', disabled: !list.length, onSelect: () => copy(list.map(asText).join('\n')) },
    'divider',
    {
      // only this list: the vehicle's own is left alone, for the HUD's PreArm text is read from it
      label: 'Clear Messages', disabled: !list.length,
      onSelect: () => {
        const newest = all.at(-1)
        if (vehicle !== undefined && newest) setCleared(new Map(cleared).set(vehicle, newest))
        setSelected(undefined)
      },
    },
  ], 'Messages')
  const keys = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (isMenuKey(e)) openMenu(e.currentTarget)
    else if (e.key.toLowerCase() === 'c' && (e.ctrlKey || e.metaKey)) {
      if (selected) copy(asText(selected))
    } else {
      const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / ROW) - 1)
      const by = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page, Home: -list.length, End: list.length }[e.key]
      if (by === undefined || !list.length) return
      const now = selected ? list.length - 1 - list.indexOf(selected) : -1
      const to = Math.max(0, Math.min(list.length - 1, (now >= list.length ? -1 : now) + by))
      setSelected(row(to))
      virtual.scrollToIndex(to)
    }
    e.preventDefault()
  }
  return (
    <div className="msgs" ref={scroller} role="listbox" aria-label="Messages" tabIndex={0} onKeyDown={keys} onContextMenu={onContextMenu}>
      {list.length === 0 ? <div className="msgs-none">No messages</div> : (
        <div className="inner" role="presentation" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => {
            const m = row(v.index)
            if (!m) return null
            return (
              <div
                key={list.length - v.index} className={cx('row', look(m.severity), m === selected && 'on')} style={{ top: v.start }} role="option" aria-selected={m === selected}
                aria-setsize={list.length} aria-posinset={v.index + 1} onPointerDown={() => setSelected(m)}
              >
                <span className="at">{clock(m.time)}</span>
                <SeverityTag severity={m.severity} />
                <span className="text el" data-tip={m.text.length > 60 ? m.text : undefined}>{m.text}</span>
              </div>
            )
          })}
        </div>
      )}
      {menu}
    </div>
  )
}
