import './osd.css'
import '../tuning/tuning.css'
import { useEffect, useRef, useState } from 'react'
import type { OsdSlot } from '@tpn/core/api/osd.ts'
import { ANALOG, DIGITAL, isDigital, osdConfig, pasteLayout, screenInUse, type OsdItem, type OsdScreen } from '@tpn/core/osd/config.ts'
import { describeOsd, osdStep, showsWhat, words } from '@tpn/core/osd/describe.ts'
import type { ParamMeta } from '@tpn/core/params/metadata.ts'
import { Button, Checkbox, confirm, cx, NumberField, ProgressDialog, Segmented, Select, showMessage, Tick } from '../../../components/index.ts'
import { link, useField, useSelectedKey, useSetting } from '../../../stores/index.ts'
import { useShortcut } from '../../../shell/shortcuts.ts'
import { BitsField } from '../tuning/controls.tsx'
import { useChanges, type Waiting } from '../tuning/use-changes.ts'
import { Preview } from './Preview.tsx'
import { Slots } from './Slots.tsx'

/** Setting, value, what it does. TP OSDConfigurator's property grid. */
function Settings({ names, waiting: w, label }: { names: readonly string[]; waiting: Waiting; label: string }) {
  return (
    <div className="tb osd-set" role="group" aria-label={label}>
      <div className="osd-row hd cap"><span>Setting</span><span>Value</span><span>What it does</span></div>
      {names.map((name) => {
        const p = describeOsd(name, w.meta(name)), value = w.value(name) ?? 0, changed = w.changes.has(name)
        const set = (v: number) => w.set([[name, v]])
        const now = Math.round(value)
        const options = p.choices.map((c) => ({ value: c.value, label: c.name, hint: c.value }))
        return (
          <div key={name} className={cx('osd-row', w.failed.has(name) && 'failed')}>
            <span className={cx('b', changed && 'gn')} data-tip={name}>{p.name}</span>
            <span className="fx">
              {p.kind === 'tick' ? <Checkbox checked={value !== 0} label={p.name} onChange={(c) => set(c ? 1 : 0)} />
                : p.kind === 'bits' ? <BitsField value={value} type={w.params.get(name)!.type} bits={p.choices} label={p.name} changed={changed} width="100%" onChange={set} />
                  : p.kind === 'choice' ? <Select label={p.name} value={now} changed={changed} width="100%" onChange={set} options={options.some((o) => o.value === now) ? options : [...options, { value: now, label: `${now}`, hint: now }]} />
                    : <NumberField aria-label={p.name} value={Number(value.toPrecision(7))} unit={p.unit || undefined} min={p.min} max={p.max} step={osdStep(p, value)} changed={changed} width="100%" onChange={set} />}
            </span>
            <span className={w.failed.has(name) ? 'rd' : 't2'} data-tip={p.about}>{w.failed.get(name) ?? p.about}</span>
          </div>
        )
      })}
    </div>
  )
}

