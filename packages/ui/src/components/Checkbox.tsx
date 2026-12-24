import './Checkbox.css'
import type { ReactNode } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

/** The box alone, for a row or menu item that is itself the control. */
export function Tick({ on, mixed }: { on: boolean; mixed?: boolean }) {
  return <span data-part="checkbox" className={cx('ck', (on || mixed) && 'on')}><Icon name={mixed ? 'minus' : 'check'} size={12} stroke={3} /></span>
}

export interface CheckboxProps {
  checked: boolean
  onChange?: ((checked: boolean) => void) | undefined
  children?: ReactNode
  /** its name, when there is no text beside it */
  label?: string
  /** neither on nor off: a group whose members differ */
  mixed?: boolean
  disabled?: boolean | undefined
  /** in a toolbar: smaller and quieter */
  small?: boolean
  tip?: string
}
export function Checkbox({ checked, onChange, children, label, mixed = false, disabled, small, tip }: CheckboxProps) {
  const t = useT()
  return (
    <label className={cx('ckl', small && 'small', disabled && 'off')} data-tip={t(tip)}>
      <input
        type="checkbox" checked={checked} disabled={disabled} aria-label={t(label)} onChange={(e) => onChange?.(e.target.checked)}
        ref={(el) => {
          if (el) el.indeterminate = mixed
        }}
      />
      <Tick on={checked} mixed={mixed} />
      {t(children)}
    </label>
  )
}
