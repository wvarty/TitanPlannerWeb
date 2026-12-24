import './Tabs.css'
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../theme/Icon.tsx'
import { useFlip, useGlide } from '../theme/motion.ts'
import { MenuButton, type MenuEntry } from './Menu.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

export interface Tab<T extends string> { id: T; label: string; badge?: ReactNode }
export interface TabsProps<T extends string> {
  tabs: readonly Tab<T>[]
  value: T | undefined
  onChange(id: T): void
  label: string
  /** what "+" offers: the hidden tabs */
  add?: MenuEntry[]
  onTabContextMenu?: (id: T, e: MouseEvent) => void
  onTabDoubleClick?: (id: T) => void
  /**
   * Its tabs are dragged to another place in it, and to the strips with the same group: `onDrop` gets the tab, the
   * strip's name it was let go on, and where it goes there, before the tab at that index as the strip is now. Not called
   * for a tab let go where it was, or off every strip. TP FlatTabs.DragGroup.
   */
  drag?: { group: string; strip: string; onDrop(id: T, strip: string, at: number): void }
}

/** Where a tab let go at x goes among a strip's tabs: before the first whose middle is right of x, else after the last. TP FlatTabs.DropIndexAt. */
export function dropIndex(tabs: readonly { index: number; left: number; width: number }[], x: number): { at: number; x: number } {
  for (const t of tabs) if (x < t.left + t.width / 2) return { at: t.index, x: t.left }
  const last = tabs.at(-1)
  return last ? { at: last.index + 1, x: last.left + last.width } : { at: 0, x }
}
interface Drop { strip: string; at: number; x: number; top: number; height: number }
/** The strip of the group under a point, 10 px above and below it counting (TP FlatTabs.RowAt), and where a tab goes in it. */
function dropAt(group: string, x: number, y: number): Drop | undefined {
  for (const el of document.querySelectorAll<HTMLElement>('[data-tab-group]')) {
    if (el.dataset['tabGroup'] !== group) continue
    const r = el.getBoundingClientRect()
    if (r.width === 0 || x < r.left || x > r.right || y < r.top - 10 || y > r.bottom + 10) continue
    const tabs = [...el.querySelectorAll<HTMLElement>(':scope > [role=tab][data-index]')].map((b) => {
      const box = b.getBoundingClientRect()
      return { index: Number(b.dataset['index']), left: box.left, width: box.width }
    })
    const d = dropIndex(tabs, x)
    return { strip: el.dataset['strip'] ?? '', ...d, top: r.top + 6, height: r.height - 12 }
  }
  return undefined
}
/** How many of these widths fit, keeping room for "More" when they do not all. */
export function fitting(widths: readonly number[], room: number, more: number, gap = 2): number {
  const sum = (n: number) => widths.slice(0, n).reduce((a, w) => a + w + gap, 0)
  if (sum(widths.length) - gap <= room) return widths.length
  let n = widths.length - 1
  while (n > 0 && sum(n) + more > room) n--
  return n
}
/**
 * The tabs shown, by index: those that fit, and the open one in the last place when it would be in More. Its own width counts,
 * so a wide open tab pushes one more into More rather than past the strip's end.
 */
export function showing(widths: readonly number[], room: number, more: number, open: number | undefined, gap = 2): number[] {
  const n = fitting(widths, room, more, gap)
  const first = (k: number) => Array.from({ length: k }, (_, i) => i)
  if (open === undefined || open < n || n === 0) return first(n)
  let k = n - 1
  while (k > 0 && widths.slice(0, k).reduce((a, w) => a + w + gap, 0) + widths[open]! + gap + more > room) k--
  return [...first(k), open]
}

