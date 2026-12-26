/** The controls a parameter is changed with in the table and beside it. Nothing here writes: they change the table. */
import { useRef, useState, type KeyboardEvent } from 'react'
import { isBitSet, numberText, toggleBit } from '@tgcs/core/params/choices.ts'
import { choicesOf, numberStep } from '@tgcs/core/params/metadata.ts'
import type { ParamRow, ParamTable, SetResult } from '@tgcs/core/params/table.ts'
import { Button, Checkbox, confirm, cx, IconButton, Popover, Select, showMessage } from '../components/index.ts'
import { stepped } from '../components/number.ts'

/** What was typed for a parameter, with TP's questions about it. Only 'ok' changed it. */
export async function change(table: ParamTable, name: string, text: string): Promise<SetResult> {
  const r = table.setText(name, text)
  if (r === 'read-only') await showMessage('ReadOnly', `${name} is marked as ReadOnly, and will not be changed`)
  if (r === 'out of range' && (await confirm({ title: 'Out of range', text: `${name} value is out of range. Do you want to continue?`, action: 'Yes', cancel: 'No' }))) return table.setText(name, text, true)
  return r
}
export interface EditProps { table: ParamTable; row: ParamRow }

export interface ValueInputProps extends EditProps {
  className?: string
  /** what it starts with: the key that opened it */
  start?: string | undefined
  focus?: boolean
  /** it is through with: by Enter or Escape (`byKey`), or left */
  onDone?(byKey: boolean): void
  big?: boolean
}
/** The number, or a sum such as 5*60. Enter or leaving it takes it, Escape doesn't, Up and Down step it. */
export function ValueInput({ table, row, className, start, focus, onDone, big }: ValueInputProps) {
  const [draft, setDraft] = useState(start)
  const [bad, setBad] = useState(false)
  // what is left to take. A question takes the focus and gives it back, and losing it must not ask again
  const left = useRef(start)
  const commit = async (byKey: boolean) => {
    const text = left.current
    left.current = undefined
    if (text !== undefined && text !== row.text && (await change(table, row.name, text)) === 'not a number' && byKey) {
      left.current = text
      return setBad(true)
    }
    setBad(false)
    setDraft(undefined)
    onDone?.(byKey)
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') void commit(true)
    else if (e.key === 'Escape') {
      if (draft === undefined && !onDone) return
      left.current = undefined
      setDraft(undefined)
      setBad(false)
      onDone?.(true)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') step(table, row, e.key === 'ArrowUp' ? 1 : -1)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <span className={cx('fld num', row.state !== 'same' && 'changed', (bad || row.state === 'failed') && 'bad', big && 'big', className)} data-tip={bad ? 'Not a number' : row.state === 'failed' ? 'The vehicle did not take it' : undefined}>
      <input
        type="text" aria-label={row.name} aria-invalid={bad} autoComplete="off" spellCheck={false} value={draft ?? row.text} autoFocus={focus}
        onFocus={(e) => start === undefined && e.target.select()} onChange={(e) => {
          left.current = e.target.value
          setDraft(e.target.value)
          setBad(false)
        }}
        onKeyDown={keys} onBlur={() => void commit(false)}
      />
      {(big || !focus) && row.meta?.units && <span className="unit">{row.meta.units}</span>}
    </span>
  )
}
/** A step up or down, staying in the range. */
export function step(table: ParamTable, row: ParamRow, count: number): void {
  const s = numberStep(row.meta) ?? { min: -Infinity, max: Infinity, increment: 1 }
  table.set(row.name, stepped(row.value, s.increment, count, Math.min(s.min, row.value), Math.max(s.max, row.value)))
}
export function StepButtons({ table, row, className }: EditProps & { className?: string }) {
  const off = row.meta?.readOnly
  return (
    <>
      <IconButton icon="minus" filled className={className} label="Decrease" disabled={off} onClick={() => step(table, row, -1)} />
      <IconButton icon="plus" filled className={className} label="Increase" disabled={off} onClick={() => step(table, row, 1)} />
    </>
  )
}
/** One of its options; a value that is none of them is listed as its number. */
export function OptionSelect({ table, row, small }: EditProps & { small?: boolean }) {
  const all = choicesOf(row.meta)?.all ?? []
  const options = all.map((c) => ({ value: c.value, label: c.name, hint: c.value }))
  if (!all.some((c) => c.value === row.value)) options.push({ value: row.value, label: row.text, hint: NaN })
  return (
    <Select
      label={`${row.name} options`} small={small} width="100%" value={row.value} disabled={row.meta?.readOnly ?? false} changed={row.state !== 'same'}
      options={options.map((o) => (Number.isNaN(o.hint) ? { ...o, hint: 'not in the list' } : o))} onChange={(v) => void change(table, row.name, `${v}`)}
    />
  )
}
export function BitTicks({ table, row }: EditProps) {
  const choices = choicesOf(row.meta)
  return (
    <div className="col g4" role="group" aria-label={`${row.name} bits`}>
      {choices?.all.map((c) => (
        <Checkbox key={c.value} disabled={row.meta?.readOnly} checked={isBitSet(row.value, c.value)} onChange={() => void change(table, row.name, `${toggleBit(row.value, c.value, row.type)}`)}>
          <span>{c.name} <span className="t3 s11">{numberText(choices, c.value)}</span></span>
        </Checkbox>
      ))}
    </div>
  )
}
export function BitsButton({ table, row, text }: EditProps & { text: string }) {
  const [at, setAt] = useState<Element>()
  return (
    <>
      <Button size="small" className="bits" aria-haspopup="dialog" aria-expanded={at !== undefined} onClick={(e) => setAt(at ? undefined : e.currentTarget)}><span className="el">{text}</span></Button>
      {at && <Popover anchor={at} onClose={() => setAt(undefined)} role="dialog" label={`${row.name} bits`} className="menu" style={{ padding: 12, maxHeight: 420 }}><BitTicks table={table} row={row} /></Popover>}
    </>
  )
}
