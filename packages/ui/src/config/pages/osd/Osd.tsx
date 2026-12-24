import './osd.css'
import '../tuning/tuning.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OsdSlot } from '@tpn/core/api/osd.ts'
import { ANALOG, osdConfig, pasteLayout, screenGrid, screenInUse, slotOf, type OsdItem, type OsdScreen } from '@tpn/core/osd/config.ts'
import { describeOsd, osdStep, osdWithin, showsWhat } from '@tpn/core/osd/describe.ts'
import { Button, Checkbox, confirm, cx, Field, NumberField, ProgressDialog, Select, showMessage, Splitter, Tabs, Tick } from '../../../components/index.ts'
import { link, useField, useSelectedKey, useSetting } from '../../../stores/index.ts'
import { useShortcut } from '../../../shell/shortcuts.ts'
import { useColors } from '../../../theme/colors.ts'
import { BitsField } from '../tuning/controls.tsx'
import { useChanges, type Waiting } from '../tuning/use-changes.ts'
import { Preview } from './Preview.tsx'
import { Slots } from './Slots.tsx'

/** A setting's value: turned on and off, picked from a list, or typed. TP Controls/Osd/OsdSettingTable.cs. */
function Value({ name, waiting: w, width = '100%', plain = false }: { name: string; waiting: Waiting; width?: number | string; /** a tick without its name beside it */ plain?: boolean }) {
  const p = describeOsd(name, w.meta(name)), value = w.value(name) ?? 0, changed = w.changes.has(name), now = Math.round(value)
  const set = (v: number) => w.set([[name, v]])
  const options = p.choices.map((c) => ({ value: c.value, label: c.name, hint: c.value }))
  if (p.kind === 'tick') return plain ? <Checkbox checked={value !== 0} label={p.name} onChange={(c) => set(c ? 1 : 0)} /> : <Checkbox checked={value !== 0} tip={p.about} onChange={(c) => set(c ? 1 : 0)}>{p.name}</Checkbox>
  if (p.kind === 'bits') return <BitsField value={value} type={w.params.get(name)!.type} bits={p.choices} label={p.name} changed={changed} width={width} onChange={set} />
  if (p.kind === 'choice') return <Select label={p.name} value={now} changed={changed} width={width} onChange={set} options={options.some((o) => o.value === now) ? options : [...options, { value: now, label: `${now}`, hint: now }]} />
  return <NumberField aria-label={p.name} value={Number(value.toPrecision(7))} unit={p.unit || undefined} min={p.min} max={p.max} step={osdStep(p, value)} changed={changed} width={width} onChange={set} />
}

/** Setting, value, what it does. TP OsdSettingTable.cs: the third column goes where there is no room for it. */
function Settings({ names, waiting: w, label, heading = 'Setting', narrow = false }: { names: readonly string[]; waiting: Waiting; label: string; heading?: string; narrow?: boolean }) {
  return (
    <div className={cx('tb osd-set', narrow && 'narrow')} role="group" aria-label={label}>
      <div className="osd-row hd cap"><span>{heading}</span><span>Value</span><span>Function</span></div>
      {names.map((name) => {
        const p = describeOsd(name, w.meta(name))
        return (
          <div key={name} className={cx('osd-row', w.failed.has(name) && 'failed')}>
            <span className={cx('b', w.changes.has(name) && 'gn')} data-tip={narrow ? `${name}\n${p.about}` : name}>{p.name}</span>
            <span className="fx"><Value name={name} waiting={w} plain /></span>
            <span className={w.failed.has(name) ? 'rd' : 't2'} data-tip={p.about}>{w.failed.get(name) ?? p.about}</span>
          </div>
        )
      })}
    </div>
  )
}

/** MSP DisplayPort, the one OSD type that a screen's font is for */
const DISPLAY_PORT = 5
/** the room of the line under the screen */
const HINT = 26
/**
 * A screen's settings in a line over its preview: the known ones as few words, any others by their names. TP OsdScreenView.cs
 * MakeSettings.
 */
