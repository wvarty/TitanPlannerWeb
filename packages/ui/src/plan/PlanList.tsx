import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CELLS, type Cell, type CommandInfo, type CommandTable } from '@tgcs/core/mission/commands.ts'
import type { PlanRow } from '@tgcs/core/mission/editor.ts'
import { ALT_MODES, altModeOf } from '@tgcs/core/mission/items.ts'
import { legColumns, legTexts } from '@tgcs/core/mission/overlay.ts'
import { Checkbox, cx, Icon, IconButton, LinkButton, Menu, Select, type MenuEntry } from '../components/index.ts'
import { coordSystem } from '../fly/map/coords.ts'
import { useSetting, useUnits } from '../stores/index.ts'
import { CellBox, columnText, CommandSelect } from './cells.tsx'
import { editor, usePlan } from './context.ts'
import { aside, dropIndex } from './drag.ts'
import { addBelow, addBeside, duplicate, pickRow, removeRows } from './edit.ts'
import { ground, useGround } from './ground.ts'
import { cellLabel, heading, nameOfPlan, textColumns, type TextColumn } from './table-cells.ts'

const GAP = 6, CLOSED = 72
type Leg = ReturnType<typeof legTexts>
/** Whether the command has a use for it; one that isn't known may have for any. */
const isUsed = (c: TextColumn, info: CommandInfo | undefined): boolean => !info || !!info.labels[CELLS.includes(c.id as Cell) ? CELLS.indexOf(c.id as Cell) : 4]
const isPlace = (c: TextColumn): boolean => !/^p\d|alt$/.test(c.id)
const endless = (text: string): string => text.replace('Infinity', '∞')

interface CardProps {
  row: PlanRow; index: number; count: number; leg: Leg; columns: readonly TextColumn[]; table: CommandTable; frames: boolean; unit: string; dist: string
  /** the current one, one of several picked on the map, and whether its values show */
  on: boolean; picked: boolean; open: boolean
  /** those the command has no use for as well */
  all: boolean; onAll(all: boolean): void
  top: number; held: boolean; measure(el: Element | null): void
  onHold(e: PointerEvent, key: number): void; onMenu(e: { x: number; y: number }, key: number): void
}
const Card = memo(function Card({ row, index, count, leg, columns, table, frames, unit, dist, on, picked, open, all, onAll, top, held, measure, onHold, onMenu }: CardProps) {
  const info = table.byId(row.command), n = index + 1
  // what a press on a control does comes first: the cards make room only after it
  const pressed = useRef(false)
  const texts = columns.map((c) => ({ c, text: columnText(row, c.id), used: isUsed(c, info) }))
  const shown = texts.filter((t) => t.used || (open && all) || !['', '0'].includes(t.text))
  // The altitude and its frame are on the card's line where the command has an altitude, and not there at all where it has
  // none: one it has no use for is among the other values, with All Values alone
  const alt = shown.find((t) => t.c.id === 'alt' && t.used), values = shown.filter((t) => t.c.id !== 'alt' || (!t.used && open && all))
  const places = values.filter((t) => isPlace(t.c)), numbers = values.filter((t) => !isPlace(t.c))
  const box = ({ c, text, used }: (typeof texts)[number]) => <CellBox rowKey={row.key} id={c.id} label={cellLabel(c, info, n)} text={text} quiet={!used} />
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]
    if (!by || !(e.altKey || e.target === e.currentTarget.querySelector('.hold'))) return
    e.preventDefault()
    e.stopPropagation()
    editor.move(row.key, by)
  }
  return (
    <div
      ref={measure} data-index={index} role="listitem" aria-setsize={count} aria-posinset={n} aria-current={on || undefined} aria-label={`${n}, ${editor.commandName(row)}`}
      className={cx('wp-card', on && 'on', open && 'open', picked && 'picked', held && 'held')} style={{ transform: `translateY(${top}px)` }}
      onPointerDown={(e) => {
        pressed.current = true
        // anywhere that does nothing else; with a finger by its handle, as the list scrolls under it
        const el = e.target as Element
        if (el.closest('.hold') || (e.pointerType !== 'touch' && !el.closest('button,input,label'))) onHold(e, row.key)
      }}
      onClick={() => {
        pressed.current = false
        pickRow(row.key)
      }}
      onFocus={() => { if (!pressed.current) pickRow(row.key) }} onBlur={() => { pressed.current = false }} onKeyDown={keys}
      onContextMenu={(e) => {
        e.preventDefault()
        pickRow(row.key)
        onMenu({ x: e.clientX, y: e.clientY }, row.key)
      }}>
      <span className="wp-tick"><Checkbox checked={row.checked ?? false} label={`Tick ${n}`} onChange={(v) => editor.check([row.key], v)} /></span>
      <span className="hold" role="button" tabIndex={0} aria-label={`Move ${n}`} data-tip="Drag it to its place, or press Up and Down"><Icon name="grip" size={14} /><b className="num n">{n}</b></span>
      <div className="cmd"><CommandSelect row={row} number={n} width="auto" /></div>
      <div className="acts">
        <IconButton icon="more" iconSize={14} label={`More of ${n}`} onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          onMenu({ x: r.left, y: r.bottom + 2 }, row.key)
        }} />
        <IconButton icon="x" iconSize={14} label={`Delete ${n}`} onClick={() => removeRows([row.key])} />
      </div>
      <div className="line">
        {alt ? (
          <>
            <span className="alt" data-tip={heading(alt.c, info)}>{box(alt)}<span className="unit">{unit}</span></span>
            {frames && <Select small width="auto" value={altModeOf(row.frame)} placeholder={String(row.frame)} label={`Frame of ${n}`} options={ALT_MODES.map((m) => ({ value: m.mode, label: m.name }))} onChange={(f) => editor.setFrame(row.key, f)} />}
          </>
        ) : <span className="t2 s12 el">{open ? '' : [...numbers.map((t) => `${heading(t.c, info)} ${t.text}`), places.map((t) => t.text).join(' ')].filter(Boolean).join('  ·  ')}</span>}
        <span className="grow" />
        {leg.dist && <span className="t2 s12 n nw" data-tip={`Distance, and the bearing to it (AZ)`}>{endless(leg.dist)} {dist}{leg.az && `, ${endless(leg.az)}°`}</span>}
      </div>
      {open && (
        <div className="rest">
          {values.length > 0 && <div className="vals">
            {values.map((t) => <label key={t.c.id} className={cx(isPlace(t.c) && 'place', t.c.id === 'mgrs' && 'whole')}><span className="el" data-tip={info?.labels[CELLS.indexOf(t.c.id as Cell)] || undefined}>{heading(t.c, info)}</span>{box(t)}</label>)}
          </div>}
          <div className="foot">
            {leg.grad && <span className="t2 s12 n nw" data-tip="The climb to it, over the ground">Grad {endless(leg.grad)} %{leg.angle && `, ${endless(leg.angle)}°`}</span>}
            {(all || shown.length < columns.length) && <LinkButton className="s12" data-tip="The values this command has no use for" onClick={() => onAll(!all)}>{all ? 'Fewer Values' : 'All Values'}</LinkButton>}
            <span className="grow" />
            <IconButton icon="up" iconSize={14} label={`Move ${n} up`} disabled={index === 0} onClick={() => editor.move(row.key, -1)} />
            <IconButton icon="down" iconSize={14} label={`Move ${n} down`} disabled={index === count - 1} onClick={() => editor.move(row.key, 1)} />
          </div>
        </div>
      )}
    </div>
  )
})

