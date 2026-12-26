import './Menu.css'
import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon, type IconName } from '../theme/Icon.tsx'
import { Tick } from './Checkbox.tsx'
import { Popover, type Anchor, type Placement } from './Popover.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

export interface MenuItem {
  label: string
  onSelect?: () => void
  icon?: IconName
  /** at the right: a key, a value */
  end?: ReactNode
  shortcut?: string
  /** shows a tick box; the menu stays open when it is pressed */
  checked?: boolean
  disabled?: boolean
  tone?: 'accent' | 'danger'
  /** a menu of its own */
  items?: MenuEntry[]
}
export type MenuEntry = MenuItem | 'divider' | { heading: string }
const isItem = (e: MenuEntry): e is MenuItem => e !== 'divider' && 'label' in e

export interface MenuProps {
  entries: MenuEntry[]
  anchor: Anchor
  onClose(): void
  label?: string | undefined
  /** what its sheet is headed with on touch */
  title?: string | undefined
  placement?: Placement
  /** opened from the keyboard: the first item has the focus at once */
  startAtFirst?: boolean
  /** a submenu closes everything above it once something in it was chosen */
  onChosen?: () => void
  /** the pointer is on an item of this menu or of one below it */
  onHover?: () => void
}
export function Menu({ entries, anchor, onClose, label, title, placement, startAtFirst, onChosen = onClose, onHover }: MenuProps) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [sub, setSub] = useState<{ index: number; anchor: Element; byKey: boolean }>()
  const hover = useRef<number>(undefined)
  const typed = useRef({ text: '', at: 0 })

  const buttons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>(':scope > .mi') ?? [])]
  const focusAt = (i: number) => {
    const all = buttons()
    all[(i + all.length) % all.length]?.focus()
  }
  const open = (index: number, at: Element, byKey: boolean) => setSub({ index, anchor: at, byKey })
  const choose = (item: MenuItem, index: number, at: Element, byKey: boolean) => {
    if (item.disabled) return
    if (item.items) return open(index, at, byKey)
    if (item.checked === undefined) onChosen()
    item.onSelect?.()
  }
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target instanceof Node && !box.current?.contains(e.target)) return // a submenu's
    const all = buttons()
    const now = all.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') focusAt(now + 1)
    else if (e.key === 'ArrowUp') focusAt(now < 0 ? -1 : now - 1)
    else if (e.key === 'Home') focusAt(0)
    else if (e.key === 'End') focusAt(-1)
    else if (e.key === 'Tab') onChosen()
    else if (e.key === 'ArrowRight' && all[now]?.ariaHasPopup) all[now].click()
    else if (e.key === 'ArrowLeft' && placement === 'right') onClose()
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const was = typed.current
      was.text = e.timeStamp - was.at < 700 ? was.text + e.key.toLowerCase() : e.key.toLowerCase()
      was.at = e.timeStamp
      const from = was.text.length > 1 ? Math.max(0, now) : now + 1
      const hit = [...all.slice(from), ...all.slice(0, from)].find((b) => b.textContent.trim().toLowerCase().startsWith(was.text))
      hit?.focus()
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const above = sub && entries[sub.index]
  const submenu = above && isItem(above) ? above.items : undefined
  return (
    <Popover anchor={anchor} onClose={onClose} role="menu" label={t(label)} title={t(title ?? label)} className="menu" onKeyDown={keys} ref={box} {...(placement ? { placement } : {})}>
      {entries.map((entry, i) => {
        if (entry === 'divider') return <div key={i} className="ms" role="separator" />
        if (!isItem(entry)) return <div key={i} className="cap mh" role="presentation">{t(entry.heading)}</div>
        const opened = sub?.index === i
        return (
          <button
            key={i} type="button" tabIndex={-1} role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={entry.checked}
            aria-disabled={entry.disabled} aria-haspopup={entry.items ? 'menu' : undefined} aria-expanded={entry.items ? opened : undefined}
            data-part="menu-item" className={cx('mi', opened && 'on', entry.tone === 'accent' && 'cy', entry.tone === 'danger' && 'rd')}
            data-autofocus={(startAtFirst && i === entries.findIndex(isItem)) || undefined}
            onClick={(e) => choose(entry, i, e.currentTarget, e.detail === 0)}
            onPointerMove={(e) => {
              if (e.pointerType === 'touch') return
              onHover?.()
              if (opened) {
                // back from a neighbour that was about to open
                window.clearTimeout(hover.current)
                if (box.current?.contains(document.activeElement)) e.currentTarget.focus()
                return
              }
              if (document.activeElement === e.currentTarget) return
              e.currentTarget.focus()
              const at = e.currentTarget
              window.clearTimeout(hover.current)
              // a moment, so crossing the items on the way to a submenu does not close it
              hover.current = window.setTimeout(() => (entry.items && !entry.disabled ? open(i, at, false) : setSub(undefined)), 120)
            }}
          >
            {entry.icon && <Icon name={entry.icon} />}
            <span className="txt">{t(entry.label)}</span>
            {entry.end !== undefined && <span className="end n s12">{entry.end}</span>}
            {entry.shortcut && <span className="kbd">{entry.shortcut}</span>}
            {entry.checked !== undefined && <Tick on={entry.checked} />}
            {entry.items && <Icon name="right" size={14} />}
          </button>
        )
      })}
      {sub && submenu && (
        // a menu of its own for each item: what was open in another one's is not open in this one
        <Menu
          key={sub.index} entries={submenu} title={above && isItem(above) ? above.label : undefined} anchor={sub.anchor} placement="right" startAtFirst={sub.byKey} onClose={() => setSub(undefined)} onChosen={onChosen}
          onHover={() => {
            // it got here: the item it crossed on the way does not open any more
            window.clearTimeout(hover.current)
            onHover?.()
          }}
        />
      )}
    </Popover>
  )
}