function Strip({ screen, waiting: w, names }: { screen: OsdScreen; waiting: Waiting; names: { on: boolean; set(on: boolean): void } | undefined }) {
  const rest = [...screen.options]
  const take = (suffix: string): string | undefined => {
    const at = rest.findIndex((n) => n.toUpperCase().endsWith(suffix))
    return at < 0 ? undefined : rest.splice(at, 1)[0]
  }
  const [enable, least, most, resolution, font, esc, saveX, saveY] = ['_ENABLE', '_CHAN_MIN', '_CHAN_MAX', '_TXT_RES', '_FONT', '_ESC_IDX', '_SAVE_X', '_SAVE_Y'].map(take)
  const about = (name: string) => describeOsd(name, w.meta(name)).about || undefined
  const number = (name: string, width: number) => <Value name={name} waiting={w} width={width} />
  // a screen's font is MSP DisplayPort's, and its ESC for the ESC's items: shown where they are, or set
  const displayPort = ['OSD_TYPE', 'OSD_TYPE2'].some((n) => Math.trunc(w.value(n) ?? -1) === DISPLAY_PORT)
  const hasFont = font !== undefined && (displayPort || (w.value(font) ?? 0) > 0)
  const hasEsc = esc !== undefined && ((w.value(esc) ?? 0) > 0 || screen.items.some((i) => i.name.startsWith('ESC') && (w.value(i.enabled) ?? 0) > 0))
  return (
    <div className="osd-strip" role="group" aria-label={`${screen.name} settings`}>
      {enable && <span className="osd-group"><Value name={enable} waiting={w} /></span>}
      {least && most && <span className="osd-group" data-tip={about(least)}><span className="t2">Channel</span>{number(least, 72)}<span className="t2">–</span>{number(most, 72)}</span>}
      {resolution && <span className="osd-group" data-tip={about(resolution)}><span className="t2">Resolution</span><Value name={resolution} waiting={w} width={96} /></span>}
      {hasFont && <span className="osd-group" data-tip={about(font)}><span className="t2">Font</span>{number(font, 60)}</span>}
      {hasEsc && <span className="osd-group" data-tip={about(esc)}><span className="t2">ESC</span>{number(esc, 60)}</span>}
      {saveX && saveY && <span className="osd-group" data-tip={about(saveX)}><span className="t2">Save button</span>{number(saveX, 60)}<span className="t2">,</span>{number(saveY, 60)}</span>}
      {rest.map((name) => {
        const p = describeOsd(name, w.meta(name))
        return <span key={name} className="osd-group" data-tip={p.about || undefined}>{p.kind !== 'tick' && <span className="t2">{p.name}</span>}<Value name={name} waiting={w} width={p.kind === 'number' ? 72 : 130} /></span>
      })}
      {names && <span className="osd-group"><Checkbox checked={names.on} onChange={names.set}>Item names</Checkbox></span>}
    </div>
  )
}

/** An item's column and row, typed with anything between them: "23, 8", "23 8". TP OsdItemTable.cs OnCellValuePushed. */
function Place({ item, waiting: w }: { item: OsdItem; waiting: Waiting }) {
  const [typed, setTyped] = useState<string>()
  const text = `${(w.value(item.x) ?? 0).toFixed(0)}, ${(w.value(item.y) ?? 0).toFixed(0)}`
  const take = () => {
    if (typed === undefined) return
    setTyped(undefined)
    const numbers = (typed.match(/-?\d+/g) ?? []).map(Number)
    if (numbers.length !== 2) return
    const within = (name: string, v: number) => Math.round(osdWithin(describeOsd(name, w.meta(name)), v))
    w.set([[item.x, within(item.x, numbers[0]!)], [item.y, within(item.y, numbers[1]!)]])
  }
  return (
    <input
      type="text" className={cx('osd-place n', (w.changes.has(item.x) || w.changes.has(item.y)) && 'gn')} aria-label={`Place of ${item.name}`} data-tip="Column, row" spellCheck={false}
      value={typed ?? text} onChange={(e) => setTyped(e.target.value)} onBlur={take} onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') take()
        else if (e.key === 'Escape' && typed !== undefined) {
          e.stopPropagation()
          setTyped(undefined)
        }
      }}
    />
  )
}

