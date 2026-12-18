import './ProgressBar.css'
import { cx } from './cx.ts'

export interface ProgressBarProps {
  /** 0 to 100; -1 when it is not known how far it is */
  value: number
  label: string
  tone?: 'good' | 'caution' | 'bad' | 'accent' | undefined
  large?: boolean
}
const tones = { good: 'gn', caution: 'yl', bad: 'rd', accent: 'cy' }
export function ProgressBar({ value, label, tone, large }: ProgressBarProps) {
  const known = value >= 0
  return (
    <div className={cx('bar', large && 'lg', tone && tones[tone], !known && 'wait')} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(value) : undefined}>
      <i style={known ? { width: `${Math.min(100, value)}%` } : undefined} />
    </div>
  )
}
