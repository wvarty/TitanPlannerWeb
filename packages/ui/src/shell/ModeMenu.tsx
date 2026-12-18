import './ModeMenu.css'
import { useId, useState } from 'react'
import { Tick } from '../components/Checkbox.tsx'
import { Field } from '../components/Field.tsx'
import { Popover } from '../components/Popover.tsx'
import { cx } from '../components/cx.ts'
import { Icon } from '../theme/Icon.tsx'
import type { Mode, usePins } from './modes.ts'

/**
 * TP ToolStripVehicleState's list: the modes on the vehicle's switch, then the rest with the starred ones first, each with a
 * pin for the toolbar.
 */
export function ModeMenu({ anchor, modes, configured, current, pins, onPick, onClose }: {
  anchor: Element; modes: readonly Mode[]; configured: readonly string[]; current: string; pins: ReturnType<typeof usePins>; onPick(mode: string): void; onClose(): void
}) {
  const id = useId()
  const [search, setSearch] = useState('')
  const wanted = (m: string) => m.toLowerCase().includes(search.trim().toLowerCase())
  const order = new Intl.Collator('en')
  const star = (m: string) => (pins.favorites.includes(m) ? 0 : 1)
  const first = configured.filter(wanted)
  const rest = modes.map((m) => m.name).filter((m) => !configured.includes(m) && wanted(m)).sort((a, b) => star(a) - star(b) || order.compare(a, b))
  const all = [...first, ...rest]
  const [active, setActive] = useState(current)
  const at = all.includes(active) ? active : all[0]

  const line = (mode: string) => {
    const own = configured.includes(mode)
    return (
      <div
        key={mode} id={`${id}-${mode}`} role="option" aria-selected={mode === current} className={cx('mi', mode === at && 'on')} onPointerMove={() => setActive(mode)} onClick={() => onPick(mode)}
        ref={mode === at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
      >
        <span className={cx('txt', mode === current && 'bb')}>{mode}</span>
        {!own && (
          <button type="button" tabIndex={-1} className="quiet" aria-label={`Star ${mode}`} data-tip="Keep near the top" aria-pressed={pins.favorites.includes(mode)} onClick={(e) => {
            e.stopPropagation()
            pins.toggleFavorite(mode)
          }}><Icon name="star" size={13} /></button>
        )}
        {!(own && pins.pinAll) && (
          <button type="button" tabIndex={-1} className={own ? undefined : 'quiet'} aria-label={`Pin ${mode}`} data-tip="Pin to the top bar" aria-pressed={pins.pinned.includes(mode)} onClick={(e) => {
            e.stopPropagation()
            pins.togglePin(mode)
          }}><Icon name="pin" size={13} /></button>
        )}
      </div>
    )
  }
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="Flight modes" className="menu modes">
      <Field
        onCard icon="search" placeholder="Search modes" aria-label="Search modes" value={search} onChange={setSearch} data-autofocus
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={at && `${id}-${at}`}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
          if (step && at) setActive(all[(all.indexOf(at) + step + all.length) % all.length] ?? at)
          else if (e.key === 'Enter' && at) onPick(at)
          else return
          e.preventDefault()
        }}
      />
      <div role="listbox" id={id} aria-label="Flight modes">
        {first.length > 0 && <div className="cap mh">Configured modes</div>}
        {first.map(line)}
        {first.length > 0 && rest.length > 0 && <div className="ms" />}
        {rest.length > 0 && <div className="cap mh">All modes</div>}
        {rest.map(line)}
        {all.length === 0 && <div className="mh t3">No such mode</div>}
      </div>
      {configured.length > 0 && <>
        <div className="ms" />
        <button type="button" className="mi cy" role="checkbox" aria-checked={pins.pinAll} onClick={() => pins.setPinAll(!pins.pinAll)}><span className="txt">Pin All</span><Tick on={pins.pinAll} /></button>
      </>}
    </Popover>
  )
}