export interface MenuButtonProps {
  entries: MenuEntry[] | (() => MenuEntry[])
  children?: ReactNode
  className?: string
  style?: CSSProperties
  label?: string | undefined
  placement?: Placement
  disabled?: boolean
}
/** A button that opens a menu. It looks like whatever `className` says ("btn", "ib", "chip"). */
export function MenuButton({ entries, children, className = 'btn', style, label, placement = 'below', disabled }: MenuButtonProps) {
  const t = useT()
  const [at, setAt] = useState<{ el: Element; byKey: boolean }>()
  return (
    <>
      <button
        type="button" className={className} style={style} aria-label={t(label)} data-tip={t(label)} aria-haspopup="menu" aria-expanded={at !== undefined} disabled={disabled}
        onClick={(e) => setAt(at ? undefined : { el: e.currentTarget, byKey: e.detail === 0 })}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' || at) return
          e.preventDefault()
          setAt({ el: e.currentTarget, byKey: true })
        }}
      >
        {t(children)}
      </button>
      {at && <Menu entries={typeof entries === 'function' ? entries() : entries} anchor={at.el} label={label} placement={placement} startAtFirst={at.byKey} onClose={() => setAt(undefined)} />}
    </>
  )
}

/** A right-click menu: spread `onContextMenu` on the element and render `menu` beside it. */
export function useContextMenu(entries: MenuEntry[] | ((e: { x: number; y: number }) => MenuEntry[]), label?: string) {
  const [open, setOpen] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] }>()
  return {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const at = { x: e.clientX, y: e.clientY }
      const list = typeof entries === 'function' ? entries(at) : entries
      if (list.length) setOpen({ at, entries: list })
    },
    menu: open && <Menu entries={open.entries} anchor={open.at} label={label} onClose={() => setOpen(undefined)} />,
  }
}
export function ContextMenu({ entries, label, children, className, style }: {
  entries: MenuEntry[] | ((e: { x: number; y: number }) => MenuEntry[]); label?: string; children: ReactNode; className?: string; style?: CSSProperties
}) {
  const { onContextMenu, menu } = useContextMenu(entries, label)
  return (
    <div className={className} style={style} onContextMenu={onContextMenu}>
      {children}
      {menu}
    </div>
  )
}
