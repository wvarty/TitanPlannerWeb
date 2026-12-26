/** The parts of a waypoint's card, in the list and on the map: a value to type, and its command. TP FlightPlanner.cs Commands_*. */
import { useState, type KeyboardEvent } from 'react'
import { CELLS, UNKNOWN, type Cell, type CommandTable } from '@tgcs/core/mission/commands.ts'
import { parseCommandId, type PlanRow } from '@tgcs/core/mission/editor.ts'
import { cx, prompt, Select, showError } from '../components/index.ts'
import { editor } from './context.ts'
import { pickRow } from './edit.ts'
import type { TextColumn } from './table-cells.ts'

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

/** A box of a card. Enter takes it, Escape leaves it as it was, and the arrows go to the same box of the card above or below. */
export function CellBox({ rowKey, id, label, text, quiet = false }: { rowKey: number; id: TextColumn['id']; label: string; text: string; quiet?: boolean }) {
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
    // with Alt they move the card
    if (!by || e.altKey) return
    e.preventDefault()
    const next = editor.rows[editor.index(rowKey) + by]
    if (!next) return
    pickRow(next.key)
    // the next card is opened first, and one out of sight is brought in
    const list = e.currentTarget.closest('.wp-list')
    let tries = 6
    const go = () => {
      const box = list?.querySelector<HTMLInputElement>(`[data-cell="${next.key}:${id}"]`)
      if (box) box.focus()
      else if (--tries) requestAnimationFrame(go)
    }
    requestAnimationFrame(go)
  }
  return (
    <input className={cx('cell n', quiet && 't3', bad && 'bad')} aria-label={label} aria-invalid={bad} data-cell={`${rowKey}:${id}`} value={typed ?? text}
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
export const optionsFor = (table: CommandTable) => {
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
  return <Select value={name} options={optionsFor(editor.commands)} small={!onCard} onCard={onCard} width={width} label={name === UNKNOWN ? `Command of ${number}: ${row.command}` : `Command of ${number}`} onChange={(n) => void chooseCommand(row.key, n)} />
}
