import { useVirtualizer } from '@tanstack/react-virtual'
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CELLS, UNKNOWN, type Cell, type CommandTable } from '@tpn/core/mission/commands.ts'
import { parseCommandId, type PlanRow } from '@tpn/core/mission/editor.ts'
import { ALT_MODES, altModeOf } from '@tpn/core/mission/items.ts'
import { legColumns, legTexts } from '@tpn/core/mission/overlay.ts'
import { Checkbox, cx, IconButton, Menu, prompt, Select, showError, type MenuEntry } from '../components/index.ts'
import { useSetting, useUnits } from '../stores/index.ts'
import { coordSystem } from '../fly/map/coords.ts'
import { editor, usePlan } from './context.ts'
import { addBelow, addBeside, duplicate, pickRow, removeRows } from './edit.ts'
import { ground, useGround } from './ground.ts'
import { cellLabel, heading, textColumns, type TextColumn } from './table-cells.ts'

const ROW = 30, HEAD = 28
const isCell = (id: string): id is Cell => (CELLS as readonly string[]).includes(id)

/** What a box shows of a row. */
export function columnText(row: PlanRow, id: TextColumn['id']): string {
  if (isCell(id)) return editor.cellText(row, id)
  if (row.lat === 0 && row.lng === 0) return ''
  if (id === 'mgrs') return editor.mgrs(row)
  const u = editor.utm(row)
  return id === 'zone' ? String(u.zone) : (id === 'easting' ? u.x : u.y).toFixed(3)
}
/** Takes what was typed. False, and the box is as it was, where it can't be read. */
export function setColumn(key: number, id: TextColumn['id'], text: string): boolean {
  const row = editor.row(key)
  if (!row) return false
  try {
    if (isCell(id)) editor.setCell(key, id, text)
    else if (id === 'mgrs') editor.setMgrs(key, text)
    else {
      const v = Number(text)
      if (text.trim() === '' || !Number.isFinite(v)) return false
      const u = editor.utm(row)
      editor.setUtm(key, { ...u, ...(id === 'zone' ? { zone: v } : id === 'easting' ? { x: v } : { y: v }) })
    }
    return true
  } catch {
    return false
  }
}

/** A box of the table. Enter takes it, Escape leaves it as it was, and the arrows go a row up or down. */
export function CellBox({ rowKey, id, label, text, width, quiet }: { rowKey: number; id: TextColumn['id']; label: string; text: string; width: number; quiet: boolean }) {
  const [typed, setTyped] = useState<string>()
  const [bad, setBad] = useState(false)
  const take = () => {
    if (typed === undefined || typed === text) return setTyped(undefined)
    if (setColumn(rowKey, id, typed)) {
      setTyped(undefined)
      setBad(false)
    } else setBad(true)
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      take()
      return e.currentTarget.select()
    }
    if (e.key === 'Escape') {
      if (typed === undefined) return
      e.stopPropagation()
      setTyped(undefined)
      return setBad(false)
    }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const next = editor.rows[editor.index(rowKey) + by]
    if (!next) return
    pickRow(next.key)
    const table = e.currentTarget.closest('.plan-rows')
    requestAnimationFrame(() => table?.querySelector<HTMLInputElement>(`[data-cell="${next.key}:${id}"]`)?.focus())
  }
  return (
    <input className={cx('cell n s14', quiet && 't3', bad && 'bad')} style={{ width }} aria-label={label} aria-invalid={bad} data-cell={`${rowKey}:${id}`} value={typed ?? text}
      onChange={(e) => setTyped(e.target.value)} onFocus={(e) => e.currentTarget.select()} onKeyDown={keys}
      onBlur={() => {
        // a box that is left shows what the plan has
        if (typed !== undefined && typed !== text) setColumn(rowKey, id, typed)
        setTyped(undefined)
        setBad(false)
      }} />
  )
}

