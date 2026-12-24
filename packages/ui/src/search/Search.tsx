import './search.css'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import type { ParamMeta } from '@tpn/core/params/metadata.ts'
import type { Param } from '@tpn/core/params/param.ts'
import { Button, confirm, Field, Icon, LinkButton, Select } from '../components/index.ts'
import { CONFIG_SECTION } from '../config/index.ts'
import { flyTabs, isDisplayed } from '../fly/tabs.tsx'
import { openFlyTab } from '../fly/open-tab.ts'
import { helpLinks } from '../help/links.ts'
import { openPage } from '../help/UpdatesCard.tsx'
import { optionsOf, rangeOf } from '../params/format.ts'
import { showParam, searchParams } from '../params/show.ts'
import { useMeta, writeParam } from '../params/index.ts'
import { setupPages } from '../setup/index.tsx'
import { useShellActions } from '../shell/actions.ts'
import { armOrDisarm, setMode } from '../shell/commands.ts'
import { useModes } from '../shell/modes.ts'
import { navigate, screens } from '../shell/navigation.ts'
import { isShown, isUsable, usePageContext, type Page } from '../shell/PagedScreen.tsx'
import { keysText, shortcutList } from '../shell/shortcut-list.ts'
import { useDisplay } from '../stores/display.ts'
import { writeSetting } from '../stores/index.ts'
import { useField, useParams, useSelectedVehicle } from '../stores/vehicles.ts'
import { useLeave } from '../theme/motion.ts'
import { modeKey } from '../stores/themes.ts'
import { useLook } from '../theme/theme.ts'
import type { IconName } from '../theme/Icon.tsx'
import { appWindows } from '../windows/registry.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { find, score, type Found } from './find.ts'
import { plannerSettings } from './settings.ts'

const groups = ['Do', 'Parameters', 'Go to', 'Tools', 'Help'] as const
interface Entry extends Found {
  id: string
  group: (typeof groups)[number]
  icon: IconName
  run(): void
  /** why it can't be run now */
  off?: string | undefined
  /** what kind of thing it is, over its name at the right */
  kind: string
  about?: string | undefined
  param?: { value: number; meta: ParamMeta | undefined } | undefined
}
/** How many of a group show. */
const MOST: Record<Entry['group'], number> = { 'Do': 5, 'Parameters': 6, 'Go to': 6, 'Tools': 4, 'Help': 3 }
const screenNames = { fly: 'Flight data', plan: 'Mission, fence and rally points', setup: 'Install, set up and tune the vehicle', sitl: 'Simulation', help: 'Guides and logs', settings: 'The planner’s own settings' }
/** what else finds a screen */
const screenWords: Partial<Record<keyof typeof screenNames, string>> = {
  fly: 'data', sitl: 'simulation simulator', setup: 'config tuning parameters',
  settings: 'TitanPlanner planner preferences units theme language layout profile telemetry rates speech voice severity GCS ID password log folder keyboard shortcuts updates',
}