/** A tab strip. Tabs that do not fit go into More; the open one always shows. The panel under it is the caller's, `role="tabpanel"`. */
export function Tabs<T extends string>({ tabs, value, onChange, label, add, onTabContextMenu, onTabDoubleClick, drag }: TabsProps<T>) {
  const [dragging, setDragging] = useState<{ id: T; label: string; x: number; y: number; dx: number; dy: number; drop: Drop | undefined }>()
  // a click that ends a drag is not one on the tab
  const dragged = useRef(false)
  const press = (e: PointerEvent<HTMLButtonElement>, t: Tab<T>) => {
    if (!drag || e.button !== 0) return
    const from = tabs.indexOf(t)
    const start = { x: e.clientX, y: e.clientY }
    const box = e.currentTarget.getBoundingClientRect()
    let on = false
    let drop: Drop | undefined
    const move = (m: globalThis.PointerEvent) => {
      // picked up once the pointer leaves the drag distance (SystemInformation.DragSize, 4 px)
      if (!on && Math.abs(m.clientX - start.x) <= 2 && Math.abs(m.clientY - start.y) <= 2) return
      on = true
      drop = dropAt(drag.group, m.clientX, m.clientY)
      // where it is already: no line, and nothing done if it is let go there
      if (drop && drop.strip === drag.strip && (drop.at === from || drop.at === from + 1)) drop = undefined
      document.body.style.cursor = dropAt(drag.group, m.clientX, m.clientY) ? '' : 'no-drop'
      setDragging({ id: t.id, label: say(t.label), x: m.clientX, y: m.clientY, dx: start.x - box.left, dy: start.y - box.top, drop })
    }
    const end = (done: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
      document.body.style.cursor = ''
      setDragging(undefined)
      if (!on) return
      dragged.current = true
      setTimeout(() => { dragged.current = false })
      if (done && drop) drag.onDrop(t.id, drop.strip, drop.at)
    }
    const up = () => end(true)
    const cancel = () => end(false)
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== 'Escape' || !on) return
      k.preventDefault()
      k.stopPropagation()
      end(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
  }
  const say = useT()
  const bar = useRef<HTMLDivElement>(null)
  const sizes = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState<{ widths: number[]; room: number; more: number }>()
  useGlide(bar, ':scope>.tab.on', [{ of: '::after', sized: 'width' }])
  useFlip(bar)
  const names = tabs.map((x) => say(x.label)).join('\n')
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => {
      const widths = [...(sizes.current?.children ?? [])].map((c) => (c as HTMLElement).offsetWidth)
      const more = widths.pop() ?? 0
      setMeasured({ widths, room: el.clientWidth - (add ? 34 : 0), more })
    }
    const seen = new ResizeObserver(measure)
    seen.observe(el)
    void document.fonts.ready.then(measure)
    return () => seen.disconnect()
  }, [names, add])

  const at = tabs.findIndex((t) => t.id === value)
  const measuredAll = measured?.widths.length === tabs.length
  const shown = measured && measuredAll ? showing(measured.widths, measured.room, measured.more, at < 0 ? undefined : at).map((i) => tabs[i]!) : tabs.slice()
  const rest = tabs.filter((t) => !shown.includes(t))
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const now = shown.findIndex((t) => t.id === value)
    const next = e.key === 'ArrowRight' ? now + 1 : e.key === 'ArrowLeft' ? now - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? shown.length - 1 : undefined
    const tab = next === undefined ? undefined : shown[(next + shown.length) % shown.length]
    if (!tab || !(e.target as HTMLElement).matches('[role=tab]')) return
    e.preventDefault()
    onChange(tab.id)
    bar.current?.querySelectorAll<HTMLElement>('[role=tab]')[shown.indexOf(tab)]?.focus()
  }
  return (
    <div className="tabs" data-part="tabs" ref={bar} role="tablist" aria-label={say(label)} onKeyDown={keys} {...(drag && { 'data-tab-group': drag.group, 'data-strip': drag.strip })}>
      {shown.map((t) => (
        <button
          key={t.id} type="button" role="tab" className={cx('tab', t.id === value && 'on', dragging?.id === t.id && 'lifted')} aria-selected={t.id === value} tabIndex={t.id === value || (!open && t === shown[0]) ? 0 : -1}
          data-index={tabs.indexOf(t)} data-flip={t.id}
          onPointerDown={(e) => press(e, t)}
          onClick={() => { if (!dragged.current) onChange(t.id) }} onDoubleClick={() => onTabDoubleClick?.(t.id)} onContextMenu={(e) => onTabContextMenu?.(t.id, e)}
        >
          {say(t.label)}{t.badge}
        </button>
      ))}
      {rest.length > 0 && (
        <MenuButton className="tab" label="More tabs" entries={rest.map((t) => ({ label: t.label, onSelect: () => onChange(t.id) }))}>More<Icon name="down" size={13} /></MenuButton>
      )}
      <span className="grow" />
      {add && add.length > 0 && <MenuButton className="tab" label="Add a tab" placement="below-end" entries={add}><Icon name="plus" size={15} /></MenuButton>}
      <div className="sizes" ref={sizes} aria-hidden>
        {tabs.map((t) => <span key={t.id} className="tab">{say(t.label)}{t.badge}</span>)}
        <span className="tab">More<Icon name="down" size={13} /></span>
      </div>
      {dragging && createPortal(
        <>
          <div className="tab tab-ghost" aria-hidden style={{ left: dragging.x - dragging.dx, top: dragging.y - dragging.dy }}>{dragging.label}</div>
          {dragging.drop && <div className="tab-drop" aria-hidden style={{ left: dragging.drop.x - 1, top: dragging.drop.top, height: dragging.drop.height }} />}
        </>,
        document.body,
      )}
    </div>
  )
}