const commandOptions = new WeakMap<CommandTable, { value: string; label: string }[]>()
const optionsOf = (table: CommandTable) => {
  let list = commandOptions.get(table)
  if (!list) commandOptions.set(table, (list = [...table.commands.map((c) => c.name), UNKNOWN].map((name) => ({ value: name, label: name }))))
  return list
}
/** Another command for a row; for UNKNOWN its number is asked for. */
export async function chooseCommand(key: number, name: string): Promise<void> {
  const id = editor.commands.byName(name)?.id
  if (id !== undefined) return editor.setCommand(key, id)
  const text = await prompt({ title: 'Mavlink ID', label: 'Please enter the command ID', value: String(editor.row(key)?.command ?? 0), check: (t) => {
    try {
      parseCommandId(t)
    } catch {
      return 'A command is a number from 0 to 65535'
    }
  } })
  if (text === null) return
  try {
    editor.setCommand(key, parseCommandId(text))
  } catch (e) {
    await showError('Mavlink ID', e)
  }
}
export function CommandSelect({ row, number, width, onCard = false }: { row: PlanRow; number: number; width: number | string; onCard?: boolean }) {
  const name = editor.commandName(row)
  return <Select value={name} options={optionsOf(editor.commands)} small={!onCard} onCard={onCard} width={width} label={name === UNKNOWN ? `Command of ${number}: ${row.command}` : `Command of ${number}`} onChange={(n) => void chooseCommand(row.key, n)} />
}

interface RowProps { row: PlanRow; index: number; on: boolean; picked: boolean; leg: ReturnType<typeof legTexts>; columns: readonly TextColumn[]; count: number; table: CommandTable; frames: boolean; top: number; onGrip(e: PointerEvent, key: number): void; onMenu(e: { x: number; y: number }, key: number): void; dragging: boolean }
const Row = memo(function Row({ row, index, on, picked, leg, columns, count, table, frames, top, onGrip, onMenu, dragging }: RowProps) {
  const info = table.byId(row.command), n = index + 1
  return (
    <div role="row" aria-rowindex={n + 1} aria-selected={on} className={cx('row plan-row', on && 'on', picked && 'picked', dragging && 'dragging')} style={{ transform: `translateY(${top}px)` }}
      onPointerDownCapture={() => pickRow(row.key)} onFocus={() => pickRow(row.key)}
      onContextMenu={(e) => {
        e.preventDefault()
        onMenu({ x: e.clientX, y: e.clientY }, row.key)
      }}>
      <span className="c" style={{ width: 26 }}><Checkbox checked={row.checked ?? false} label={`Tick ${n}`} onChange={(v) => editor.check([row.key], v)} /></span>
      <span className="c n s14 num" style={{ width: 26 }} data-tip="Drag to move the row" onPointerDown={(e) => onGrip(e, row.key)}>{n}</span>
      <CommandSelect row={row} number={n} width={168} />
      {columns.map((c) => {
        const text = columnText(row, c.id)
        return <CellBox key={c.id} rowKey={row.key} id={c.id} label={cellLabel(c, info, n)} text={text} width={c.width} quiet={text === '0' || !(info?.labels[CELLS.indexOf(c.id as Cell)] ?? true)} />
      })}
      {frames && <Select small width={86} value={altModeOf(row.frame)} placeholder={String(row.frame)} label={`Frame of ${n}`} options={ALT_MODES.map((m) => ({ value: m.mode, label: m.name }))} onChange={(f) => editor.setFrame(row.key, f)} />}
      {([['grad', 60], ['angle', 54], ['dist', 64], ['az', 46]] as const).map(([k, width]) => <span key={k} className="c n s14 r" style={{ width }}>{leg[k].replace('Infinity', '∞')}</span>)}
      <IconButton icon="up" iconSize={14} label={`Move ${n} up`} disabled={index === 0} onClick={() => editor.move(row.key, -1)} />
      <IconButton icon="down" iconSize={14} label={`Move ${n} down`} disabled={index === count - 1} onClick={() => editor.move(row.key, 1)} />
      <IconButton icon="x" iconSize={14} label={`Delete ${n}`} onClick={() => removeRows([row.key])} />
    </div>
  )
})

