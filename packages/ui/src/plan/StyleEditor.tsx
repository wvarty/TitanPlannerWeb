/** How the mission's lines and markers are drawn. TP Controls/MissionStyleEditor.cs, ExtLibs/Utilities/MissionStyleConfig.cs. */
import { useMemo, useState } from 'react'
import { DEFAULT_STYLE, readMissionStyle, writeMissionStyle, type MarkerRule, type MissionStyle, type SegmentRule } from '@tgcs/core/mission/overlay.ts'
import { SEGMENT, type SegmentKind } from '@tgcs/core/mission/segments.ts'
import { Button, Checkbox, confirm, cx, Dialog, Field, IconButton, Labeled, LinkButton, NumberField, prompt, Select, showError, showMessage } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'
import { desktop, readSetting, useSettingsFrom, writeSetting } from '../stores/index.ts'

const SAVED = 'missionstyle_', BUILT_IN = '[Default]'
const TYPES = { filters: [{ name: 'Mission style', extensions: ['mpmissionstyle'] }] }
const KINDS: readonly { value: SegmentKind | ''; label: string }[] = [{ value: '', label: 'Any' }, { value: 'straight', label: 'Straight' }, { value: 'spline', label: 'Spline' }, { value: 'loiter', label: 'Loiter arc' }, { value: 'arc', label: 'Arc turn' }]
const FLAGS = [['Jump or alternate', SEGMENT.ALTERNATE], ['Unknown command', SEGMENT.UNKNOWN], ['From takeoff', SEGMENT.FROM_TAKEOFF], ['From bookmark', SEGMENT.FROM_BOOKMARK], ['Return path', SEGMENT.RETURN_PATH], ['Landing sequence', SEGMENT.LAND_SEQUENCE]] as const
const FILTERS = ['All', 'SpecificIds', 'Home', 'Loiters', 'Landings', 'Bookmarks', 'RegionsOfInterest'] as const
const FILTER_NAMES = { All: 'All', SpecificIds: 'Specific commands', Home: 'Home', Loiters: 'Loiters', Landings: 'Landings', Bookmarks: 'Bookmarks', RegionsOfInterest: 'Regions of interest' }
const MARKERS = ['green', 'blue', 'lightblue', 'orange', 'pink', 'purple', 'red', 'yellow', 'black', 'gray']

/** A list with one rule moved: the later rule wins, so their order counts. */
export function moved<T>(list: readonly T[], at: number, by: -1 | 1): T[] {
  const to = at + by
  return to < 0 || to >= list.length ? [...list] : list.toSpliced(at, 1).toSpliced(to, 0, list[at]!)
}
const without = <T extends object, K extends keyof T>(o: T, key: K, value: T[K] | undefined): T => {
  const { [key]: _, ...rest } = o
  return (value === undefined ? rest : { ...rest, [key]: value }) as T
}
const hex = (c: string | undefined): string => {
  if (!c) return '#ffffff'
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.fillStyle = c
  return /^#/.test(ctx.fillStyle) ? ctx.fillStyle.slice(0, 7) : '#ffffff'
}

