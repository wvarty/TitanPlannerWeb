import './Splitter.css'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useSetting } from '../stores/settings.ts'
import { cx } from './cx.ts'

export interface SplitterProps {
  /** names the setting that remembers the position, `split_<id>` */
  id: string
  /** `across`: side by side. `down`: one over the other */
  direction: 'across' | 'down'
  /** the sized side's first size in px, or from the size of the whole, which it follows until the bar is moved */
  initial: number | ((box: { width: number; height: number }) => number)
  min?: number
  /** what the other side keeps */
  minOther?: number
  /** which side has the size; the other takes the rest */
  sized?: 'first' | 'second'
  label: string
  children: [ReactNode, ReactNode]
}
/** Two parts and the bar between them. A double click puts it back. */
export function Splitter({ id, direction, initial, min = 120, minOther = 120, sized = 'first', label, children }: SplitterProps) {
  const box = useRef<HTMLDivElement>(null)
  const [saved, save] = useSetting(`split_${id}`, 0)
  const [live, setLive] = useState<number>()
  const drag = useRef<{ from: number; size: number }>(undefined)
  const down = direction === 'down'
  const [whole, setBox] = useState<{ width: number; height: number }>()
  const relative = typeof initial === 'function'
  useLayoutEffect(() => {
    const el = box.current
    if (!relative || !el) return
    const take = () => setBox((b) => (b?.width === el.clientWidth && b.height === el.clientHeight ? b : { width: el.clientWidth, height: el.clientHeight }))
    take()
    const watch = new ResizeObserver(take)
    watch.observe(el)
    return () => watch.disconnect()
  }, [relative])
  const first = typeof initial === 'number' ? initial : whole ? Math.round(initial(whole)) : 0
  const size = live ?? (saved || first)

  const fit = (v: number) => {
    const room = (down ? box.current?.clientHeight : box.current?.clientWidth) ?? Infinity
    return Math.round(Math.max(min, Math.min(v, room - minOther - 4)))
  }
  const sign = sized === 'first' ? 1 : -1
  const at = (e: PointerEvent) => (down ? e.clientY : e.clientX)
  const end = () => {
    drag.current = undefined
    if (live !== undefined) save(live)
    setLive(undefined)
  }
  const keys = (e: KeyboardEvent) => {
    const d = { [down ? 'ArrowDown' : 'ArrowRight']: 1, [down ? 'ArrowUp' : 'ArrowLeft']: -1 }[e.key]
    if (d === undefined) return
    e.preventDefault()
    save(fit(size + d * sign * (e.shiftKey ? 50 : 10)))
  }
  const style = { [down ? 'height' : 'width']: size, [down ? 'maxHeight' : 'maxWidth']: `calc(100% - ${minOther + 4}px)` }
  const side = (first: boolean) => {
    const mine = first === (sized === 'first')
    return <div className={cx('side', mine ? 'sized' : 'rest')} style={mine ? style : undefined}>{children[first ? 0 : 1]}</div>
  }
  return (
    <div className={cx('split', down && 'down')} ref={box}>
      {side(true)}
      <div
        className={cx('sbar', live !== undefined && 'drag')} role="separator" tabIndex={0} aria-label={label} aria-orientation={down ? 'horizontal' : 'vertical'} aria-valuenow={size} aria-valuemin={min}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { from: at(e), size: fit(size) }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (d) setLive(fit(d.size + sign * (at(e) - d.from)))
        }}
        onPointerUp={end} onLostPointerCapture={end} onDoubleClick={() => save(0)} onKeyDown={keys}
      />
      {side(false)}
    </div>
  )
}
