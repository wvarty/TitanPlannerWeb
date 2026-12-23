import { useMemo, useState } from 'react'
import { formatDouble, tryParseDouble } from '@tpn/core/mission/dotnet.ts'
import { fieldInfo, nameAndUnit, stringCompareTo } from '@tpn/core/state/field-info.ts'
import type { DisplayUnits } from '@tpn/core/util/units.ts'
import { Button, Checkbox, Combobox, Dialog, Field, Labeled, NumberField, type Option } from '../../components/index.ts'
import { fromBox, toBox, toHex } from './color.ts'
import { fromShown, isFormat, toShown } from './format.ts'
import { fieldOf, sourceOf, type Tile } from './layout.ts'

/** Every number and flag of the state, under TP's groups. TP QuickViewOptions_Shown. */
function choices(customNames: ReadonlyMap<string, string>, units: DisplayUnits): Option<string>[] {
  const list = Object.entries(fieldInfo).flatMap(([name, info]): (Option<string> & { group: string })[] => {
    if (name.startsWith('customfield')) {
      const custom = customNames.get(name)
      return custom === undefined ? [] : [{ value: name, label: custom, group: 'Custom' }]
    }
    if (info.type !== 'float' && info.type !== 'int' && info.type !== 'bool') return []
    const text = nameAndUnit(name, units)
    return [{ value: name, label: text === name ? name : `${name}: ${text}`, group: info.group || 'Other' }]
  })
  return list.sort((a, b) => stringCompareTo(a.group, b.group) || stringCompareTo(a.label, b.label))
}
const numbers = ['scale', 'offset', 'gaugeMin', 'gaugeMax', 'red', 'yellow', 'green'] as const
type NumberKey = (typeof numbers)[number]

/** TP's "Edit Item". It changes the tile when it is left with OK; TP's does when it is closed in any way. */
export function EditItem({ tile, units, customNames, onDone }: { tile: Tile; units: DisplayUnits; customNames: ReadonlyMap<string, string>; onDone(tile: Tile | undefined): void }) {
  const options = useMemo(() => choices(customNames, units), [customNames, units])
  const first = fieldOf(tile.source, customNames)
  const auto = (f: string) => nameAndUnit(f, units, customNames)
  const [field, setField] = useState(first ?? '')
  const [label, setLabel] = useState(tile.label || (first ? auto(first) : tile.source.slice(tile.source.indexOf(':') + 1)))
  const [color, setColor] = useState(toBox(tile.color))
  const [format, setFormat] = useState(toShown(tile.format))
  const [text, setText] = useState(() => Object.fromEntries(numbers.map((k) => [k, formatDouble(tile[k])])) as Record<NumberKey, string>)
  const [gauge, setGauge] = useState(tile.gauge)
  const [trend, setTrend] = useState(tile.trend)
  const [coded, setCoded] = useState(tile.colorCoded)

  const hex = toHex(fromBox(color))
  const wrong = (k: NumberKey) => (tryParseDouble(text[k]) === undefined ? 'Not a number' : undefined)
  const badFormat = format && !isFormat(format) ? 'Not a format' : undefined
  const badLabel = label.includes('|') ? 'A label cannot have a | in it' : undefined
  const bad = badFormat !== undefined || badLabel !== undefined || hex === undefined || numbers.some(wrong)
  const places = format === '0' ? 0 : /^0\.(0+)$/.exec(format)?.[1]?.length

  const done = () => {
    if (bad) return
    const n = Object.fromEntries(numbers.map((k) => [k, tryParseDouble(text[k])!])) as Record<NumberKey, number>
    const same = field === (first ?? '')
    const converted = n.scale !== 1 || n.offset !== 0
    onDone({
      ...tile, ...n, gauge, trend, colorCoded: coded, source: same ? tile.source : sourceOf(field, customNames), label: field && label === auto(field) ? '' : label,
      color: fromBox(color), format: fromShown(format) || '0.00', unit: same && !converted ? tile.unit : '',
    })
  }
  const number = (k: NumberKey, name: string, tip: string, off = false) => (
    <Labeled label={name}>
      <Field className="numeric" onCard value={text[k]} onChange={(v) => setText({ ...text, [k]: v })} error={wrong(k)} disabled={off} inputMode="decimal" data-tip={tip} />
    </Labeled>
  )
  return (
    <Dialog
      title="Edit Item" width={460} onClose={() => onDone(undefined)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox') return
        // in Precision, Enter puts the number into the format first; OK would still have the old one
        if (e.target.role === 'spinbutton' && e.target.value !== String(places ?? '')) return
        e.preventDefault()
        done()
      }}
      footer={<>
        <Button variant="primary" disabled={bad} onClick={done}>OK</Button>
        <Button onClick={() => onDone(undefined)}>Cancel</Button>
      </>}
    >
      <div className="dash-edit">
        <div className="wide">
          <Labeled label="Value">
            <Combobox
              onCard options={options} value={field} placeholder="Search"
              onChange={(f) => {
                // the old label, scale and offset were for the old value
                setField(f)
                setLabel(auto(f))
                setText({ ...text, scale: '1', offset: '0' })
              }}
            />
          </Labeled>
        </div>
        <div className="wide"><Labeled label="Label" error={badLabel}><Field onCard value={label} onChange={setLabel} data-tip="Shown at the top of the item" /></Labeled></div>
        <Labeled label="Color">
          <span className="fx g6">
            <Field className="grow" onCard value={color} onChange={setColor} error={hex ? undefined : 'Not a color'} />
            <input type="color" aria-label="Pick a color" value={hex ?? '#ffffff'} onChange={(e) => setColor(toBox(e.target.value).toUpperCase())} />
          </span>
        </Labeled>
        <span />
        <Labeled label="Format" error={badFormat}><Field onCard value={format} onChange={setFormat} data-tip={'For example "0.0", or "m:ss" for a time in seconds'} /></Labeled>
        <Labeled label="Precision">
          <NumberField onCard value={places} min={0} max={Math.max(7, places ?? 0)} onChange={(n) => setFormat(n ? `0.${'0'.repeat(n)}` : '0')} data-tip="How many decimal places to show" />
        </Labeled>
        {number('scale', 'Scale', 'Scale and offset convert the value to another unit')}
        {number('offset', 'Offset', 'Scale and offset convert the value to another unit')}
        <div className="wide"><Checkbox checked={trend} onChange={setTrend} tip="The last minute's line behind the value">Trend</Checkbox></div>
        <div className="wide"><Checkbox checked={gauge} onChange={setGauge}>Gauge</Checkbox></div>
        {number('gaugeMin', 'Min', 'Where the gauge starts', !gauge)}
        {number('gaugeMax', 'Max', 'Where the gauge ends', !gauge)}
        <div className="wide"><Checkbox checked={coded} onChange={setCoded} tip="The value takes the color of the highest threshold it has reached">Color-code</Checkbox></div>
        <div className="wide three">
          {number('red', 'Red', 'The value turns red here', !coded)}
          {number('yellow', 'Yellow', 'The value turns yellow here', !coded)}
          {number('green', 'Green', 'The value turns green here', !coded)}
        </div>
      </div>
    </Dialog>
  )
}