function pageEntry(p: Page, usable: boolean): Entry {
  return {
    id: `setup/${p.id}`, group: 'Go to', kind: 'Page', icon: p.section === CONFIG_SECTION ? 'config' : 'setup', title: p.title, detail: ['SETUP', p.section].filter(Boolean).join(', '), words: p.keywords,
    off: usable ? undefined : p.needs === 'no vehicle' ? 'Only while no vehicle is connected' : 'Needs a connected vehicle', run: () => navigate('setup', p.id),
  }
}
/** Everything but the parameters, which are many and change. */
function useEntries(vehicle: VehicleInfo | undefined, modes: readonly { name: string }[]): Entry[] {
  const context = usePageContext()
  const display = useDisplay()
  const tools = useShellActions((s) => s.tools)
  const armed = useField<boolean>('armed', false, vehicle?.key)
  return useMemo(() => {
    const { light, own } = useLook.getState(), other = light ? 'dark' : 'light'
    const list: Entry[] = []
    if (vehicle && context.connected) {
      for (const m of modes) list.push({ id: `mode/${m.name}`, group: 'Do', kind: 'Flight mode', icon: 'rtl', title: `Set mode ${m.name}`, detail: '', words: m.name, about: `Asks the vehicle to change to ${m.name}, at once.`, run: () => void setMode(vehicle.key, m.name) })
      list.push({ id: 'arm', group: 'Do', kind: 'Command', icon: 'bolt', title: armed ? 'Disarm' : 'Arm', detail: 'Asks first', words: 'motors safety', run: () => void askArm(vehicle, armed) })
    }
    if (!own) list.push({ id: 'theme', group: 'Do', kind: 'Command', icon: other === 'light' ? 'sun' : 'moon', title: `Use the ${other} theme`, detail: '', words: 'dark light appearance', run: () => writeSetting(modeKey, other) })
    for (const s of screens) if ((s !== 'sitl' || display.displaySimulation) && (s !== 'settings' || display.displayPlannerSettings)) list.push({ id: `screen/${s}`, group: 'Go to', kind: 'Screen', icon: s === 'settings' ? 'gear' : s, title: s.toUpperCase(), detail: screenNames[s], words: screenWords[s] ?? '', run: () => navigate(s) })
    for (const t of flyTabs) if (isDisplayed(t.id, display)) list.push({ id: `tab/${t.id}`, group: 'Go to', kind: 'Tab', icon: 'fly', title: t.label, detail: 'FLY tab', run: () => openFlyTab(t.id) })
    for (const p of setupPages) if (isShown(p, context, display)) list.push(pageEntry(p, isUsable(p, context)))
    if (display.displayPlannerSettings) for (const s of plannerSettings) list.push({ id: `setting/${s.name}`, group: 'Go to', kind: 'Setting', icon: 'gear', title: s.name, detail: 'SETTINGS', words: s.words, run: () => navigate('settings') })
    for (const w of appWindows) list.push({ id: `window/${w.id}`, group: 'Tools', kind: w.tool?.group ?? 'Window', icon: 'tools', title: w.title, detail: w.tool?.text ?? '', words: w.keywords, off: w.needsVehicle && !context.connected ? 'Needs a connected vehicle' : undefined, run: () => (w.run ? void w.run() : showWindow(w.id)) })
    if (tools) list.push({ id: 'tools', group: 'Tools', kind: 'Window', icon: 'tools', title: 'Tools', detail: 'Every tool of the planner', run: tools })
    for (const l of helpLinks) list.push({ id: `help/${l.name}`, group: 'Help', kind: 'Opens in the browser', icon: 'ext', title: l.name, detail: l.about, words: l.words, run: () => openPage(l.url) })
    for (const s of shortcutList) list.push({ id: `key/${s.where}/${s.keys}`, group: 'Help', kind: 'Keyboard shortcut', icon: 'help', title: s.text, detail: `${keysText(s.keys)}, ${s.where}`, words: 'keyboard shortcut key', run: () => navigate('help') })
    return list
  }, [vehicle, modes, armed, context.connected, context.params.size, context.firmware, display, tools])
}
const paramEntry = (p: Param, meta: ParamMeta | undefined): Entry => ({
  id: `param/${p.name}`, group: 'Parameters', kind: 'Parameter', icon: 'config', title: p.name, detail: meta?.humanName ?? '', words: meta?.description, about: meta?.description, param: { value: p.value, meta }, run: () => showParam(p.name),
})
/** Arming asks by itself; the toolbar's Disarm does not, but a word typed is easier to get wrong than a button. */
async function askArm(vehicle: VehicleInfo, armed: boolean): Promise<void> {
  if (armed && !(await confirm({ title: 'Disarm', text: 'Disarm the vehicle? Its motors stop.', action: 'Disarm', danger: true }))) return
  await armOrDisarm(vehicle.key)
}
const none: readonly { name: string }[] = []

