/** A card of options that a tick at the right of its title has on: off, all but the tick is gray and can't be changed. */
import type { ReactNode } from 'react'
import { Card, Checkbox, cx } from '../components/index.ts'

export function OptionCard({ title, label, tip, on, onChange, disabled, children }: {
  title: string
  /** the tick's name */
  label: string
  tip?: string
  on: boolean
  onChange(on: boolean): void
  /** it can't be had on */
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <Card title={title} className={cx('sitl-opt', !on && 'off')} end={<Checkbox label={label} checked={on} onChange={onChange} disabled={disabled} {...(tip !== undefined && { tip })} />}>
      <fieldset disabled={!on}>{children}</fieldset>
    </Card>
  )
}
