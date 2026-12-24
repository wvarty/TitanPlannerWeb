import './Tag.css'
import type { CSSProperties, ReactNode } from 'react'
import { cx } from './cx.ts'

export type Tone = 'good' | 'caution' | 'bad' | 'accent' | 'bright' | 'nav' | 'armed'
const tones = { good: 'gn', caution: 'yl', bad: 'rd', accent: 'cy', bright: 'wh', nav: 'mg', armed: 'armed' }
export function Tag({ tone, children, style }: { tone?: Tone | undefined; children: ReactNode; style?: CSSProperties }) {
  return <span data-part="tag" className={cx('tag', tone && tones[tone])} style={style}>{children}</span>
}

/** MAV_SEVERITY, shortened to fit: 0 emergency to 7 debug */
const severities = [['EMERG', 'crit'], ['ALERT', 'crit'], ['CRIT', 'crit'], ['ERROR', 'crit'], ['WARN', 'warn'], ['NOTICE', 'notice'], ['INFO', ''], ['DEBUG', '']] as const
export function SeverityTag({ severity }: { severity: number }) {
  const [name, look] = severities[severity] ?? [String(severity), '']
  return <span className={cx('sev', look)}>{name}</span>
}
