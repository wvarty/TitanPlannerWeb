import './gauges.css'
import '../dashboard/dashboard.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { plotValue } from '@tgcs/core/plots/multi-plot.ts'
import { fieldInfo, itemList } from '@tgcs/core/state/field-info.ts'
import { Button, Combobox, Dialog, EmptyState, IconButton, Menu, NumberField, prompt, type MenuEntry } from '../../components/index.ts'
import { fastRef, readField, useSelectedKey, useSetting, useUnits } from '../../stores/index.ts'
import { unitOf } from '../status/groups.ts'
import { altitudeScale, angleOf, arrange, climbScale, columnsFor, headingScale, isDefault, readGauges, speedScale, turn, valueScale, type Gauge, type Scale, type ValueGauge } from './model.ts'

/** what TP's four read */
const own = ['airspeed', 'groundspeed', 'verticalspeed', 'alt', 'targetalt', 'yaw', 'nav_bearing'] as const
type Values = Record<string, unknown>
/** Twenty times a second, from the fast state where it has them. */
function useValues(names: readonly string[]): Values | undefined {
  const vehicle = useSelectedKey()
  const [values, setValues] = useState<Values>()
  const all = names.join('|')
  useEffect(() => {
    const list = all.split('|')
    const read = () => {
      const fast = vehicle === undefined ? undefined : (fastRef(vehicle).current as unknown as Values | undefined)
      setValues(vehicle === undefined ? undefined : Object.fromEntries(list.map((n) => [n, fast?.[n] ?? readField<unknown>(n, vehicle)])))
    }
    read()
    const timer = setInterval(read, 50)
    return () => clearInterval(timer)
  }, [vehicle, all])
  return values
}
const R = 100
const at = (deg: number, r: number) => `${(Math.sin((deg * Math.PI) / 180) * r).toFixed(1)} ${(-Math.cos((deg * Math.PI) / 180) * r).toFixed(1)}`
const compass: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
interface Hand { value: number; color: string; length: number; width: number; /** what it points to, not at */ bug?: boolean }

function Dial({ at: place, name, scale, hands, text, unit, mark = (v) => String(Number(v.toPrecision(4))), tip, onDoubleClick }: { /** its place among the gauges */ at: number; name: string; scale: Scale; hands: readonly Hand[]; text: string; unit: string; mark?: (v: number) => string; tip?: string; onDoubleClick?: () => void }) {
  const round = scale.sweep === 360, count = Math.floor((scale.max - scale.min) / scale.major + 1e-6)
  const marks: ReactNode[] = []
  for (let i = 0; i <= count - (round ? 1 : 0); i++) {
    const v = scale.min + i * scale.major, a = angleOf(scale, v)
    marks.push(<path key={i} d={`M${at(a, R - 6)}L${at(a, R - 18)}`} strokeWidth={3} />)
    marks.push(<text key={`t${i}`} transform={`translate(${at(a, R - 31)})`} y={5}>{mark(v)}</text>)
    for (let j = 1; j < 5 && i < count; j++) marks.push(<path key={`${i}.${j}`} d={`M${at(angleOf(scale, v + (j * scale.major) / 5), R - 6)}L${at(angleOf(scale, v + (j * scale.major) / 5), R - 12)}`} strokeWidth={1.5} />)
  }
  return (
    <figure className="dial" data-gauge={place} aria-label={`${name}: ${text} ${unit}`} role="img" data-tip={tip} onDoubleClick={onDoubleClick}>
      <svg viewBox="-104 -104 208 208" aria-hidden="true">
        <circle r={R} className="face" />
        <g className="marks">{marks}</g>
        <text className="reading" y={40}>{text}</text>
        <text className="unit" y={54}>{unit}</text>
        {hands.map((h, i) => (
          <g key={i} transform={`rotate(${angleOf(scale, h.value).toFixed(2)})`} style={{ color: h.color }}>
            {h.bug ? <path d={`M0 ${-(R - 17)}l-7 -13h14z`} fill="currentColor" /> : <path d={`M0 12L0 ${-h.length}`} stroke="currentColor" strokeWidth={h.width} strokeLinecap="round" />}
          </g>
        ))}
        <circle r={7} className="hub" />
      </svg>
      <figcaption>{name}</figcaption>
    </figure>
  )
}

