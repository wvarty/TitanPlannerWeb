import './Slide.css'
import { useRef, useState, type PointerEvent } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

/** Let go at this much of its way or more, it is sent. */
export const SENT_AT = 0.9
/** Whether a knob let go there sends: `moved` and `way` in px. */
export const isSent = (moved: number, way: number): boolean => way > 0 && moved >= way * SENT_AT
/** One short vibration, where there is one. */
export const buzz = (): void => { try { navigator.vibrate?.(20) } catch { /* not allowed before the first touch */ } }

export interface SlideProps {
  /** "Slide to RTL" */
  children: string
  onSent(): void
  /** red: arm and disarm */
  danger?: boolean
  disabled?: boolean
}
/**
 * What sends a command on touch, in place of the desktop's question: the knob is taken to the end and let go. Sooner it springs
 * back, and a canceled pointer sends nothing. Enter or Space on the knob does the same. spec/docs/13-mobile.md
 */
export function Slide({ children, onSent, danger, disabled }: SlideProps) {
  const t = useT()
  const [at, setAt] = useState<number>()
  const start = useRef<{ id: number; x: number; way: number }>(undefined)
  const send = () => {
    if (disabled) return
    buzz()
    onSent()
  }
  const moved = (e: PointerEvent) => { const s = start.current!; return Math.max(0, Math.min(s.way, e.clientX - s.x)) }
  return (
    <div className={cx('slide', danger && 'danger', disabled && 'off')} data-part="slide">
      <span className="words">{t(children)}</span>
      <button type="button" className={cx('knob', at === undefined && 'rests')} aria-label={t(children)} disabled={disabled} style={at === undefined ? undefined : { transform: `translateX(${at}px)` }}
        onPointerDown={(e) => {
          if (disabled || start.current || e.button !== 0) return
          const track = e.currentTarget.parentElement!
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = { id: e.pointerId, x: e.clientX, way: track.clientWidth - e.currentTarget.offsetWidth - 2 * e.currentTarget.offsetLeft }
          setAt(0)
        }}
        onPointerMove={(e) => { if (start.current?.id === e.pointerId) setAt(moved(e)) }}
        onPointerUp={(e) => {
          const s = start.current
          if (s?.id !== e.pointerId) return
          const go = isSent(moved(e), s.way)
          start.current = undefined
          setAt(undefined)
          if (go) send()
        }}
        onPointerCancel={(e) => {
          if (start.current?.id !== e.pointerId) return
          start.current = undefined
          setAt(undefined)
        }}
        onKeyDown={(e) => {
          if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return
          e.preventDefault()
          send()
        }}
      ><Icon name="right" size={22} stroke={2.6} /></button>
    </div>
  )
}
