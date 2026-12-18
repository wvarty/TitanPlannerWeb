import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { cx, Field, Popover } from '../components/index.ts'

/** A search with the names that start with what is typed under it. They are offered, never filled in. */
export function SearchBox({ value, onChange, suggest, label, width }: { value: string; onChange(text: string): void; suggest(text: string): string[]; label: string; width?: number | string }) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const names = open ? suggest(value) : []
  const pick = (name: string) => {
    onChange(name)
    setOpen(false)
    setActive(-1)
  }
  const keys = (e: KeyboardEvent) => {
    if (names.length === 0) return
    if (e.key === 'ArrowDown') setActive((active + 1) % names.length)
    else if (e.key === 'ArrowUp') setActive((active <= 0 ? names.length : active) - 1)
    else if (e.key === 'Enter') {
      if (names[active] === undefined) setOpen(false)
      else pick(names[active])
    }
    else if (e.key === 'Escape') setOpen(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div ref={box} style={{ flex: `0 1 ${typeof width === 'number' ? `${width}px` : width ?? 'auto'}`, minWidth: 110 }}>
      <Field
        icon="search" clearable value={value} placeholder="Search" aria-label={label} role="combobox" aria-expanded={names.length > 0} aria-controls={id} aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined} onKeyDown={keys} onBlur={() => setOpen(false)}
        onChange={(text) => {
          onChange(text)
          setOpen(text !== '')
          setActive(-1)
        }}
      />
      {names.length > 0 && box.current && (
        <Popover anchor={box.current} onClose={() => setOpen(false)} role="listbox" id={id} label="Suggestions" className="menu" style={{ maxHeight: 260 }} fit takeFocus={false}>
          {names.map((n, i) => (
            <div key={n} id={`${id}-${i}`} role="option" aria-selected={i === active} className={cx('mi', i === active && 'on')} ref={(el) => {
              if (i === active) el?.scrollIntoView({ block: 'nearest' })
            }} onClick={() => pick(n)}>{n}</div>
          ))}
        </Popover>
      )}
    </div>
  )
}
