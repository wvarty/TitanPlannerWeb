/** Rows of the windows' cards: a name, and what is set. */
import type { ReactNode } from 'react'
import { Checkbox, NumberField, Select } from '../../components/index.ts'
import type { Unit } from '@tgcs/core/util/units.ts'

export function Cell({ name, hint, children }: { name: string; hint?: string | undefined; children: ReactNode }) {
  return <div className="kv" data-tip={hint}><span className="k">{name}</span>{children}</div>
}
export interface NumberProps {
  name: string
  value: number
  onChange(v: number): void
  unit?: string | Unit
  min: number
  max: number
  step?: number
  decimals?: number
  hint?: string | undefined
  disabled?: boolean
}
const METERS: Unit = { multiplier: 1, name: '' }
/** SI outside, its unit inside; the range is that of the unit shown, as TP's is. */
export function NumberCell({ name, value, onChange, unit = METERS, hint, disabled = false, decimals = 0, ...range }: NumberProps) {
  const u = typeof unit === 'string' ? { multiplier: 1, name: unit } : unit
  return (
    <Cell name={name} hint={hint}>
      <NumberField aria-label={name} onCard width={108} decimals={decimals} {...range} value={Number((value * u.multiplier).toFixed(decimals))} unit={u.name || undefined} disabled={disabled} onChange={(v) => { onChange(v / u.multiplier) }} />
    </Cell>
  )
}
export function PairCell({ name, value, onChange, min, max }: { name: string; value: readonly [number, number]; onChange(v: [number, number]): void; min: number; max: number }) {
  return (
    <Cell name={name}>
      <span data-tip="Of the lines flown out"><NumberField aria-label={`${name}, of the lines flown out`} value={value[0]} onChange={(v) => { onChange([v, value[1]]) }} min={min} max={max} unit="m" onCard width={84} /></span>
      <span data-tip="Of the lines flown back"><NumberField aria-label={`${name}, of the lines flown back`} value={value[1]} onChange={(v) => { onChange([value[0], v]) }} min={min} max={max} unit="m" onCard width={84} /></span>
    </Cell>
  )
}
export function TickCell({ name, value, onChange, hint, disabled = false }: { name: string; value: boolean; onChange(v: boolean): void; hint?: string; disabled?: boolean }) {
  return <Checkbox checked={value} onChange={onChange} disabled={disabled} {...(hint && { tip: hint })}>{name}</Checkbox>
}
export function SelectCell<T extends string>({ name, value, options, onChange, hint, width = 176 }: { name: string; value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void; hint?: string; width?: number }) {
  return <Cell name={name} hint={hint}><Select label={name} value={value} options={[...options]} onChange={onChange} onCard width={width} /></Cell>
}