/**
 * The mission, the fence or the rally points as cards, one under the other in the order they are flown: the current one
 * shows all its values, and each is dragged to its place. In place of TP's table, by the maintainer; what its cells and
 * its menu do is here. TP FlightPlanner.cs Commands, FlightPlanner.Table.cs.
 */
export function PlanList() {
  const { type, row: current, group } = usePlan()
  const units = useUnits()
  const [coords] = useSetting('fpcoordmouse', 'GEO')
  const [everyOpen, setEveryOpen] = useSetting('plan_cards_open', false)
  const [all, setAll] = useState(false)
  const heights = useGround()
  const { rows, home, commands } = editor
  const columns = useMemo(() => textColumns(type, coordSystem(coords)), [type, coords])
  const legs = useMemo(() => legColumns(home, rows, (lat, lng) => ground.at({ lat, lng })).map((l) => legTexts(l, units)),
    // the ground's heights come later
    [home, rows, units, heights])
  const box = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; key: number }>()
  const [drag, setDrag] = useState<{ key: number; from: number; to: number; by: number }>()
  const virtual = useVirtualizer({
    count: rows.length, getScrollElement: () => box.current, getItemKey: (i) => rows[i]!.key, estimateSize: () => CLOSED, gap: GAP, overscan: 6, paddingEnd: 10,
    // the one that is held stays, however far the rest is scrolled
    rangeExtractor: (range) => {
      const list = defaultRangeExtractor(range)
      return drag && !list.includes(drag.from) ? [...list, drag.from].sort((a, b) => a - b) : list
    },
  })
  const at = current === undefined ? -1 : editor.index(current)
  // one picked on the map is brought into sight, and once more when it has opened
  useEffect(() => {
    if (at < 0) return
    virtual.scrollToIndex(at)
    const later = requestAnimationFrame(() => virtual.scrollToIndex(at))
    return () => cancelAnimationFrame(later)
  }, [at, virtual])
  const ticked = rows.filter((r) => r.checked).length

  const onHold = useCallback((e: PointerEvent, key: number) => {
    const list = box.current
    if (e.button !== 0 || !list) return
    const from = editor.index(key), first = { y: e.clientY, scroll: list.scrollTop }
    let y = first.y, held = false, frame = 0, to = from
    const follow = () => {
      const by = y - first.y + list.scrollTop - first.scroll
      to = dropIndex(virtual.measurementsCache, from, by)
      setDrag({ key, from, to, by })
    }
    // at an edge the rest comes by, the faster the nearer
    const edge = () => {
      const r = list.getBoundingClientRect(), near = 44
      const over = y < r.top + near ? y - r.top - near : y > r.bottom - near ? y - r.bottom + near : 0
      if (over) {
        const was = list.scrollTop
        list.scrollTop += Math.max(-14, Math.min(14, over / 3))
        if (list.scrollTop !== was) follow()
      }
      frame = requestAnimationFrame(edge)
    }
    const move = (m: globalThis.PointerEvent) => {
      y = m.clientY
      if (!held) {
        if (Math.abs(y - first.y) <= 4) return
        held = true
        frame = requestAnimationFrame(edge)
      }
      follow()
    }
    const end = (u: Event) => {
      cancelAnimationFrame(frame)
      for (const [name, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', escape]] as const) window.removeEventListener(name, f as EventListener, true)
      setDrag(undefined)
      // the plan may have been read anew meanwhile
      if (held && u.type === 'pointerup' && to !== from && editor.index(key) === from) editor.move(key, to - from)
    }
    const escape = (k: globalThis.KeyboardEvent) => {
      if (k.key !== 'Escape' || !held) return
      k.stopPropagation()
      end(k)
    }
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    window.addEventListener('keydown', escape, true)
  }, [virtual])
  const onMenu = useCallback((e: { x: number; y: number }, key: number) => setMenu({ ...e, key }), [])
  const entries = (key: number): MenuEntry[] => {
    const i = editor.index(key)
    return [
      ...(type === 0 ? [
        { label: 'Add Above', icon: 'plus', onSelect: () => void addBeside(key, 'above') },
        { label: 'Add Below', onSelect: () => void addBeside(key, 'below') },
      ] as const : [{ label: 'Add Below', icon: 'plus', onSelect: () => void addBelow() }] as const),
      { label: 'Duplicate', onSelect: () => duplicate(key) },
      'divider',
      { label: 'Move Up', icon: 'up', disabled: i <= 0, onSelect: () => editor.move(key, -1) },
      { label: 'Move Down', icon: 'down', disabled: i >= editor.rows.length - 1, onSelect: () => editor.move(key, 1) },
      'divider',
      { label: group.has(key) && group.size > 1 ? `Delete ${group.size} Rows` : 'Delete', tone: 'danger', shortcut: 'Del', onSelect: () => removeRows(group.has(key) ? group : [key]) },
    ]
  }
  // the ones it passes make room for it
  const place = (i: number, start: number) => {
    if (!drag) return start
    return i === drag.from ? start + drag.by : start + aside(i, drag.from, drag.to, (virtual.measurementsCache[drag.from]?.size ?? CLOSED) + GAP)
  }
  return (
    <div className="plan-list">
      {rows.length > 0 && (
        <div className="head">
          <Checkbox checked={ticked === rows.length} mixed={ticked > 0 && ticked < rows.length} label="Tick all" onChange={(v) => editor.check(rows.map((r) => r.key), v)} />
          <span className="t2 s12 grow">{ticked > 0 ? `${ticked} of ${rows.length} ticked` : `${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}</span>
          <LinkButton className="s12" onClick={() => setEveryOpen(!everyOpen)}>{everyOpen ? 'Collapse All' : 'Expand All'}</LinkButton>
        </div>
      )}
      <div className={cx('wp-list', drag && 'dragging')} ref={box} role="list" aria-label={type === 0 ? 'Waypoints' : `${nameOfPlan(type)[0]!.toUpperCase()}${nameOfPlan(type).slice(1)}`}>
        <div className="wps" role="presentation" style={{ height: virtual.getTotalSize() }}>
          {virtual.getVirtualItems().map((v) => {
            const row = rows[v.index]
            return row && <Card key={row.key} row={row} index={v.index} count={rows.length} leg={legs[v.index]!} columns={columns} table={commands} frames={type !== 1} unit={units.alt.name} dist={units.dist.name}
              on={row.key === current} picked={group.has(row.key)} open={everyOpen || row.key === current} all={all} onAll={setAll}
              top={place(v.index, v.start)} held={drag?.key === row.key} measure={virtual.measureElement} onHold={onHold} onMenu={onMenu} />
          })}
        </div>
        {rows.length === 0 && <p className="plan-empty t2">{type === 0 ? 'No waypoints yet. Click on the map to add one.' : 'Nothing here yet. Click on the map to add to it.'}</p>}
      </div>
      {menu && <Menu anchor={menu} entries={entries(menu.key)} label="Row" onClose={() => setMenu(undefined)} />}
    </div>
  )
}
