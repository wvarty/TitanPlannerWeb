import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import { allValues, symbolIn, unitFor } from '@tgcs/core/dashboard/values.ts'
import type { PlannerUnits } from '@tgcs/core/dashboard/units.ts'
import { cx, Field, Popover, type Anchor, type Option } from '../../components/index.ts'

/** Every value a tile can show, in sections by what they are about, with the unit each is in. TP DashboardTileWindow.ValueItems. */
export const valueOptions = (customNames: ReadonlyMap<string, string>, planner: PlannerUnits): (Option<string> & { group: string })[] =>
  allValues(customNames).map((v) => ({ value: v.name, label: v.label, group: v.group, hint: symbolIn(v, unitFor(v, '', planner)) || undefined }))

/** The values to pick a new tile's from, opened over a place; searched by their names and sections. */
export function ValueList({ anchor, customNames, planner, onPick, onClose }: { anchor: Anchor; customNames: ReadonlyMap<string, string>; planner: PlannerUnits; onPick(value: string): void; onClose(): void }) {
  const id = useId()
  const options = useMemo(() => valueOptions(customNames, planner), [customNames, planner])
  const [text, setText] = useState(''), [active, setActive] = useState(0)
  const words = text.trim().toLowerCase().split(/\s+/)
  const found = options.filter((o) => words.every((w) => `${o.label} ${o.value} ${o.group}`.toLowerCase().includes(w)))
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive(Math.min(found.length - 1, active + 1))
    else if (e.key === 'ArrowUp') setActive(Math.max(0, active - 1))
    else if (e.key === 'Enter') { if (found[active]) onPick(found[active].value) } else return
    e.preventDefault()
  }
  return (
    <Popover anchor={anchor} onClose={onClose} role="dialog" label="Add Tile" className="menu opts dash-values" onKeyDown={keys}>
      <Field
        icon="search" value={text} placeholder="Search" aria-label="Search values" data-autofocus role="combobox" aria-expanded aria-controls={id} aria-activedescendant={found[active] ? `${id}-${active}` : undefined}
        onChange={(t) => {
          setText(t)
          setActive(0)
        }}
      />
      <div className="scroll" role="listbox" id={id} aria-label="Values">
        {found.length === 0 && <div className="none">Nothing found</div>}
        {found.map((o, i) => (
          <div key={o.value}>
            {o.group !== found[i - 1]?.group && <div className="cap mh">{o.group}</div>}
            <div id={`${id}-${i}`} role="option" aria-selected={i === active} className={cx('mi opt', i === active && 'on')} ref={(el) => { if (i === active) el?.scrollIntoView({ block: 'nearest' }) }} onClick={() => onPick(o.value)}>
              <span className="txt">{o.label}</span>{o.hint && <span className="sub n">{o.hint}</span>}
            </div>
          </div>
        ))}
      </div>
    </Popover>
  )
}