function Layout({ screen, waiting: w, slots, copied, onCopy }: { screen: OsdScreen; waiting: Waiting; slots: ReadonlyMap<string, string>; copied: OsdScreen | undefined; onCopy(): void }) {
  const [small, setSmall] = useSetting('OSDSmallPreview', false)
  const [names, setNames] = useSetting('OSDItemNames', false)
  const [digital, setDigital] = useState<boolean>()
  const [picked, setPicked] = useState<string>()
  const fine = digital ?? isDigital(screen, w.value)
  const item = screen.items.find((i) => i.name === picked) ?? screen.items.find((i) => (w.value(i.enabled) ?? 0) > 0) ?? screen.items[0]
  const move = (i: OsdItem, x: number, y: number) => w.set([[i.x, x], [i.y, y]])
  return (
    <div className="osd-layout">
      <div className="col g8 osd-left">
        <Preview items={screen.items} grid={fine ? DIGITAL : ANALOG} digital={fine} names={names} small={small} slots={slots} value={w.value} selected={item?.name} onSelect={setPicked} onMove={move} />
        <span className="s12 t2">Drag an item to where it goes. {fine ? "The dashed box is DJI's 50 by 18." : 'Below the dashed line only PAL shows it.'}</span>
        <div className="fx g12 wrap">
          <Checkbox small checked={small} onChange={setSmall}>Small preview</Checkbox>
          <Checkbox small checked={names} onChange={setNames}>Item names</Checkbox>
          <Checkbox small checked={fine} onChange={setDigital}>Digital (60 by 22)</Checkbox>
        </div>
        <div className="fx g6 wrap">
          <Button onClick={onCopy}>Copy Layout</Button>
          <Button disabled={!copied || copied.number === screen.number} onClick={() => w.set(pasteLayout(copied!, screen, w.value))} tip={copied && `Put ${copied.name}'s layout here`}>Paste Layout</Button>
          <Button onClick={() => w.set(screen.items.map((i) => [i.enabled, 0] as const))}>Hide All Items</Button>
        </div>
        {item && <><h2 className="h3">{titleOf(item, slots, w.meta(item.enabled))}</h2><Settings label={`${item.name} settings`} names={item.options} waiting={w} /></>}
      </div>
      <div className="tb osd-items" role="listbox" aria-label={`${screen.name} items`} tabIndex={0} onKeyDown={(e) => {
        const at = screen.items.findIndex((i) => i === item)
        const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : undefined
        if (to !== undefined && screen.items[to]) setPicked(screen.items[to].name)
        else if (e.key === ' ' && item) w.set([[item.enabled, (w.value(item.enabled) ?? 0) > 0 ? 0 : 1]])
        else return
        e.preventDefault()
      }}>
        {screen.items.map((i) => {
          const shown = (w.value(i.enabled) ?? 0) > 0
          return (
            <div key={i.name} role="option" aria-selected={i === item} className={cx('osd-item', i === item && 'on', !shown && 'off')} data-tip={i.name} onClick={() => setPicked(i.name)}>
              <button type="button" role="checkbox" aria-checked={shown} aria-label={`Show ${titleOf(i, slots, w.meta(i.enabled))}`} className="ck" onClick={() => w.set([[i.enabled, shown ? 0 : 1]])}><Tick on={shown} /></button>
              <span className={cx('grow el', i.options.some((n) => w.changes.has(n)) && i !== item && 'gn')}>{titleOf(i, slots, w.meta(i.enabled))}</span>
              {shown && <span className="n t2">{w.value(i.x)}, {w.value(i.y)}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
/** What it shows in words, where that is documented. TP lists them by the parameter's name. */
const titleOf = (i: OsdItem, slots: ReadonlyMap<string, string>, meta: ParamMeta | undefined) => {
  const m = /^OSD([56])_PARAM(\d)_/.exec(i.enabled), name = m ? slots.get(`${m[1]}/${m[2]}`) : undefined
  return m ? `${m[2]}: ${name || 'Empty'}` : showsWhat(meta) || words(i.name)
}

const LIVE_MS = 400
/** TP ConfigOSD.cs and ExtLibs/OSDConfigurator. */
function Osd({ vehicle }: { vehicle: string }) {
  const w = useChanges()
  const armed = useField<boolean>('armed', false)
  const [live, setLive] = useSetting('OSDWriteLive', false)
  const [number, setNumber] = useState(1)
  const [copied, setCopied] = useState<OsdScreen>()
  const [slots, setSlots] = useState<readonly OsdSlot[]>()
  const [asking, setAsking] = useState(false)
  const [editing, setEditing] = useState(false)
  const [at, setAt] = useState<{ percent: number; text: string; abort: AbortController }>()
  const config = osdConfig(w.params.keys())
  const screen = config.screens.find((s) => s.number === number) ?? config.screens[0]
  const slotNames = new Map(slots?.map((s) => [`${s.screen}/${s.index}`, s.name]))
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
    <>
      <div className="fx g12 wrap">
        <h1 className="h1 grow">Onboard OSD</h1>
        <Checkbox checked={live} onChange={setLive} tip="Each change is written as it is made">Write changes live</Checkbox>
      </div>
      <div className="fx g6 wrap">
        <Button variant="danger" disabled={w.busy} count={w.changes.size || undefined} onClick={() => void write()}>Write</Button>
        <Button disabled={w.changes.size === 0 || w.busy} onClick={() => void confirm({ title: 'Discard Changes', text: 'Put back what the vehicle has?', action: 'Discard' }).then((yes) => { if (yes) w.clear() })}>Discard Changes</Button>
        <Button disabled={w.busy} onClick={() => void refresh()}>Refresh</Button>
        {hasSlots && <Button busy={asking} onClick={() => void readSlots().then(setEditing)}>Screen 5 and 6 Parameters</Button>}
        <span className={cx('b', w.state.tone === 'changed' ? 'gn' : w.state.tone === 'wrong' ? 'rd' : 't2')} role="status">{w.state.text}</span>
      </div>
      <div className="osd-wrap"><div className="osd">
        <Settings label="OSD settings" names={config.options} waiting={w} />
        <div className="col g10">
          {screen ? <>
            <Segmented label="Screens" value={screen.number} options={config.screens.map((s) => ({ value: s.number, label: s.name }))} onChange={(n) => {
              setNumber(n)
              if (n > 4 && !slots && !asking) void readSlots()
            }} />
            <Settings label={`${screen.name} settings`} names={screen.options} waiting={w} />
            {screenInUse(screen, w.value) && screen.items.length > 0
              ? <Layout key={screen.number} screen={screen} waiting={w} slots={slotNames} copied={copied} onCopy={() => setCopied(screen)} />
              : <p className="t2">Its items are here once it is in use. Tick Use this screen, then press Write and Refresh.</p>}
          </> : <p className="t2">Its screens are here once its type is set and the vehicle has restarted.</p>}
        </div>
      </div></div>
      {at && <ProgressDialog title="Refresh Params" percent={at.percent} text={at.text} onCancel={() => at.abort.abort()} />}
      {editing && slots && <Slots vehicle={vehicle} slots={slots} params={w.params} value={w.value} onClose={() => setEditing(false)} onDone={() => {
        setEditing(false)
        void refresh(false)
      }} />}
    </>
  )
}
export default function OsdPage() {
  const vehicle = useSelectedKey()
  return vehicle === undefined ? <p className="t2">Connect to the vehicle to set up its OSD.</p> : <Osd key={vehicle} vehicle={vehicle} />
}