/**
 * A screen of the OSD: its settings in a line over how it will look, its items dragged to where they go, beside a search over a
 * list of them, where each is shown or hidden and placed, with a bar between the two sides. The preview is at the screen's own
 * resolution. TP Controls/Osd/OsdScreenView.cs.
 */
function Screen({ screen, waiting: w, slots, copied, onCopy }: { screen: OsdScreen; waiting: Waiting; /** undefined until the vehicle has said */ slots: ReadonlyMap<string, string> | undefined; copied: OsdScreen | undefined; onCopy(): void }) {
  const [names, setNames] = useSetting('OSDItemNames', false)
  const [picked, setPicked] = useState<string>()
  const [search, setSearch] = useState('')
  const accent = useColors((s) => s.accent)
  const inUse = screenInUse(screen, w.value)
  const shown = (i: OsdItem) => (w.value(i.enabled) ?? 0) > 0
  /** What an item shows: of screens 5 and 6 the vehicle's parameter, "Not set" for none, nothing while it isn't known. TP OsdScreens.AboutItem */
  const about = (i: OsdItem): string => {
    const slot = slotOf(i)
    if (!slot) return showsWhat(w.meta(i.enabled))
    return slots ? slots.get(`${slot.screen}/${slot.index}`) || 'Not set' : ''
  }
  // one there is to see in the preview
  const item = screen.items.find((i) => i.name === picked) ?? screen.items.find(shown) ?? screen.items[0]
  const text = search.trim().toLowerCase()
  const found = !inUse ? [] : text ? screen.items.filter((i) => i.name.toLowerCase().includes(text) || about(i).toLowerCase().includes(text)) : screen.items
  const more = item ? item.options.filter((n) => n !== item.enabled && n !== item.x && n !== item.y) : []
  const resolution = screen.options.find((n) => n.endsWith('_TXT_RES'))
  const grid = screenGrid(screen, w.value, resolution ? describeOsd(resolution, w.meta(resolution)).choices : [])

  // the screen in the largest characters that fit the room, 2 by 3 as the OSD's own. TP LayOutScreen
  const stage = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const read = () => setRoom((r) => (r.width === el.clientWidth && r.height === el.clientHeight ? r : { width: el.clientWidth, height: el.clientHeight }))
    read()
    const watch = new ResizeObserver(read)
    watch.observe(el)
    return () => watch.disconnect()
  }, [inUse])
  const char = Math.max(6, Math.min(Math.floor(room.width / grid.columns), Math.floor(((room.height - HINT) * 2) / (3 * grid.rows))))

  if (!inUse) return (
    <div className="osd-screen">
      <Strip screen={screen} waiting={w} names={undefined} />
      <p className="t2">Its items are here once it is in use. Tick Use this screen, then press Write and Refresh.</p>
    </div>
  )
  const move = (i: OsdItem, x: number, y: number) => w.set([[i.x, x], [i.y, y]])
  return (
    <Splitter id="osd_tables" direction="across" sized="second" initial={(whole) => Math.max(380, Math.round(whole.width * 0.4))} min={380} minOther={220} label="Size of the list">
      <div className="osd-screen">
        <Strip screen={screen} waiting={w} names={{ on: names, set: setNames }} />
        <div className="osd-stage" ref={stage}>
          {room.width > 0 && <Preview items={screen.items} grid={grid} digital={grid !== ANALOG && grid.columns > ANALOG.columns} names={names} width={char * grid.columns} accent={accent} slots={slots ?? new Map()} value={w.value} selected={item?.name} onSelect={setPicked} onMove={move} />}
          {/* the line under the screen */}
          <span className="s12 t2 osd-hint">Drag and drop elements to their desired location, or move the selected one with the arrow keys</span>
        </div>
      </div>
      <div className="osd-side">
        <Field icon="search" placeholder="Search" aria-label="Search items" value={search} onChange={setSearch} clearable />
        <div className="tb osd-items" role="listbox" aria-label={`${screen.name} items`} tabIndex={0} onKeyDown={(e) => {
          // typing its place
          if (e.target instanceof HTMLInputElement) return
          const at = found.findIndex((i) => i === item)
          const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : undefined
          if (to !== undefined && found[to]) setPicked(found[to].name)
          else if (e.key === ' ' && item) w.set([[item.enabled, shown(item) ? 0 : 1]])
          else return
          e.preventDefault()
        }}>
          <div className="osd-item hd cap"><span>Shown</span><span>Item</span><span>Place</span></div>
          {found.map((i) => (
            <div key={i.name} role="option" aria-selected={i === item} className={cx('osd-item', i === item && 'on')} onClick={() => setPicked(i.name)} ref={i === item ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}>
              <button type="button" role="checkbox" aria-checked={shown(i)} aria-label={`Show ${i.name}`} className="ck" onClick={() => w.set([[i.enabled, shown(i) ? 0 : 1]])}><Tick on={shown(i)} /></button>
              <span className="osd-what" data-tip={about(i) || undefined}><b className={cx(i.options.some((n) => w.changes.has(n)) && i !== item && 'gn')}>{i.name}</b><span>{about(i)}</span></span>
              <Place item={i} waiting={w} />
            </div>
          ))}
          {found.length === 0 && <p className="t2 osd-none">{screen.items.length === 0 ? 'Nothing is shown on this screen' : 'Nothing found'}</p>}
        </div>
        {/* the picked item's other settings, where it has some */}
        {item && more.length > 0 && <div className="osd-more"><Settings label={`${item.name} settings`} heading={item.name} names={more} waiting={w} narrow /></div>}
        <div className="fx g6 wrap">
          <Button onClick={onCopy}>Copy Layout</Button>
          <Button disabled={!copied || copied.number === screen.number} onClick={() => w.set(pasteLayout(copied!, screen, w.value))} tip={copied && `Put ${copied.name}'s layout here`}>Paste Layout</Button>
          <Button onClick={() => w.set(screen.items.map((i) => [i.enabled, 0] as const))}>Hide All Items</Button>
        </div>
      </div>
    </Splitter>
  )
}