let opened = false
export function openStyleEditor(): void {
  if (opened) return
  opened = true
  void ask<void>((done) => <Editor onClose={() => {
    opened = false
    done()
  }} />)
}
type Which = { list: 'segments' | 'markers'; at: number }
function Editor({ onClose }: { onClose(): void }) {
  const saved = useSettingsFrom(SAVED)
  const [first] = useState(() => readSetting('missionstyle', ''))
  const names = Object.keys(saved).map((k) => k.slice(SAVED.length)).sort()
  const [preset, setPreset] = useState(() => names.find((n) => saved[SAVED + n] === first) ?? BUILT_IN)
  const [style, setStyle] = useState<MissionStyle>(() => (first && readMissionStyle(first)) || DEFAULT_STYLE)
  const [kept, setKept] = useState(style)
  const [which, setWhich] = useState<Which>({ list: 'segments', at: 0 })
  const dirty = useMemo(() => writeMissionStyle(style) !== writeMissionStyle(kept), [style, kept])
  const discard = async () => !dirty || confirm({ title: 'Mission Style', text: 'Discard the changes to this style?', action: 'Discard', danger: true })
  // the setting is empty for the app's own look, which the built-in preset stands for
  const apply = (s: MissionStyle, name: string) => writeSetting('missionstyle', name === BUILT_IN && s === DEFAULT_STYLE ? null : writeMissionStyle(s))
  const choose = async (name: string) => {
    if (!await discard()) return
    const next = name === BUILT_IN ? DEFAULT_STYLE : readMissionStyle(saved[SAVED + name] ?? '') ?? DEFAULT_STYLE
    setPreset(name)
    setStyle(next)
    setKept(next)
    setWhich({ list: 'segments', at: 0 })
  }
  const keep = (name: string) => {
    writeSetting(SAVED + name, writeMissionStyle(style))
    setPreset(name)
    setKept(style)
  }
  const saveAs = async (): Promise<boolean> => {
    const name = await prompt({ title: 'Save As', label: 'Name', value: preset === BUILT_IN ? '' : preset, action: 'Save', check: (t) => (!t.trim() ? 'It needs a name' : t.trim() === BUILT_IN || t.trim() === 'Default' ? 'That name is reserved' : undefined) })
    if (name === null) return false
    keep(name.trim())
    return true
  }
  const save = async (): Promise<boolean> => {
    if (preset !== BUILT_IN) {
      keep(preset)
      return true
    }
    await showMessage('Mission Style', 'Changes to the built-in preset must be saved as a new profile.')
    return saveAs()
  }
  const ok = async () => {
    if (dirty && !await save()) return
    const name = dirty ? '' : preset
    apply(style, name)
    onClose()
  }
  const cancel = async () => {
    if (!await discard()) return
    writeSetting('missionstyle', first || null)
    onClose()
  }
  const load = async () => {
    try {
      const file = await desktop.call('file.open', { title: 'Load a style', ...TYPES })
      if (!file) return
      const read = readMissionStyle(file.text)
      if (!read) return await showMessage('Mission Style', `${file.name} isn't a mission style.`)
      if (!await discard()) return
      const name = file.name.replace(/\.[^.]+$/, '')
      writeSetting(SAVED + name, writeMissionStyle(read))
      setPreset(name)
      setStyle(read)
      setKept(read)
    } catch (e) {
      await showError('Mission Style', e)
    }
  }
  const exportIt = () => desktop.call('file.save', { title: 'Save the style', name: `${preset.replace(/[[\]]/g, '')}.mpmissionstyle`, ...TYPES, text: writeMissionStyle(style) }).catch((e: unknown) => showError('Mission Style', e))

  const list: readonly (SegmentRule | MarkerRule)[] = style[which.list]
  const rule = list[which.at]
  const change = (next: readonly (SegmentRule | MarkerRule)[], at = which.at) => {
    setStyle({ ...style, [which.list]: next })
    setWhich({ ...which, at: Math.max(0, Math.min(next.length - 1, at)) })
  }
  const edit = (r: SegmentRule | MarkerRule) => change(list.map((o, i) => (i === which.at ? r : o)))
  return (
    <Dialog title="Mission Style" modal={false} width={680} at={{ x: 90, y: 70 }} onClose={() => void cancel()} footer={<>
      <Button variant="primary" onClick={() => void ok()}>OK</Button><Button onClick={() => apply(style, '')}>Preview</Button><Button disabled={!dirty} onClick={() => void save()}>Save</Button><Button onClick={() => void saveAs()}>Save As</Button><Button onClick={() => void cancel()}>Cancel</Button>
    </>}>
      <div className="col g12">
        <div className="fx g8">
          <Select label="Preset" value={preset} width={240} onCard options={[BUILT_IN, ...names].map((n) => ({ value: n, label: n }))} onChange={(n) => void choose(n)} />
          {preset !== BUILT_IN && <LinkButton onClick={() => {
            writeSetting(SAVED + preset, null)
            setPreset(BUILT_IN)
            setStyle(DEFAULT_STYLE)
            setKept(DEFAULT_STYLE)
          }}>Delete</LinkButton>}
          <span className="grow" /><LinkButton onClick={() => void load()}>Load File</LinkButton><LinkButton onClick={() => void exportIt()}>Save File</LinkButton>
        </div>
        <div className="fx g16" style={{ alignItems: 'flex-start' }}>
          <div className="col g10" style={{ width: 280 }}>
            {(['segments', 'markers'] as const).map((k) => (
              <div key={k} className="col g4">
                <div className="fx"><span className="cap grow">{k === 'segments' ? 'Segment rules' : 'Marker rules'}</span>
                  <IconButton icon="plus" iconSize={14} label={`New ${k === 'segments' ? 'segment' : 'marker'} rule`} onClick={() => {
                    const fresh = k === 'segments' ? { description: 'New Rule' } : { description: 'New Rule', filter: 'All' as const }
                    setStyle({ ...style, [k]: [...style[k], fresh] })
                    setWhich({ list: k, at: style[k].length })
                  }} /></div>
                <div className="plan-rules" role="listbox" aria-label={k === 'segments' ? 'Segment rules' : 'Marker rules'}>
                  {style[k].map((r, i) => <button key={i} type="button" role="option" aria-selected={which.list === k && which.at === i} className={cx('row s12', which.list === k && which.at === i && 'on')} style={{ height: 26, width: '100%' }} onClick={() => setWhich({ list: k, at: i })}>
                    <i style={{ width: 14, height: 4, borderRadius: 2, background: 'color' in r ? r.color : 'marker' in r ? r.marker : 'var(--p4)' }} />{r.description || 'Rule'}</button>)}
                </div>
              </div>
            ))}
          </div>
          <div className="col g10 grow">
            {rule ? <>
              <div className="fx g4">
                <IconButton icon="up" label="Move the rule up" disabled={which.at === 0} onClick={() => change(moved(list, which.at, -1), which.at - 1)} />
                <IconButton icon="down" label="Move the rule down" disabled={which.at >= list.length - 1} onClick={() => change(moved(list, which.at, 1), which.at + 1)} />
                <Button size="small" onClick={() => change(list.toSpliced(which.at + 1, 0, { ...rule }), which.at + 1)}>Duplicate</Button>
                <Button size="small" variant="danger-text" onClick={() => change(list.toSpliced(which.at, 1))}>Delete</Button>
              </div>
              <Labeled label="Description"><Field onCard value={rule.description ?? ''} onChange={(description) => edit({ ...rule, description })} /></Labeled>
              {which.list === 'segments' ? <SegmentFields rule={rule as SegmentRule} onChange={edit} /> : <MarkerFields rule={rule as MarkerRule} onChange={edit} />}
            </> : <span className="t2">There are no rules: every line is drawn the same.</span>}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
/** A value a rule may leave as the rules before it have it. */
function Optional({ label, on, onToggle, children }: { label: string; on: boolean; onToggle(on: boolean): void; children: React.ReactNode }) {
  return <div className="fx g8" style={{ minHeight: 30 }}><span style={{ width: 90 }}><Checkbox small checked={on} onChange={onToggle}>{label}</Checkbox></span>{on && children}</div>
}
function SegmentFields({ rule, onChange }: { rule: SegmentRule; onChange(r: SegmentRule): void }) {
  const required = rule.required ?? 0, excluded = rule.excluded ?? 0
  const flag = (bit: number, v: string) => {
    const r = v === 'yes' ? required | bit : required & ~bit, x = v === 'no' ? excluded | bit : excluded & ~bit
    onChange(without(without(rule, 'required', r || undefined), 'excluded', x || undefined))
  }
  return (
    <>
      <Labeled label="Applies to"><Select onCard value={rule.kind ?? ''} options={KINDS} onChange={(k) => onChange(without(rule, 'kind', k || undefined))} /></Labeled>
      <div className="plan-fields">{FLAGS.map(([name, bit]) => <Labeled key={name} label={name}><Select onCard small value={required & bit ? 'yes' : excluded & bit ? 'no' : ''} options={[{ value: '', label: 'Either' }, { value: 'yes', label: 'Only these' }, { value: 'no', label: 'Not these' }]} onChange={(v) => flag(bit, v)} /></Labeled>)}</div>
      <Optional label="Color" on={rule.color !== undefined} onToggle={(on) => onChange(without(rule, 'color', on ? '#ffff00' : undefined))}><input type="color" aria-label="Color" value={hex(rule.color)} onChange={(e) => onChange({ ...rule, color: e.target.value })} /></Optional>
      <Optional label="Width" on={rule.width !== undefined} onToggle={(on) => onChange(without(rule, 'width', on ? 3 : undefined))}><NumberField onCard small width={90} unit="px" min={0} max={100} value={rule.width ?? 3} aria-label="Width" onChange={(width) => onChange({ ...rule, width })} /></Optional>
      <Optional label="Dash" on={rule.dash !== undefined} onToggle={(on) => onChange(without(rule, 'dash', on ? 'Solid' : undefined))}><Select onCard small width={130} label="Dash" value={rule.dash} options={(['Solid', 'Dash', 'Dot', 'DashDot', 'DashDotDot'] as const).map((d) => ({ value: d, label: d }))} onChange={(dash) => onChange({ ...rule, dash })} /></Optional>
      <Optional label="Arrow" on={rule.arrow !== undefined} onToggle={(on) => onChange(without(rule, 'arrow', on ? true : undefined))}><Checkbox small checked={rule.arrow ?? false} onChange={(arrow) => onChange({ ...rule, arrow })}>Show an arrow</Checkbox></Optional>
    </>
  )
}
function MarkerFields({ rule, onChange }: { rule: MarkerRule; onChange(r: MarkerRule): void }) {
  return (
    <>
      <Labeled label="Applies to"><Select onCard value={rule.filter} options={FILTERS.map((f) => ({ value: f, label: FILTER_NAMES[f] }))} onChange={(filter) => onChange({ ...rule, filter })} /></Labeled>
      {rule.filter === 'SpecificIds' && <Labeled label="Command numbers"><Field onCard value={(rule.commands ?? []).join(', ')} onChange={(t) => onChange({ ...rule, commands: t.split(/[ ,]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0) })} /></Labeled>}
      <Optional label="Marker" on={rule.marker !== undefined} onToggle={(on) => onChange(without(rule, 'marker', on ? 'green' : undefined))}><Select onCard small width={130} label="Marker" value={rule.marker} placeholder={rule.marker ?? ''} options={MARKERS.map((v) => ({ value: v, label: v }))} onChange={(marker) => onChange({ ...rule, marker })} /></Optional>
      <Optional label="Circle" on={rule.circle !== undefined} onToggle={(on) => onChange(without(rule, 'circle', on ? 'transparent' : undefined))}>
        <Checkbox small checked={rule.circle !== 'transparent'} onChange={(on) => onChange({ ...rule, circle: on ? '#ffffff' : 'transparent' })}>Draw it</Checkbox>
        {rule.circle !== 'transparent' && <input type="color" aria-label="Circle color" value={hex(rule.circle)} onChange={(e) => onChange({ ...rule, circle: e.target.value })} />}
      </Optional>
    </>
  )
}
