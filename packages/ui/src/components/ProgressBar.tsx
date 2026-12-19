import './ProgressBar.css'
import { useRef } from 'react'
import { useFill } from '../theme/motion.ts'
import { cx } from './cx.ts'

export interface ProgressBarProps {
  /** 0 to 100; -1 when it is not known how far it is */
  value: number
  label: string
  tone?: 'good' | 'caution' | 'bad' | 'accent' | undefined
  large?: boolean
  /** a reading of the vehicle's and not a job: it shows each value at once */
  reading?: boolean
}
const tones = { good: 'gn', caution: 'yl', bad: 'rd', accent: 'cy' }
export function ProgressBar({ value, label, tone, large, reading = false }: ProgressBarProps) {
  const known = value >= 0
  const mark = useRef<HTMLElement>(null)
  useFill(mark, known ? Math.min(100, value) : undefined, !reading)
  return (
    <div className={cx('bar', large && 'lg', tone && tones[tone], !known && 'wait')} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(value) : undefined}>
      <i ref={mark} className="fill" />
    </div>
  )
}
