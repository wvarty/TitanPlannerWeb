import './Splitter.css'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { useSetting } from '../stores/settings.ts'
import { usePush } from '../theme/motion.ts'
import { cx } from './cx.ts'

/** the bar's width, the gap between any two panels: Splitter.css */
const BAR = 6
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
  /** the sized side's largest size in a whole of this size, where the other side needs more than `minOther` can say */
  most?: ((box: { width: number; height: number }) => number) | undefined
  /** which side has the size; the other takes the rest */
  sized?: 'first' | 'second'
  label: string
  /** Whether the sized side is there. It comes in from its edge and goes out to it, and pushes the other, which stays the same element. */
  open?: boolean
  children: [ReactNode, ReactNode]
}
/** Two parts and the bar between them. A double click puts it back. */
export function Splitter({ id, direction, initial, min = 120, minOther = 120, most, sized = 'first', label, open = true, children }: SplitterProps) {
  const box = useRef<HTMLDivElement>(null)
  const [saved, save] = useSetting(`split_${id}`, 0)
  const [live, setLive] = useState<number>()
  const drag = useRef<{ from: number; size: number }>(undefined)
  const down = direction === 'down'
  const [whole, setBox] = useState<{ width: number; height: number }>()
  const relative = typeof initial === 'function' || most !== undefined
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
  // `min` wins where there is room for neither
  const largest = most && whole ? Math.max(min, Math.floor(most(whole))) : Infinity
  const size = Math.min(live ?? (saved || first), largest)

  const sizedSide = useRef<HTMLDivElement>(null)
  const [there, setThere] = useState(open)
  if (open && !there) setThere(true)
  usePush(sizedSide, open, () => setThere(false), down ? (sized === 'first' ? 'Top' : 'Bottom') : sized === 'first' ? 'Left' : 'Right')

  const fit = (v: number) => {
    const room = (down ? box.current?.clientHeight : box.current?.clientWidth) ?? Infinity
    return Math.round(Math.max(min, Math.min(v, room - minOther - BAR, largest)))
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
  const style = { [down ? 'height' : 'width']: size, [down ? 'maxHeight' : 'maxWidth']: `calc(100% - ${minOther + BAR}px)` }
  const side = (first: boolean) => {
    const mine = first === (sized === 'first')
    if (!mine) return <div className="side rest">{children[first ? 0 : 1]}</div>
    return (open || there) && <div ref={sizedSide} className="side sized" style={style} inert={!open} aria-hidden={!open || undefined}>{children[first ? 0 : 1]}</div>
  }
  return (
    <div className={cx('split', down && 'down', !(open && there) && 'shut')} ref={box}>
      {side(true)}
      <div
        className={cx('sbar', live !== undefined && 'drag')} role="separator" tabIndex={open ? 0 : -1} aria-hidden={!open || undefined} aria-label={label} aria-orientation={down ? 'horizontal' : 'vertical'} aria-valuenow={size} aria-valuemin={min}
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
