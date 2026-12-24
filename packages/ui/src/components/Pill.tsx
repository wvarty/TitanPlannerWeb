import './Pill.css'
import type { ComponentProps } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { cx } from './cx.ts'

/** A see-through strip over a map or video. */
export function Pill({ className, ...rest }: ComponentProps<'div'>) {
  return <div data-part="pill" className={cx('pill', className)} {...rest} />
}
/** The square button over a map. `pressed` makes it a toggle. */
export function Disc({ icon, label, pressed, className, ...rest }: { icon: IconName; label: string; pressed?: boolean } & Omit<ComponentProps<'button'>, 'type'>) {
  return <button type="button" data-part="map-button" className={cx('disc', className)} aria-label={label} data-tip={label} aria-pressed={pressed} {...rest}><Icon name={icon} size={18} /></button>
}
/** A control of the top bar. */
export function Chip({ className, ...rest }: Omit<ComponentProps<'button'>, 'type'>) {
  return <button type="button" data-part="chip" className={cx('chip', className)} {...rest} />
}
export function Dot({ tone }: { tone?: 'good' | 'caution' | 'bad' | 'connected' | undefined }) {
  return <i className={cx('dot', tone === 'good' && 'gn', tone === 'caution' && 'yl', tone === 'bad' && 'rd', tone === 'connected' && 'up')} />
}
