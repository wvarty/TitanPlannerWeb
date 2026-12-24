import './Field.css'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { IconButton } from './Button.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

/** How a field sits: `onCard` is a step lighter, for a card or a menu. */
export interface FieldLook {
  onCard?: boolean | undefined
  small?: boolean | undefined
  /** changed here and not yet written: the value is green */
  changed?: boolean | undefined
  width?: number | string | undefined
}
export const fieldClass = (l: FieldLook, ...more: (string | false | undefined)[]) => cx('fld', l.onCard && 'd', l.small && 'sm', l.changed && 'changed', ...more)

export interface FieldProps extends FieldLook, Omit<ComponentProps<'input'>, 'onChange' | 'value' | 'width'> {
  value: string
  onChange?: ((value: string) => void) | undefined
  icon?: IconName
  /** quiet words before the text: "Listen on" */
  start?: ReactNode
  /** after the text: a unit, a key */
  end?: ReactNode
  /** why it cannot be used as it is */
  error?: string | undefined
  /** a button that empties it, for searches */
  clearable?: boolean
}
/** One line of text. Name it with `aria-label`, or put it in a <Labeled>. */
export function Field({ value, onChange, icon, start, end, error, clearable, onCard, small, changed, width, className, disabled, style, ...rest }: FieldProps) {
  return (
    <span data-part="field" className={cx(fieldClass({ onCard, small, changed }, error !== undefined && 'bad', disabled && 'off'), className)} style={{ width, ...style }} data-tip={error}>
      {icon && <Icon name={icon} size={14} />}
      {start !== undefined && <span className="start">{start}</span>}
      <input type="text" value={value} disabled={disabled} aria-invalid={error !== undefined} spellCheck={false} autoComplete="off" onChange={(e) => onChange?.(e.target.value)} {...rest} />
      {end !== undefined && <span className="unit">{end}</span>}
      {clearable && value !== '' && <IconButton icon="x" iconSize={14} label="Clear" onClick={() => onChange?.('')} style={{ width: 20, height: 20, marginRight: -5 }} />}
    </span>
  )
}

/** A caption over a field. The field in it takes its name from the caption. */
export function Labeled({ label, children, error, className }: { label: string; children: ReactNode; error?: string | undefined; className?: string }) {
  const t = useT()
  const id = useId()
  return (
    <label className={cx('lf', className)} aria-describedby={error ? id : undefined}>
      <span className="cap">{t(label)}</span>
      {children}
      {error && <span className="msg" id={id}>{error}</span>}
    </label>
  )
}
