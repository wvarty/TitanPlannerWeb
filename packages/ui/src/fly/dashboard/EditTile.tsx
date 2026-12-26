import { useMemo, type ReactNode } from 'react'
import { hex, readColor } from '@tgcs/core/theme/color.ts'
import { COLORS, tileOf, type AlertWhen, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { CLOCK, findUnit, fromBase, toBase, unitsOf, type PlannerUnits } from '@tgcs/core/dashboard/units.ts'
import { decimalsIn, hasUnits, isMeasure, unitFor, valueOf } from '@tgcs/core/dashboard/values.ts'
import { Button, Combobox, Dialog, Field, NumberField, Select, Tick, type Option } from '../../components/index.ts'
import { valueOptions } from './ValueList.tsx'

const alerts: Option<AlertWhen>[] = [{ value: 'Never', label: 'Never' }, { value: 'Below', label: 'When below' }, { value: 'Above', label: 'When above' }]
/** What a level or a bar's end can be typed as at most. */
const MOST = 1e7
/** In words, as Light Steel Blue, or its #rrggbb. */
const colorName = (color: string): string => (!readColor(color) ? 'None' : color.startsWith('#') ? color.toUpperCase() : color.replace(/(?<=[a-z])(?=[A-Z])/g, ' '))

/** TP DashboardTileWindow.cs. The tile shows each change as it is made; Cancel, or Escape, puts it back as it was. */
export function EditTile({ tile, bars, planner, customNames, onChange, onRemove, onDone, onCancel }: {
  tile: DashboardTile; /** the theme draws bars */ bars: boolean; planner: PlannerUnits; customNames: ReadonlyMap<string, string>; onChange(tile: DashboardTile): void; onRemove(): void; onDone(): void; onCancel(): void
}) {
  const options = useMemo(() => valueOptions(customNames, planner), [customNames, planner])
  const value = valueOf(tile.value), unit = value && unitFor(value, tile.unit, planner), measure = value !== undefined && isMeasure(value)
  // levels and a bar's ends are typed in the tile's unit, or minutes for a clock
  const typed = unit?.key === CLOCK ? findUnit('time', 'min', planner) : unit
  const change = (more: Partial<DashboardTile>) => onChange({ ...tile, ...more })
  const row = (name: string, cell: ReactNode, inside = false) => <div className={inside ? 'line in' : 'line'}><span>{name}</span>{cell}</div>
  const number = (name: string, key: 'barFrom' | 'barTo' | 'caution' | 'warning') => (
    <NumberField
      onCard aria-label={name} min={-MOST} max={MOST} unit={(typed?.symbol ?? value?.symbol) || undefined}
      value={Number.isNaN(tile[key]) ? undefined : Number((typed ? fromBase(typed, tile[key]) : tile[key]).toFixed(3))} onChange={(v) => change({ [key]: typed ? toBase(typed, v) : v })}
    />
  )
  const tick = (name: string, key: 'trend') => row(name, <button type="button" className="tick" role="checkbox" aria-label={name} aria-checked={tile[key]} onClick={() => change({ [key]: !tile[key] })}><Tick on={tile[key]} /></button>)
  const color = readColor(tile.color), range = tile.gauge ? 'gauge' : tile.bar && bars ? 'bar' : 'none'
  return (
    <Dialog
      title="Dashboard Tile" width={360} onClose={onCancel}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        // what is being typed is taken first
        e.target.blur()
        setTimeout(onDone)
      }}
      footer={<>
        <Button variant="primary" onClick={onDone}>Done</Button>
        <Button onClick={onCancel}>Cancel</Button>
        <span className="grow" />
        <Button variant="danger-text" onClick={onRemove}>Remove</Button>
      </>}
    >
      <div className="dash-edit">
        {/* another value starts as that value is shown */}
        {row('Value', <Combobox onCard label="Value" options={options} value={tile.value} onChange={(v) => onChange(tileOf(v, { color: tile.color, trend: tile.trend, caution: NaN, warning: NaN }))} />)}
        {row('Label', <Field onCard aria-label="Label" value={tile.label} placeholder={value?.label ?? ''} onChange={(v) => change({ label: v })} />)}
        {value && hasUnits(value) && row('Units', (
          <Select onCard label="Units" value={tile.unit} onChange={(v) => change({ unit: v })} options={[{ value: '', label: `Default (${unitFor(value, '', planner)!.name})` }, ...unitsOf(value.quantity).map((u) => ({ value: u.key, label: u.name }))]} />
        ))}
        {measure && unit?.key !== CLOCK && row('Decimals', (
          <Select onCard label="Decimals" value={tile.decimals} onChange={(v) => change({ decimals: v })} options={[{ value: -1, label: `Default (${decimalsIn(value, unit)})` }, ...[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))]} />
        ))}
        {row('Color', (
          <label className="fx g8 hue">
            <input type="color" aria-label="Color" list="dash-colors" value={color ? hex(color).toLowerCase() : '#ffffff'} onChange={(e) => change({ color: e.target.value.toUpperCase() })} />
            <datalist id="dash-colors">{COLORS.map((c) => <option key={c} value={hex(readColor(c)!).toLowerCase()} />)}</datalist>
            <span>{colorName(tile.color)}</span>
          </label>
        ))}
        {measure && <>
          {tick('Trend', 'trend')}
          {row('Range', (
            <Select
              onCard label="Range" value={range} onChange={(v) => change({ bar: v === 'bar', gauge: v === 'gauge' })}
              options={[{ value: 'none', label: 'None' }, ...(bars ? [{ value: 'bar', label: 'Bar' } as const] : []), { value: 'gauge', label: 'Gauge' }]}
            />
          ))}
          {range !== 'none' && row('From, to', <span className="fx g8">{number('Range from', 'barFrom')}{number('Range to', 'barTo')}</span>, true)}
          {row('Alert', (
            // its levels start empty, as one can be left so
            <Select onCard label="Alert" value={tile.alert} options={alerts} onChange={(v) => change({ alert: v, ...(tile.alert === 'Never' && tile.caution === 0 && tile.warning === 0 && { caution: NaN, warning: NaN }) })} />
          ))}
          {tile.alert !== 'Never' && row('Caution at', number('Caution at', 'caution'), true)}
          {tile.alert !== 'Never' && row('Warning at', number('Warning at', 'warning'), true)}
        </>}
      </div>
    </Dialog>
  )
}
