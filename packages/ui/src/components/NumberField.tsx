import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { IconButton } from './Button.tsx'
import { fieldClass, type FieldLook } from './Field.tsx'
import { cx } from './cx.ts'
import { formatNumber, parseNumber, stepped, unclearComma } from './number.ts'

export interface NumberFieldProps extends FieldLook, Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'width' | 'min' | 'max' | 'step'> {
  value: number | undefined
  /** on Enter, on leaving the field and on a step; not while typing, and never with a number the field refuses */
  onChange?: ((value: number) => void) | undefined
  unit?: ReactNode
  /** words before the number: "Listen on" */
  start?: ReactNode
  min?: number | undefined
  max?: number | undefined
  step?: number | undefined
  decimals?: number | undefined
  /** what a number outside min..max does: is refused, or is taken and marked (parameters, where TP asks) */
  outOfRange?: 'refuse' | 'mark'
  /** minus and plus buttons beside it */
  steppers?: boolean
}
/**
 * A number with its unit. Up and Down step it, Escape puts back what was there. The mouse wheel scrolls past it
 * (TP Look.cs), and a number is never quietly changed to fit.
 */
export function NumberField({
  value, onChange, unit, start, min, max, step = 1, decimals, outOfRange = 'refuse', steppers, onCard, small, changed, width, className, disabled, style, onKeyDown, onBlur, ...rest
}: NumberFieldProps) {
  const shown = value === undefined ? '' : formatNumber(value, decimals)
  const [draft, setDraft] = useState<string>()
  const text = draft ?? shown
  const number = parseNumber(text, decimals === 0)
  const outside = number !== undefined && ((min !== undefined && number < min) || (max !== undefined && number > max))
  const bad = (draft !== undefined && number === undefined) || (outside && outOfRange === 'refuse')
  const range = min !== undefined && max !== undefined ? `${min} to ${max}` : min !== undefined ? `${min} or more` : max !== undefined ? `${max} or less` : ''

  const commit = () => {
    if (draft === undefined || bad) return
    setDraft(undefined)
    if (number !== undefined && number !== value && draft !== shown) onChange?.(number)
  }
  const move = (count: number) => {
    const next = stepped(number ?? value ?? min ?? 0, step, count, min, max)
    setDraft(undefined)
    if (next !== value) onChange?.(next)
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e)
    if (e.defaultPrevented) return
    if (e.key === 'Enter') commit()
    else if (e.key === 'Escape' && draft !== undefined) {
      e.preventDefault() // the first Escape is the field's, not the window's around it
      e.stopPropagation()
      setDraft(undefined)
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      move((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))
    }
  }
  const field = (
    <span
      className={cx(fieldClass({ onCard, small, changed }, 'num', bad && 'bad', outside && !bad && 'out', disabled && 'off'), className)} style={{ width, ...style }}
      data-tip={bad ? (outside ? `Must be ${range}` : unclearComma(text) ? `Type ${text.replace(',', '')} or ${text.replace(',', '.')}` : 'Not a number') : outside ? `Outside ${range}` : undefined}
    >
      {start !== undefined && <span className="start">{start}</span>}
      <input
        type="text" inputMode="decimal" role="spinbutton" autoComplete="off" spellCheck={false} disabled={disabled} value={text}
        aria-valuenow={number} aria-valuemin={min} aria-valuemax={max} aria-invalid={bad}
        onChange={(e) => setDraft(e.target.value)} onKeyDown={keys} onFocus={(e) => e.target.select()}
        onBlur={(e) => {
          commit()
          if (bad) setDraft(undefined) // left behind unusable: back to what it was
          onBlur?.(e)
        }}
        {...rest}
      />
      {unit !== undefined && <span className="unit">{unit}</span>}
    </span>
  )
  if (!steppers) return field
  return (
    <span className="fx g6">
      {field}
      <IconButton icon="minus" filled label="Decrease" disabled={disabled} onClick={() => move(-1)} />
      <IconButton icon="plus" filled label="Increase" disabled={disabled} onClick={() => move(1)} />
    </span>
  )
}
