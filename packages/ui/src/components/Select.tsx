import './Menu.css'
import './Select.css'
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Icon } from '../theme/Icon.tsx'
import { fieldClass, type FieldLook } from './Field.tsx'
import { Popover } from './Popover.tsx'
import { cx } from './cx.ts'
import { useT } from './text.ts'

export interface Option<T> {
  value: T
  label: string
  /** quieter, at the right: the number a name stands for */
  hint?: ReactNode
  disabled?: boolean
  /** a caption above the first option of a group */
  group?: string
}

function Options<T>({ id, anchor, options, active, value, onActive, onPick, onClose, empty, title, anchored }: {
  id: string; anchor: Element; options: readonly Option<T>[]; active: number; value: T | undefined
  onActive(i: number): void; onPick(o: Option<T>): void; onClose(): void; empty: string; title?: string | undefined; anchored?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const byMouse = useRef(false)
  useEffect(() => {
    // under the pointer it is in sight already, and scrolling would move the list away from it
    if (!byMouse.current) box.current?.querySelector(`#${CSS.escape(`${id}-${active}`)}`)?.scrollIntoView({ block: 'nearest' })
    byMouse.current = false
  }, [active, id])
  return (
    <Popover anchor={anchor} onClose={onClose} role="listbox" id={id} className="menu opts" fit takeFocus={false} ref={box} title={title} {...(anchored && { anchored })}>
      {options.length === 0 && <div className="none">{empty}</div>}
      {options.map((o, i) => (
        <div key={i}>
          {o.group !== undefined && o.group !== options[i - 1]?.group && <div className="cap mh">{o.group}</div>}
          <div
            id={`${id}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.disabled} data-part="menu-item" className={cx('mi opt', i === active && 'on')}
            onPointerMove={(e) => {
              if (i === active || e.pointerType === 'touch') return
              byMouse.current = true
              onActive(i)
            }}
            onClick={() => !o.disabled && onPick(o)}
          >
            <span className="txt">{o.label}</span>
            {o.hint !== undefined && <span className="sub n">{o.hint}</span>}
            {o.value === value && <Icon name="check" size={14} />}
          </div>
        </div>
      ))}
    </Popover>
  )
}

/**
 * The options as they were when the list opened: what changes meanwhile (a joystick that is found) must not move
 * another option under the pointer. One that has gone by then, or is disabled, is not picked.
 */
function useHeld<T>(options: readonly Option<T>[], open: boolean) {
  const [held, setHeld] = useState(options)
  return {
    list: open && held.length > 0 ? held : options,
    hold: () => setHeld(options),
    still: (o: Option<T> | undefined) => o && options.find((x) => x.value === o.value && !x.disabled),
  }
}

const step = <T,>(options: readonly Option<T>[], from: number, by: 1 | -1): number => {
  for (let i = from + by; i >= 0 && i < options.length; i += by) if (!options[i]?.disabled) return i
  return from
}

export interface SelectProps<T> extends FieldLook {
  value: T | undefined
  options: readonly Option<T>[]
  onChange?: ((value: T) => void) | undefined
  /** its name; leave it out inside a <Labeled> */
  label?: string
  placeholder?: string
  disabled?: boolean
  style?: CSSProperties
}
/** One of a list. Typing goes to the option that starts with it. */
export function Select<T extends string | number>({ value, options, onChange, label, placeholder = '', disabled, onCard, small, changed, width, style }: SelectProps<T>) {
  const say = useT()
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [anchor, setAnchor] = useState<Element>()
  const [active, setActive] = useState(-1)
  const { list, hold, still } = useHeld(options, anchor !== undefined)
  const typed = useRef({ text: '', at: 0 })
  const chosen = options.findIndex((o) => o.value === value)

  const open = () => {
    if (disabled || !button.current) return
    setActive(chosen >= 0 ? chosen : step(options, -1, 1))
    hold()
    setAnchor(button.current)
  }
  const pick = (o: Option<T> | undefined) => {
    setAnchor(undefined)
    const now = still(o)
    if (now && now.value !== value) onChange?.(now.value)
  }
  const keys = (e: KeyboardEvent) => {
    if (!anchor) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      open()
    } else if (e.key === 'ArrowDown') setActive((a) => step(list, a, 1))
    else if (e.key === 'ArrowUp') setActive((a) => step(list, a, -1))
    else if (e.key === 'Home') setActive(step(list, -1, 1))
    else if (e.key === 'End') setActive(step(list, list.length, -1))
    else if (e.key === 'Enter' || (e.key === ' ' && e.timeStamp - typed.current.at > 700)) pick(list[active])
    else if (e.key === 'Escape') setAnchor(undefined)
    else if (e.key === 'Tab') return pick(list[active])
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = typed.current
      t.text = e.timeStamp - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase()
      t.at = e.timeStamp
      const hit = list.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text))
      if (hit >= 0) setActive(hit)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <>
      <button
        ref={button} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={anchor !== undefined} aria-controls={anchor && id} aria-label={say(label)}
        aria-activedescendant={anchor && active >= 0 ? `${id}-${active}` : undefined} disabled={disabled}
        data-part="select" className={fieldClass({ onCard, small, changed }, 'select', anchor !== undefined && 'open')} style={{ width, ...style }}
        onClick={() => (anchor ? setAnchor(undefined) : open())} onKeyDown={keys} onBlur={() => setAnchor(undefined)}
      >
        <span className={cx('el', chosen >= 0 ? 'v' : 't3')}>{options[chosen]?.label ?? (value === undefined ? say(placeholder) : String(value))}</span>
        <Icon name="down" size={small ? 13 : 14} />
      </button>
      {anchor && <Options id={id} anchor={anchor} options={list} active={active} value={value} onActive={setActive} onPick={pick} onClose={() => setAnchor(undefined)} title={say(label ?? placeholder)} empty="Nothing to choose from" />}
    </>
  )
}

export interface ComboboxProps extends FieldLook {
  value: string
  options: readonly Option<string>[]
  onChange?: ((value: string) => void) | undefined
  label?: string
  placeholder?: string
  disabled?: boolean
  /** takes text that is not in the list, if this says it may (TP's baud box) */
  allow?: (text: string) => boolean
}
/** A list that is searched by typing. What was typed counts on Enter or on leaving, when it is an option or `allow` takes it. */
export function Combobox({ value, options, onChange, label, placeholder, disabled, allow, onCard, small, changed, width }: ComboboxProps) {
  const say = useT()
  const id = useId()
  const field = useRef<HTMLSpanElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [anchor, setAnchor] = useState<Element>()
  const [draft, setDraft] = useState<string>()
  const [active, setActive] = useState(-1)
  const { list, hold, still } = useHeld(options, anchor !== undefined)
  const shown = options.find((o) => o.value === value)?.label ?? value
  const words = draft?.trim().toLowerCase().split(/\s+/) ?? []
  const found = draft === undefined ? list : list.filter((o) => words.every((w) => `${o.label} ${o.value}`.toLowerCase().includes(w)))

  const open = (text: string | undefined) => {
    if (!anchor) hold()
    setDraft(text)
    setActive(text === undefined ? options.findIndex((o) => o.value === value) : text ? 0 : -1)
    if (field.current) setAnchor(field.current)
  }
  const done = (next?: string) => {
    setAnchor(undefined)
    setDraft(undefined)
    if (next !== undefined && next !== value) onChange?.(next)
  }
  const commit = (o: Option<string> | undefined) => {
    const text = draft?.trim()
    const exact = text === undefined ? undefined : options.find((x) => x.label.toLowerCase() === text.toLowerCase())
    if (exact) done(exact.value)
    else if (text && allow?.(text)) done(text)
    else done(still(o)?.value)
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      if (anchor) setActive((a) => step(found, a, 1))
      else open(undefined)
    } else if (e.key === 'ArrowUp') setActive((a) => step(found, a, -1))
    else if (e.key === 'Enter' && anchor) commit(found[active])
    else if (e.key === 'Escape' && anchor) done()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <>
      <span
        ref={field} data-part="select" className={fieldClass({ onCard, small, changed }, 'num', 'combo', disabled && 'off')} style={{ width }}
        onMouseDown={(e) => {
          // the arrow and the edges are part of it: the text keeps the focus, or gets it
          if (disabled || e.button !== 0 || e.target === input.current) return
          e.preventDefault()
          input.current?.focus()
        }}
        onClick={(e) => {
          if (disabled) return
          if (e.target === input.current) {
            if (!anchor) open(undefined)
            return
          }
          e.preventDefault() // or the label it is in clicks the text as well, which would open it again
          if (anchor) commit(undefined)
          else open(undefined)
        }}
      >
        <input
          ref={input}
          type="text" role="combobox" aria-expanded={anchor !== undefined} aria-controls={anchor && id} aria-autocomplete="list" aria-label={say(label)} placeholder={say(placeholder)}
          aria-activedescendant={anchor && active >= 0 ? `${id}-${active}` : undefined} autoComplete="off" spellCheck={false} disabled={disabled} value={draft ?? shown}
          onChange={(e) => open(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={keys} onBlur={() => commit(undefined)}
        />
        <Icon name="down" size={small ? 13 : 14} />
      </span>
      {anchor && <Options id={id} anchor={anchor} options={found} active={active} value={value} onActive={setActive} onPick={(o) => done(still(o)?.value)} onClose={() => done()} anchored empty="Nothing found" />}
    </>
  )
}