/** The mission's, the fence's or the rally points' table. TP FlightPlanner.cs Commands, FlightPlanner.Table.cs. */
export function PlanTable() {
  const { type, row: current, group } = usePlan()
  const units = useUnits()
  const [coords] = useSetting('fpcoordmouse', 'GEO')
  const heights = useGround()
  const { rows, home, commands } = editor
  const columns = useMemo(() => textColumns(type, coordSystem(coords)), [type, coords])
  const legs = useMemo(() => legColumns(home, rows, (lat, lng) => ground.at({ lat, lng })).map((l) => legTexts(l, units)),
    // the ground's heights come later
    [home, rows, units, heights])  
  const box = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({ count: rows.length, getScrollElement: () => box.current, estimateSize: () => ROW, overscan: 6, paddingStart: HEAD, scrollPaddingStart: HEAD })
  const [menu, setMenu] = useState<{ x: number; y: number; key: number }>()
  const [drag, setDrag] = useState<{ key: number; to: number }>()
  const at = current === undefined ? -1 : editor.index(current)
  // one picked on the map is brought into sight
  useEffect(() => { if (at >= 0) virtual.scrollToIndex(at) }, [at, virtual])
  const info = at < 0 ? undefined : commands.byId(rows[at]!.command)
  const ticked = rows.filter((r) => r.checked).length

  const grip = (e: PointerEvent, key: number) => {
    if (e.button !== 0) return
    const from = { y: e.clientY, index: editor.index(key), scroll: box.current!.scrollTop }
    const place = (y: number) => Math.max(0, Math.min(editor.rows.length - 1, from.index + Math.round((y - from.y + box.current!.scrollTop - from.scroll) / ROW)))
    let to = from.index
    const move = (m: globalThis.PointerEvent) => {
      const r = box.current!.getBoundingClientRect()
      // at an edge the rest comes by
      if (m.clientY < r.top + HEAD + 12) box.current!.scrollTop -= 12
      else if (m.clientY > r.bottom - 12) box.current!.scrollTop += 12
      to = place(m.clientY)
      setDrag(Math.abs(m.clientY - from.y) > 4 ? { key, to } : undefined)
    }
    const end = (u: Event) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDrag(undefined)
      if (u.type === 'pointerup' && to !== from.index) editor.move(key, to - from.index)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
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
  return (
    <div className="plan-table" ref={box} role="grid" aria-label="Waypoints" aria-rowcount={rows.length + 1} tabIndex={-1}>
      <div className="plan-rows" style={{ height: virtual.getTotalSize() }}>
        <div className="hd cap" role="row">
          <span className="c" style={{ width: 26 }}><Checkbox checked={rows.length > 0 && ticked === rows.length} mixed={ticked > 0 && ticked < rows.length} disabled={!rows.length} label="Tick all" onChange={(v) => editor.check(rows.map((r) => r.key), v)} /></span>
          <span style={{ width: 26 }}>#</span><span style={{ width: 168 }}>Command</span>
          {columns.map((c) => <span key={c.id} className="r" style={{ width: c.width }} data-tip={info?.labels[CELLS.indexOf(c.id as Cell)] || undefined}>{heading(c, info)}</span>)}
          {type !== 1 && <span style={{ width: 86 }}>Frame</span>}
          <span className="r" style={{ width: 60 }}>Grad %</span><span className="r" style={{ width: 54 }}>Angle</span><span className="r" style={{ width: 64 }}>Dist</span><span className="r" style={{ width: 46 }}>AZ</span>
          <span style={{ width: 94 }} />
        </div>
        {virtual.getVirtualItems().map((v) => {
          const row = rows[v.index]!
          return <Row key={row.key} row={row} index={v.index} count={rows.length} top={v.start} on={row.key === current} picked={group.has(row.key)} leg={legs[v.index]!} columns={columns} table={commands} frames={type !== 1}
            dragging={drag?.key === row.key} onGrip={grip} onMenu={(e, key) => setMenu({ ...e, key })} />
        })}
        {drag && <div className="drop" style={{ top: HEAD + (drag.to + (drag.to > editor.index(drag.key) ? 1 : 0)) * ROW }} />}
      </div>
      {rows.length === 0 && <p className="plan-empty t2">{type === 0 ? 'No waypoints yet. Click on the map to add one.' : 'Nothing here yet. Click on the map to add to it.'}</p>}
      {menu && <Menu anchor={menu} entries={entries(menu.key)} label="Row" onClose={() => setMenu(undefined)} />}
    </div>
  )
}