/** A gauge of a status value: which, and the ends of its scale. Done keeps it; the list is as it was until then. */
function EditGauge({ gauge, fresh, onDone, onRemove, onCancel }: { gauge: ValueGauge; /** not among the gauges yet */ fresh: boolean; onDone(gauge: ValueGauge): void; onRemove(): void; onCancel(): void }) {
  const units = useUnits()
  const [draft, setDraft] = useState(gauge)
  // the numbers, by the names the Status tab has them under
  const options = useMemo(() => itemList(true, true).map((n) => ({ value: n, label: n, hint: unitOf(n, units) || undefined })), [units])
  const unit = unitOf(draft.field, units) || undefined, right = draft.max > draft.min
  const end = (name: string, key: 'min' | 'max') => (
    <div className="line"><span>{name}</span><NumberField onCard aria-label={name} min={-1e7} max={1e7} unit={unit} value={draft[key]} onChange={(v) => setDraft({ ...draft, [key]: v })} /></div>
  )
  return (
    <Dialog
      title="Gauge" width={360} onClose={onCancel}
      footer={<>
        <Button variant="primary" disabled={!right} onClick={() => onDone(draft)}>Done</Button>
        <Button onClick={onCancel}>Cancel</Button>
        <span className="grow" />
        {!fresh && <Button variant="danger-text" onClick={onRemove}>Remove</Button>}
      </>}
    >
      <div className="dash-edit">
        <div className="line"><span>Value</span><Combobox onCard label="Value" options={options} value={draft.field} onChange={(field) => setDraft({ ...draft, field })} /></div>
        {end('From', 'min')}
        {end('To', 'max')}
      </div>
    </Dialog>
  )
}

/**
 * The Gauges tab. TP's has its four (FlightData.Designer.cs), and they are what it has here until it is changed: any of them
 * can be taken out, and a gauge of any status value put in, from a gauge's menu or the button in the corner. Ours.
 */
