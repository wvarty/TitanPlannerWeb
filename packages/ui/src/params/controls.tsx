/**
 * Controls of one parameter each, for the pages of SETUP and CONFIG. Each is written as it is changed and goes back to the
 * vehicle's value when the vehicle does not take it; showing one writes nothing. `name` may be a list: the first the vehicle
 * has is used, as TP's setup(string[]) does. TP MavlinkNumericUpDown, MavlinkComboBox, MavlinkCheckBox, MavlinkCheckBoxBitMask.
 */
import { useState, type ReactNode } from 'react'
import { isBitSet, optionOf, toggleBit } from '@tgcs/core/params/choices.ts'
import { choicesOf, numberStep, type ParamMeta } from '@tgcs/core/params/metadata.ts'
import type { Param } from '@tgcs/core/params/param.ts'
import { Checkbox, confirm, NumberField, Select, Slider, Switch, type Option } from '../components/index.ts'
import { useParams, useSelectedKey } from '../stores/index.ts'
import { useMeta } from './meta.ts'
import { writeParam } from './write.ts'

export type Names = string | readonly string[]
export interface ParamValue {
  /** undefined when the vehicle has none of the names */
  param: Param | undefined
  name: string
  meta: ParamMeta | undefined
  /** what to show: what was asked for while it is being written, else the vehicle's */
  value: number | undefined
  writing: boolean
  /** in the parameter's own unit */
  set(value: number): Promise<boolean>
}
/** The parameter behind a control, for one that is none of those below. */
export function useParamValue(names: Names, delay = 0): ParamValue {
  const vehicle = useSelectedKey(), params = useParams()
  const getMeta = useMeta()
  const list = typeof names === 'string' ? [names] : names
  const name = list.find((n) => params.has(n)) ?? list[0] ?? ''
  const param = params.get(name)
  const [asked, setAsked] = useState<{ name: string; value: number }>()
  const pending = asked?.name === name ? asked : undefined
  return {
    param, name, meta: getMeta(name), writing: pending !== undefined, value: param && (pending?.value ?? param.value),
    async set(value) {
      const mine = { name, value }
      setAsked(mine)
      const ok = await writeParam(name, value, vehicle === undefined ? { delay } : { delay, vehicle })
      setAsked((a) => (a === mine ? undefined : a))
      return ok
    },
  }
}
const label7 = (n: number) => Number(Math.fround(n).toPrecision(7))

export interface ParamControlProps {
  name: Names
  /** its accessible name; the parameter's own when it is left out */
  label?: string
  disabled?: boolean
  width?: number
  /** ms to wait after the last change before it is written */
  delay?: number
  onWritten?(value: number): void
}
export interface ParamNumberProps extends ParamControlProps {
  /** the parameter is the shown number times this: 100 for centidegrees shown in degrees */
  scale?: number
  unit?: ReactNode
  min?: number
  max?: number
  step?: number
  decimals?: number
  steppers?: boolean
  /** with a slider beside it */
  slider?: boolean
}
export function ParamNumber({ name, label, disabled, width = 110, delay = 300, scale = 1, unit, min, max, step, decimals, steppers, slider, onWritten }: ParamNumberProps) {
  const p = useParamValue(name, delay)
  const s = numberStep(p.meta)
  const range = { min: min ?? (s && s.min / scale), max: max ?? (s && s.max / scale) }
  const by = step ?? (s ? s.increment / scale : 1)
  const set = async (shown: number) => {
    const { min: lo, max: hi } = range
    if (((lo !== undefined && shown < lo) || (hi !== undefined && shown > hi)) &&
      !(await confirm({ title: 'Out of range', text: `${p.name} Value out of range\nDo you want to accept the new value?`, action: 'Accept' }))) return
    if (await p.set(shown * scale)) onWritten?.(shown * scale)
  }
  const shown = p.value === undefined ? undefined : label7(p.value / scale)
  const field = (
    <NumberField value={shown} onChange={(v) => void set(v)} aria-label={label ?? p.name} disabled={disabled || !p.param} width={width} unit={unit ?? p.meta?.units} {...range} step={by}
      decimals={decimals} steppers={steppers} outOfRange="mark" changed={p.writing} data-tip={p.meta?.description} />
  )
  if (!slider || range.min === undefined || range.max === undefined) return field
  return <div className="fx g10 grow"><Slider label={label ?? p.name} value={shown ?? range.min} min={range.min} max={range.max} step={by} disabled={disabled || !p.param} onChange={(v) => void set(v)} />{field}</div>
}

/** One of its documented options, or of those given. A value that is none of them is shown as its number. */
export function ParamSelect({ name, label, disabled, width = 200, delay, options, onWritten }: ParamControlProps & { options?: readonly Option<number>[] }) {
  const p = useParamValue(name, delay)
  const listed = options ?? p.meta?.values?.all.map((c) => ({ value: c.value, label: c.name, hint: c.value })) ?? []
  const value = p.value === undefined ? undefined : optionOf(listed, p.value)
  const all = value === undefined || listed.some((o) => o.value === value) ? listed : [...listed, { value, label: `${value}`, hint: 'not in the list' }]
  return <Select label={label ?? p.name} value={value} options={all} width={width} disabled={disabled || !p.param} changed={p.writing} onChange={(v) => void p.set(v).then((ok) => ok && onWritten?.(v))} />
}

export interface ParamCheckProps extends ParamControlProps {
  on?: number
  off?: number
  children?: ReactNode
  /** a switch in place of a tick */
  look?: 'tick' | 'switch'
}
export function ParamCheck({ name, label, disabled, delay, on = 1, off = 0, children, look = 'tick', onWritten }: ParamCheckProps) {
  const p = useParamValue(name, delay)
  const checked = p.value !== undefined && Math.fround(p.value) === Math.fround(on)
  const change = (c: boolean) => void p.set(c ? on : off).then((ok) => ok && onWritten?.(c ? on : off))
  const common = { checked, onChange: change, disabled: disabled || !p.param, ...(children === undefined && { label: label ?? p.name }) }
  return look === 'switch' ? <Switch {...common} label={label ?? p.name} /> : <Checkbox {...common}>{children}</Checkbox>
}

/** A tick for each bit. */
export function ParamBits({ name, disabled, delay = 300, columns = 1, onWritten }: ParamControlProps & { columns?: number }) {
  const p = useParamValue(name, delay)
  const choices = choicesOf(p.meta)
  if (!p.param || !choices?.areBits) return <ParamNumber name={name} disabled={disabled ?? false} />
  const value = p.value ?? 0, type = p.param.type
  return (
    <div role="group" aria-label={p.name} style={{ display: 'grid', gridTemplateColumns: `repeat(${columns},1fr)`, gap: '4px 12px' }}>
      {choices.all.map((c) => (
        <Checkbox key={c.value} checked={isBitSet(value, c.value)} disabled={disabled} onChange={() => {
          const next = toggleBit(value, c.value, type)
          void p.set(next).then((ok) => ok && onWritten?.(next))
        }}>{c.name}</Checkbox>
      ))}
    </div>
  )
}
/** Whichever of the above its documentation calls for. */
export function ParamControl(props: ParamControlProps) {
  const { meta } = useParamValue(props.name)
  const choices = choicesOf(meta)
  return choices ? choices.areBits ? <ParamBits {...props} /> : <ParamSelect {...props} /> : <ParamNumber {...props} />
}
