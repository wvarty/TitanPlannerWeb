import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { OpenLogInfo } from '@tgcs/core/api/services-logs.ts'
import type { MessageDoc } from '@tgcs/core/logs/docs.ts'
import { cx, Field, Icon, PlotDot } from './parts.tsx'
import { lineId, treeLines, type Line, type TreeLine } from './model.ts'

/** The log's messages and their fields. A press draws a field on the left axis, the other button on the right one, a double press changes its values first. */
export function LogTree({ info, docs, lines, notes, onToggle, onModifier }: {
  info: OpenLogInfo; docs: ReadonlyMap<string, MessageDoc>; lines: readonly Line[]; notes(type: string, instance: string): string; onToggle(t: TreeLine, right: boolean): void; onModifier(t: TreeLine): void
}) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [at, setAt] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  const list = useMemo(() => treeLines(info, docs, open, search, notes), [info, docs, open, search, notes])
  const drawn = useMemo(() => new Map(lines.map((l) => [lineId(l), l])), [lines])
  const virtual = useVirtualizer({ count: list.length, getScrollElement: () => box.current, estimateSize: () => 26, overscan: 10 })
  useEffect(() => virtual.scrollToOffset(0), [virtual, search])
  const now = list.findIndex((l) => l.key === at)
  const here = list[now]
  const fold = (t: TreeLine) => {
    const next = new Set(open)
    if (!next.delete(t.key)) next.add(t.key)
    setOpen(next)
  }
  const press = (t: TreeLine, right: boolean) => {
    setAt(t.key)
    if (t.kind === 'type' || t.kind === 'instance') fold(t)
    else if (t.numeric) onToggle(t, right)
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 12, PageUp: -12, Home: -list.length, End: list.length }[e.key]
    if (step !== undefined) {
      const to = Math.max(0, Math.min(list.length - 1, now + step))
      setAt(list[to]?.key)
      virtual.scrollToIndex(to)
    } else if (!here) return
    else if (e.key === 'Enter' || e.key === ' ') press(here, e.shiftKey)
    else if (e.key === 'ArrowRight' && here.open === false) fold(here)
    else if (e.key === 'ArrowLeft' && here.open) fold(here)
    else if (e.key === 'ArrowLeft') setAt(list.slice(0, now).findLast((l) => l.level < here.level)?.key ?? here.key)
    else return
    e.preventDefault()
  }
  return (
    <div className="col grow g6 lb-tree">
      <Field icon="search" clearable small aria-label="Search messages and fields" placeholder="Search messages and fields" value={search} onChange={setSearch} />
      <div className="grow list" ref={box} role="tree" aria-label="Messages and fields" tabIndex={0} onKeyDown={keys} aria-activedescendant={now >= 0 ? `lb-${now}` : undefined}>
        {list.length === 0 && <div className="t3 s12 none">Nothing by that name</div>}
        <div role="presentation" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => {
            const t = list[v.index]
            if (!t) return null
            const line = drawn.get(t.key)
            const leaf = t.kind === 'field' || t.kind === 'bit'
            return (
              <div
                key={t.key} id={`lb-${v.index}`} role="treeitem" aria-level={t.level + 1} aria-selected={line !== undefined} aria-expanded={t.open} aria-disabled={leaf && !t.numeric} aria-label={leaf ? t.key : t.label}
                className={cx('ln', t.level === 0 && 'b', v.index === now && 'at', line && 'on', leaf && !t.numeric && 't3')} style={{ top: v.start, paddingLeft: 6 + t.level * 14 }} data-tip={t.about || undefined}
                onClick={(e) => e.detail < 2 && press(t, false)} onDoubleClick={() => leaf && t.numeric && onModifier(t)} onContextMenu={(e) => {
                  e.preventDefault()
                  press(t, true)
                }}
              >
                {t.open === undefined ? <span className="arrow" /> : (
                  <span className={cx('arrow', t.open && 'turn')} onClick={(e) => {
                    e.stopPropagation()
                    fold(t)
                  }}><Icon name="right" size={12} /></span>
                )}
                {leaf && <PlotDot color={line?.color} />}
                <span className="grow el">{t.label}</span>
                {line?.right && <span className="s11 t2">right</span>}
                <span className="n s11 t3 nw">{t.end}</span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="s12 t2 about" role="status">{here?.about || (here ? (docs.size ? 'ArduPilot has no description of it.' : 'The descriptions are fetched when there is internet.') : 'Press a field to graph it on the left axis, with the right button for the right axis. A double-click scales it.')}</div>
    </div>
  )
}