export default function Gauges() {
  const units = useUnits()
  const [saved, save] = useSetting('Gauges_List', '')
  const list = useMemo(() => readGauges(saved), [saved])
  const write = (next: readonly Gauge[]) => save(JSON.stringify(next))
  const [max, setMax] = useSetting('GspeedMAX', 60)
  const [menu, setMenu] = useState<{ x: number; y: number; index: number | undefined }>()
  /** `index`: its place, or none for one that is being added */
  const [editing, setEditing] = useState<{ index: number | undefined; gauge: ValueGauge }>()
  const v = useValues(useMemo(() => [...new Set([...own, ...list.flatMap((g) => (g.kind === 'value' ? [g.field] : []))])], [list]))
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 600, height: 450 })
  useLayoutEffect(() => {
    const el = box.current!
    const measure = () => el.clientHeight && setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  // TP's four are arranged as TP has them (tabPage1_Resize), without the climb where that is too narrow; another list as it fits best
  const standard = isDefault(list), tp = arrange(size.width, size.height)
  const shown = list.map((gauge, index) => ({ gauge, index })).filter(({ gauge }) => !standard || tp.climb || gauge.kind !== 'climb')
  const columns = standard ? tp.columns : columnsFor(shown.length, size.width - 16, size.height - 16)
  const num = (name: (typeof own)[number]) => (typeof v?.[name] === 'number' ? v[name] : 0)
  const speed = units.speed.multiplier
  const air = num('airspeed') * speed, ground = num('groundspeed') * speed, rise = num('verticalspeed') * speed
  const alt = num('alt') * units.alt.multiplier, target = num('targetalt') * units.alt.multiplier
  const say = (x: number, places = 0) => (v && Number.isFinite(x) ? (Object.is(Number(x.toFixed(places)), -0) ? 0 : x).toFixed(places) : '–')
  const setMaximum = async () => {
    const answer = await prompt({ title: 'Max Speed', label: `Enter Max Speed (${units.speed.name})`, value: String(max), check: (t: string) => (Number(t) > 0 && Number(t) <= 10000 ? undefined : 'A number over 0') })
    if (answer !== null) setMax(Number(answer))
  }
  const add = () => setEditing({ index: undefined, gauge: { kind: 'value', field: 'battery_remaining', min: 0, max: 100 } })
  const dial = (g: Gauge, at: number): ReactNode => {
    if (g.kind === 'speed') return (
      <Dial
        key={at} at={at} name="Speed" scale={speedScale(max > 0 ? max : 60)} text={say(air)} unit={units.speed.name} tip="Airspeed, and ground speed as the thin hand. Double click me to change Max" onDoubleClick={() => void setMaximum()}
        hands={[{ value: ground, color: 'var(--t2)', length: 62, width: 3 }, { value: air, color: 'var(--mg)', length: 76, width: 5 }]}
      />
    )
    if (g.kind === 'altitude') return (
      <Dial
        key={at} at={at} name="Altitude" scale={altitudeScale} text={say(alt)} unit={units.alt.name} tip="The long hand is hundreds, the short one thousands; the mark is the target"
        hands={[{ value: turn(target / 100, 10), color: 'var(--vi)', length: 0, width: 0, bug: true }, { value: turn(alt / 1000, 10), color: 'var(--t2)', length: 42, width: 6 }, { value: turn(alt / 100, 10), color: 'var(--cy)', length: 76, width: 4 }]}
      />
    )
    if (g.kind === 'climb') return <Dial key={at} at={at} name="Vertical Speed" scale={climbScale(speed)} text={say(rise, 1)} unit={units.speed.name} hands={[{ value: rise, color: 'var(--yl)', length: 76, width: 5 }]} />
    if (g.kind === 'heading') return (
      <Dial
        key={at} at={at} name="Heading" scale={headingScale} text={`${say(turn(num('yaw'), 360))}°`} unit="" mark={(d) => compass[d] ?? String(d / 10)} tip="The mark is the bearing it is navigating to"
        hands={[{ value: turn(num('nav_bearing'), 360), color: 'var(--mg)', length: 0, width: 0, bug: true }, { value: turn(num('yaw'), 360), color: 'var(--vi)', length: 76, width: 5 }]}
      />
    )
    if (g.kind !== 'value') return null
    // in the display's units, as the Status tab has it; as many decimals as its scale is fine
    const value = plotValue(g.field, v?.[g.field], units), span = g.max - g.min
    return (
      <Dial
        key={at} at={at} name={fieldInfo[g.field]?.text ?? g.field} scale={valueScale(g.min, g.max)} text={say(value, span >= 100 ? 0 : span >= 10 ? 1 : 2)} unit={unitOf(g.field, units)} tip="Double click me to change it"
        onDoubleClick={() => setEditing({ index: at, gauge: g })} hands={[{ value, color: 'var(--cy)', length: 76, width: 5 }]}
      />
    )
  }
  const at = menu?.index, picked = at === undefined ? undefined : list[at]
  const entries: MenuEntry[] = [
    ...(picked?.kind === 'speed' ? [{ label: 'Max Speed', onSelect: () => void setMaximum() }] : []),
    ...(picked?.kind === 'value' ? [{ label: 'Edit', onSelect: () => setEditing({ index: at, gauge: picked }) }] : []),
    ...(picked ? [{ label: 'Remove', onSelect: () => write(list.filter((_, n) => n !== at)) }, 'divider' as const] : []),
    { label: 'Add Gauge', onSelect: add },
    { label: 'Reset', disabled: standard, onSelect: () => save('') },
  ]
  return (
    <div
      className="gauges grow" ref={box} style={{ gridTemplateColumns: `repeat(${columns},minmax(0,1fr))`, '--rows': Math.max(1, Math.ceil(shown.length / columns)) } as CSSProperties}
      onContextMenu={(e) => {
        e.preventDefault()
        const on = (e.target as Element).closest('[data-gauge]')
        setMenu({ x: e.clientX, y: e.clientY, index: on ? Number(on.getAttribute('data-gauge')) : undefined })
      }}
    >
      {shown.map(({ gauge, index }) => dial(gauge, index))}
      {shown.length === 0 && <EmptyState icon="chart" title="No gauges" actions={<Button onClick={add}>Add Gauge</Button>} />}
      <IconButton className="gauges-add" icon="plus" iconSize={16} label="Add Gauge" onClick={add} />
      {menu && <Menu anchor={menu} entries={entries} label="Gauges" onClose={() => setMenu(undefined)} />}
      {editing && (
        <EditGauge
          gauge={editing.gauge} fresh={editing.index === undefined} onCancel={() => setEditing(undefined)}
          onDone={(g) => {
            write(editing.index === undefined ? [...list, g] : list.map((old, n) => (n === editing.index ? g : old)))
            setEditing(undefined)
          }}
          onRemove={() => {
            write(list.filter((_, n) => n !== editing.index))
            setEditing(undefined)
          }}
        />
      )}
    </div>
  )
}
