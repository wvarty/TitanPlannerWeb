import './Popover.css'
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useLeave } from '../theme/motion.ts'
import { useTouch } from '../stores/form.ts'
import { IconButton } from './Button.tsx'
import { cx } from './cx.ts'
import { layerShown, showLayer } from './layer.ts'

/** What a popover hangs from: an element, or a point on the page (a right-click). */
export type Anchor = Element | { x: number; y: number }
export type Placement = 'below' | 'below-end' | 'right'

export interface PopoverProps {
  anchor: Anchor
  onClose(): void
  children: ReactNode
  placement?: Placement
  role?: string
  label?: string | undefined
  id?: string
  className?: string
  style?: CSSProperties
  /** at least as wide as what it hangs from */
  fit?: boolean
  /** focus goes into it (to what is marked data-autofocus, if anything is), and back to the anchor when it closes */
  takeFocus?: boolean
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  ref?: RefObject<HTMLDivElement | null>
  /** what a sheet is headed with on touch, where that is not `label` */
  title?: string | undefined
  /** stays at its field on touch as well: a list under a box that is typed in, which the keyboard would cover at the foot */
  anchored?: boolean
}

const gap = 4
/** Where a box of this size goes: beside its anchor, on the other side when there is no room, and always inside the window. */
export function place(box: { width: number; height: number }, at: { left: number; top: number; right: number; bottom: number }, placement: Placement, room: { width: number; height: number }) {
  const clamp = (v: number, size: number, total: number) => Math.max(gap, Math.min(v, total - size - gap))
  if (placement === 'right') {
    const right = at.right + gap
    const left = right + box.width + gap <= room.width ? right : at.left - gap - box.width
    return { left: clamp(left, box.width, room.width), top: clamp(at.top - 6, box.height, room.height) }
  }
  const below = at.bottom + gap
  const above = at.top - gap - box.height
  const top = below + box.height + gap <= room.height || above < gap ? below : above
  return { left: clamp(placement === 'below-end' ? at.right - box.width : at.left, box.width, room.width), top: clamp(top, box.height, room.height) }
}

/** the least a list is cut down to: a few rows */
const LEAST = 96
/**
 * How tall it may be: no taller than its own styles say (`own`, none: NaN) or than the window, and, hung under or over a control,
 * than the room on the roomier side of that control: a long list never lies over the field it belongs to.
 */
export function tallest(own: number, control: { top: number; bottom: number } | undefined, room: number): number {
  const window = room - 2 * gap, beside = control ? Math.max(room - control.bottom, control.top) - 2 * gap : Infinity
  return Math.max(Math.min(LEAST, window), Math.min(Number.isFinite(own) ? own : Infinity, window, beside))
}

/**
 * The layer under menus, lists and panels that hang from a control. It closes on Escape and on a press anywhere else. On touch it
 * is a sheet from the foot of the screen, over a scrim that takes the press which closes it.
 */
export function Popover({ anchor, onClose, children, placement = 'below', role, label, id, className, style, fit, takeFocus = true, onKeyDown, ref, title = label, anchored }: PopoverProps) {
  const sheet = useTouch() && !anchored
  const scrim = useRef<HTMLDivElement>(null)
  const own = useRef<HTMLDivElement>(null)
  const el = ref ?? own
  const inside = useRef(false)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })

  useLeave(el, 'menu')
  useLayoutEffect(() => {
    const box = el.current
    if (!box) return
    const back = document.activeElement
    if (sheet) {
      if (!layerShown(scrim.current!)) showLayer(scrim.current!)
      if (takeFocus && !box.contains(document.activeElement)) box.focus()
      return () => { if (takeFocus && back instanceof HTMLElement && back.isConnected) back.focus() }
    }
    if (!layerShown(box)) showLayer(box) // above everything, a modal window's scrim too
    const put = () => {
      const r = anchor instanceof Element ? anchor.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)
      if (fit) box.style.minWidth = `${r.width}px`
      // its styles' own limit is read without the one set here
      box.style.maxHeight = ''
      box.style.maxHeight = `${tallest(Number.parseFloat(getComputedStyle(box).maxHeight), anchor instanceof Element && placement !== 'right' ? r : undefined, window.innerHeight)}px`
      const at = place({ width: box.offsetWidth, height: box.offsetHeight }, r, placement, { width: window.innerWidth, height: window.innerHeight })
      box.style.left = `${at.left}px`
      box.style.top = `${at.top}px`
      // it grows out of what it hangs from
      const inside = (v: number, size: number) => `${Math.max(0, Math.min(v, size))}px`
      box.style.transformOrigin = `${inside((r.left + r.right) / 2 - at.left, box.offsetWidth)} ${inside((r.top + r.bottom) / 2 - at.top, box.offsetHeight)}`
    }
    put()
    const size = new ResizeObserver(put)
    size.observe(box)
    window.addEventListener('resize', put)
    if (takeFocus && !box.contains(document.activeElement)) (box.querySelector<HTMLElement>('[data-autofocus]') ?? box).focus()
    return () => {
      size.disconnect()
      window.removeEventListener('resize', put)
      const now = document.activeElement
      if (takeFocus && (box.contains(now) || now === document.body || now === null)) (anchor instanceof HTMLElement ? anchor : (back as HTMLElement | null))?.focus()
    }
  }, [anchor, el, fit, placement, takeFocus, sheet])

  useEffect(() => {
    // React's events bubble through portals, so a press in a submenu counts as inside this one
    const press = (e: PointerEvent) => {
      const was = inside.current
      inside.current = false
      if (was) return
      if (!(anchor instanceof Element && anchor.contains(e.target as Node))) close.current()
      else if (role === 'menu' && anchor.closest('button, [role="button"]')) {
        // a menu's own button closes it, as a second press does in TP's drop-downs; its click would open it again
        close.current()
        window.addEventListener('click', (c) => {
          if (anchor.contains(c.target as Node)) {
            c.stopPropagation()
            c.preventDefault()
          }
        }, { capture: true, once: true })
      }
    }
    const blur = () => close.current()
    window.addEventListener('pointerdown', press)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('pointerdown', press)
      window.removeEventListener('blur', blur)
    }
  }, [anchor, role])

  const box = (
    <div
      ref={el} data-part={role === 'menu' || role === 'listbox' ? 'menu' : 'popover'} popover={sheet ? undefined : 'manual'} tabIndex={-1} role={role} id={id} aria-label={label} className={cx('pop', sheet && 'sheet', className)} style={sheet ? undefined : style}
      onPointerDown={() => {
        inside.current = true
      }}
      onMouseDown={(e) => {
        if (!takeFocus) e.preventDefault() // the focus stays on the field it belongs to
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e)
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault() // or the window it is in closes as well
          e.stopPropagation()
          onClose()
        }
      }}
    >
      {sheet && <div className="sheet-top"><span className="h1 el grow">{title}</span><IconButton icon="x" label="Close" filled iconSize={20} onClick={onClose} /></div>}
      {children}
    </div>
  )
  return createPortal(
    // a press beside the sheet closes it and goes no further: not to the command that is under it
    sheet ? <div ref={scrim} popover="manual" className="sheet-scrim" onPointerDown={() => { inside.current = true }} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>{box}</div> : box,
    // everything outside a modal window is inert, so a popover of one goes inside it
    (anchor instanceof Element ? anchor.closest('dialog') : null) ?? document.querySelector('dialog:modal') ?? document.body,
  )
}