export default function Search({ onClose }: { onClose(): void }) {
  const vehicle = useSelectedVehicle()
  return vehicle ? <WithModes vehicle={vehicle} onClose={onClose} /> : <Finder vehicle={undefined} modes={none} onClose={onClose} />
}
const WithModes = ({ vehicle, onClose }: { vehicle: VehicleInfo; onClose(): void }) => <Finder vehicle={vehicle} modes={useModes(vehicle)} onClose={onClose} />

function Finder({ vehicle, modes, onClose }: { vehicle: VehicleInfo | undefined; modes: readonly { name: string }[]; onClose(): void }) {
  const [query, setQuery] = useState('')
  const id = useId()
  const params = useParams()
  const metaOf = useMeta()
  const entries = useEntries(vehicle, modes)
  const fromParams = useMemo(() => [...params.values()].map((p) => paramEntry(p, metaOf(p.name))), [params, metaOf])
  // never behind what was typed: Enter runs what is chosen
  const { shown, more, best } = useMemo(() => {
    const hits = query.trim() ? [...find(entries, query), ...find(fromParams, query)] : entries.filter((e) => e.id.startsWith('screen/') || e.id === 'arm' || e.id === 'theme')
    const inOrder = groups.map((g) => hits.filter((h) => h.group === g))
    const shown = inOrder.flatMap((list, i) => list.slice(0, MOST[groups[i]!]))
    // what fits best is chosen, though a command stands above it
    const scores = shown.map((e) => (e.off ? 0 : score(e, query)))
    return { shown, more: inOrder[1]!.length, best: query.trim() ? scores.indexOf(Math.max(...scores)) : 0 }
  }, [query, entries, fromParams])
  const [chosen, setChosen] = useState('')
  const picked = shown.findIndex((e) => e.id === chosen)
  const at = Math.max(0, picked < 0 ? best : picked)
  const now = shown[at]
  const input = useRef<HTMLInputElement>(null)
  const editor = useRef<HTMLDivElement>(null)
  const before = useRef(document.activeElement)
  const whole = useRef<HTMLDivElement>(null)
  useLeave(whole, 'fade')
  useEffect(() => {
    input.current?.focus()
    const back = before.current
    return () => void (back instanceof HTMLElement && back.isConnected && back.focus())
  }, [])
  useEffect(() => void document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }), [id, at, shown])

  const run = (e: Entry | undefined) => {
    if (!e || e.off) return
    onClose()
    e.run()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      return onClose()
    }
    if (e.target !== input.current) {
      if (e.key === 'Tab') {
        e.preventDefault()
        input.current?.focus()
      }
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = shown[(at + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % Math.max(1, shown.length)]
      if (next) setChosen(next.id)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(now)
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (now?.param) editor.current?.querySelector<HTMLElement>('input,button')?.focus()
    }
  }
  return (
    <div className="finder" ref={whole} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box" role="dialog" aria-modal aria-label="Search everything" onKeyDown={key}>
        <div className="ask"><Icon name="search" size={20} />
          <input ref={input} role="combobox" aria-label="Search everything" aria-expanded aria-controls={`${id}-list`} aria-activedescendant={now && `${id}-${at}`} autoComplete="off" spellCheck={false} placeholder="Pages, parameters, modes, tools…" value={query} onChange={(e) => {
            setQuery(e.target.value)
            setChosen('')
          }} />
          <button type="button" className="kbd" aria-label="Close" tabIndex={-1} onClick={onClose}>Esc</button></div>
        <div className="found">
          <div className="list" role="listbox" id={`${id}-list`} aria-label="Found">
            {groups.map((g) => {
              const list = shown.filter((e) => e.group === g)
              return list.length > 0 && (
                <div key={g} role="group" aria-label={g}>
                  <div className="cap">{g}</div>
                  {list.map((e) => {
                    const i = shown.indexOf(e)
                    return (
                      <div key={e.id} id={`${id}-${i}`} role="option" aria-selected={e === now} aria-disabled={e.off !== undefined} className="hit" style={e.off ? { opacity: 0.55 } : undefined} onMouseMove={() => setChosen(e.id)} onClick={() => run(e)}>
                        <Icon name={e.icon} size={16} /><span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{e.title}</span><span className="t2 el grow">{e.off ?? e.detail}</span>
                        {e.param ? <Shown of={e.param} /> : e === now && !e.off && <span className="kbd">Enter</span>}
                      </div>
                    )
                  })}
                  {g === 'Parameters' && more > list.length && <div className="all"><LinkButton onClick={() => {
                    onClose()
                    searchParams(query.trim())
                  }}>{`Show all ${more} in Parameters`}</LinkButton></div>}
                </div>
              )
            })}
            {!shown.length && <div className="t2" style={{ padding: 20 }}>Nothing is called that.</div>}
          </div>
          <div className="look" ref={editor}>
            {now && <>
              <div className="col g4"><span className="cap">{now.kind}</span><span className="h1" style={{ fontSize: 17, overflowWrap: 'anywhere' }}>{now.param?.meta?.humanName || now.title}</span></div>
              {now.about ? <p className="t2">{now.about}</p> : now.detail && <p className="t2">{now.detail}</p>}
              {now.off && <p className="yl">{now.off}</p>}
              {now.param && <Change key={`${now.id}/${now.param.value}`} name={now.title} value={now.param.value} meta={now.param.meta} onDone={() => input.current?.focus()} />}
            </>}
          </div>
        </div>
        <div className="foot s12"><span className="fx g4"><span className="kbd">↑</span><span className="kbd">↓</span> Move</span><span className="fx g4"><span className="kbd">Enter</span> Run</span>
          {now?.param && <span className="fx g4"><span className="kbd">Tab</span> Change a value right here</span>}</div>
      </div>
    </div>
  )
}
function Shown({ of: { value, meta } }: { of: NonNullable<Entry['param']> }) {
  const option = meta?.values ? optionsOf(meta, value).now : ''
  return <span className="fx g6" style={{ whiteSpace: 'nowrap' }}><span className="cy n" style={{ fontWeight: 600 }}>{Number(Math.fround(value).toPrecision(7))}</span>{(option || meta?.units) && <span className="t2 s12 el" style={{ maxWidth: 150 }}>{option || meta?.units}</span>}</span>
}
/** Written by its button or Enter, never while typing. */
function Change({ name, value, meta, onDone }: { name: string; value: number; meta: ParamMeta | undefined; onDone(): void }) {
  const shown = String(Number(Math.fround(value).toPrecision(7)))
  const [text, setText] = useState(shown)
  const number = text.trim() === '' ? NaN : Number(text.replace(',', '.'))
  const out = meta?.range !== undefined && Number.isFinite(number) && (number < meta.range.min || number > meta.range.max)
  const write = () => {
    if (!Number.isFinite(number) || number === Number(shown)) return
    void writeParam(name, number)
    onDone()
  }
  const choices = meta?.values?.all.map((c) => ({ value: c.value, label: `${c.value}: ${c.name}` })) ?? []
  return (
    <div className="col g8">
      {choices.length > 0 ? <Select label={`New value of ${name}`} onCard value={number} placeholder={text} onChange={(v) => setText(String(v))} options={choices} />
        : <Field aria-label={`New value of ${name}`} onCard value={text} onChange={setText} end={meta?.units} error={Number.isFinite(number) ? undefined : 'Enter a number.'} onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          write()
        }} />}
      {rangeOf(meta) && <span className={out ? 'yl s12' : 't3 s12'}>{out ? `Outside its range, ${rangeOf(meta)}` : `Range ${rangeOf(meta)}`}</span>}
      {meta?.rebootRequired && <span className="t3 s12">Takes effect after a reboot.</span>}
      <div className="fx g6"><Button variant="primary" disabled={!Number.isFinite(number) || number === Number(shown) || meta?.readOnly === true} onClick={write}>Write</Button><Button onClick={() => {
        setText(shown)
        onDone()
      }}>Cancel</Button></div>
    </div>
  )
}