const LIVE_MS = 400
/** TP ConfigOSD.cs, Controls/Osd/OsdScreens.cs: a bar over the OSD's settings and its screens, as tabs. */
function Osd({ vehicle }: { vehicle: string }) {
  const w = useChanges()
  const armed = useField<boolean>('armed', false)
  const [live, setLive] = useSetting('OSDWriteLive', false)
  const [tab, setTab] = useState('settings')
  const [copied, setCopied] = useState<OsdScreen>()
  const [slots, setSlots] = useState<readonly OsdSlot[]>()
  const [asking, setAsking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [at, setAt] = useState<{ percent: number; text: string; abort: AbortController }>()
  const config = osdConfig(w.params.keys())
  const screen = config.screens.find((s) => `screen${s.number}` === tab)
  const slotNames = slots && new Map(slots.map((s) => [`${s.screen}/${s.index}`, s.name]))
  const hasSlots = config.screens.some((s) => s.number > 4)

  const write = async (quiet = false) => {
    if (w.changes.size === 0) return quiet ? undefined : void showMessage('Write', 'There are no changes to write.')
    // by itself it doesn't send again what the vehicle didn't take
    const wrong = await w.write(undefined, quiet ? (name) => !w.failed.has(name) : undefined)
    if (wrong.length > 0) void showMessage('Error', `Write Failed for ${wrong.length} params: ${wrong.slice(0, 3).join(', ')}${wrong.length > 3 ? '...' : ''}`)
  }
  useShortcut('Ctrl+S', 'Write the changed parameters', () => void write())
  const leaving = useRef(() => {})
  useEffect(() => {
    leaving.current = () => { if (live) void write(true) }
  })
  // a moment after the last change, so that an item that is dragged is written only where it stops. TP ConfigOSD.cs WriteLive
  const unsent = live && !w.busy && [...w.changes.keys()].some((name) => !w.failed.has(name))
  useEffect(() => {
    if (!unsent) return
    const t = setTimeout(() => leaving.current(), LIVE_MS)
    return () => clearTimeout(t)
  }, [unsent, w.changes])
  useEffect(() => () => leaving.current(), [])

  const refresh = async (ask = true) => {
    if (ask && w.changes.size > 0 && !(await confirm({ title: 'Refresh', text: 'This will reset your changes. Continue?', action: 'Refresh' }))) return
    if (ask && armed && !(await confirm({ title: 'Refresh Params', text: 'The vehicle is armed. Reading all its parameters takes the link for a while. Continue?', action: 'Refresh', danger: true }))) return
    const abort = new AbortController()
    setAt({ percent: -1, text: 'Getting the parameters', abort })
    try {
      await link.call('params.refresh', { vehicle }, { signal: abort.signal, onProgress: (p) => setAt({ percent: p.percent, text: p.text, abort }) })
      w.clear()
      setSlots(undefined)
    } catch (e) {
      if (!abort.signal.aborted) void showMessage('Error', e instanceof Error ? e.message : String(e))
    }
    setAt(undefined)
  }
  const readSlots = async (): Promise<boolean> => {
    if (slots) return true
    setAsking(true)
    try {
      setSlots(await link.call('osd.slots', { vehicle }))
      return true
    } catch (e) {
      void showMessage('Error', e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setAsking(false)
    }
  }
  return (
    <div className="osd-page">
      <h1 className="h1">Onboard OSD</h1>
      {/* TP ConfigOSD.cs: from the left Refresh, Write, Discard Changes and Write changes live, and screens 5 and 6's at the right */}
      <div className="fx g6 wrap">
        <Button disabled={w.busy} onClick={() => void refresh()}>Refresh</Button>
        <Button variant="danger" disabled={w.busy || w.changes.size === 0} count={w.changes.size || undefined} onClick={() => void write()}>Write</Button>
        <Button disabled={w.changes.size === 0 || w.busy} onClick={() => void confirm({ title: 'Discard Changes', text: 'Put back what the vehicle has?', action: 'Discard' }).then((yes) => { if (yes) w.clear() })}>Discard Changes</Button>
        <Checkbox checked={live} onChange={setLive} tip="Each change is written as it is made">Write changes live</Checkbox>
        <span className={cx('b grow', w.state.tone === 'changed' ? 'gn' : w.state.tone === 'wrong' ? 'rd' : 't2')} role="status">{w.state.text}</span>
        {hasSlots && <Button busy={asking} onClick={() => void readSlots().then(setEditing)}>Screen 5 and 6 Parameters</Button>}
      </div>
      <Tabs label="OSD" value={screen ? tab : 'settings'} tabs={[{ id: 'settings', label: 'Settings' }, ...config.screens.map((s) => ({ id: `screen${s.number}`, label: s.name }))]} onChange={(id) => {
        setTab(id)
        // a screen of the vehicle's parameters says which they are once it has answered
        if (/^screen[56]$/.test(id) && !slots && !asking) void readSlots()
      }} />
      <div className="osd-tab" role="tabpanel" aria-label={screen?.name ?? 'Settings'}>
        {screen ? <Screen key={screen.number} screen={screen} waiting={w} slots={slotNames} copied={copied} onCopy={() => setCopied(screen)} /> : (
          <div className="osd-all">
            <Settings label="OSD settings" names={config.options} waiting={w} />
            {config.screens.length === 0 && <p className="t2">Its screens are here once its type is set and the vehicle has restarted.</p>}
          </div>
        )}
      </div>
      {at && <ProgressDialog title="Refresh Params" percent={at.percent} text={at.text} onCancel={() => at.abort.abort()} />}
      {editing && slots && <Slots vehicle={vehicle} slots={slots} params={w.params} value={w.value} onClose={() => setEditing(false)} onDone={() => {
        setEditing(false)
        void refresh(false)
      }} />}
    </div>
  )
}
export default function OsdPage() {
  const vehicle = useSelectedKey()
  return vehicle === undefined ? <p className="t2">Connect to the vehicle to set up its OSD.</p> : <Osd key={vehicle} vehicle={vehicle} />
}
