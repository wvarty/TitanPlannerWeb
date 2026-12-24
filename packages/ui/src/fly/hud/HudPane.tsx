import { useEffect, useMemo, useRef, useState } from 'react'
import { fieldInfo, itemList } from '@tpn/core/state/field-info.ts'
import { unitMultiplier } from '@tpn/core/util/units.ts'
import { Checkbox, Dialog, Field, Menu, prompt, type MenuEntry } from '../../components/index.ts'
import { defaultHudOptions, Hud, type HudOptions, type HudStyle, type HudTextSize } from '../../hud/index.ts'
import { BROWN } from '../../hud/look.ts'
import { snipes } from '../../hud/snipes/index.ts'
import { targetShown } from '../../hud/titan/rules.ts'
import { useLook } from '../../theme/theme.ts'
import { desktop, fastRef, useAllFields, useLinks, useParams, useSelectedKey, useSelectedVehicle, useSetting, useSettingsFrom, useUnits, writeSetting } from '../../stores/index.ts'
import { HudBackground, useHudVideo } from '../../video/HudBackground.tsx'
import { OVERLAY } from '../../video/store.ts'
import { pluginMenu, usePluginHud } from '../../plugins/parts.tsx'
import { GpsDetails } from '../../shell/Gps.tsx'
import { showWindow } from '../../windows/WindowHost.tsx'
import { hudData, itemText } from './data.ts'

const ITEM = 'hud1_useritem_'
const STYLE = 'HUD_Style', TEXT = 'HUD_TitanTextSize', ALT = 'groundColorToolStripMenuItem'
/** TP's two, with Snipes between them: the HUD this had before, kept by the maintainer */
const styles: { id: HudStyle; label: string }[] = [{ id: 'titan', label: 'Titan' }, { id: 'snipes', label: 'Snipes' }, { id: 'legacy', label: 'Legacy' }]
/** Snipes' own: its grid on the ground, on until turned off, and its cross-track error and turn rate marks, off until asked for */
const MESH = 'HUD_GroundMesh', TRACK = 'HUD_CrossTrack'
const untracked: HudOptions['hide'] = new Set(['xtrack'])
const textSizes: { id: HudTextSize; label: string }[] = [{ id: 'large', label: 'Large' }, { id: 'medium', label: 'Medium' }, { id: 'small', label: 'Small' }]
/** A number that changes each time the vehicle's fast state does, at most once a frame. */
function useFast(key: string | undefined) {
  const [now, setNow] = useState(() => (key === undefined ? undefined : fastRef(key).current))
  useEffect(() => {
    if (key === undefined) return
    let frame = requestAnimationFrame(function look() {
      frame = requestAnimationFrame(look)
      setNow(fastRef(key).current)
    })
    return () => { cancelAnimationFrame(frame) }
  }, [key])
  return key === undefined ? undefined : now
}

/** What the HUD shows now, with the settings that go into it. `clear`: without the horizon, for over a picture. */
export function useHud(clear = false) {
  const vehicle = useSelectedVehicle()
  const link = useLinks((s) => (vehicle ? s.links[vehicle.linkId] : undefined))
  const connected = link?.state === 'open' || link?.state === 'playback'
  // TP keeps the state of a vehicle whose port closed, and its HUD goes on drawing it (CurrentState.connected false)
  const lost = link?.state === 'closed'
  const state = useAllFields()
  const params = useParams()
  const units = useUnits()
  const fast = useFast(vehicle?.key)
  const aspect = useAspect()
  const items = useSettingsFrom(ITEM)
  const [warnVolts] = useSetting('speechbatteryvolt', 0)
  const [warnPercent] = useSetting('speechbatterypercent', 0)
  const [cellCount] = useSetting('HUD_batterycellcount', 4)
  const [showCells] = useSetting('HUD_showbatterycell', false)
  const [brown] = useSetting(ALT, false)
  const [mesh] = useSetting(MESH, true)
  const [track] = useSetting(TRACK, false)
  const hud = useLook((s) => s.hud)
  const [styleName] = useSetting(STYLE, 'Titan')
  const [textName] = useSetting(TEXT, 'Medium')
  const [color] = useSetting('hudcolor', '')

  // ARMED shows for 8 s from when this window saw it arm
  const armed = state['armed'] === true
  const armedAt = useRef<number>(undefined)
  const wasArmed = useRef(armed)
  if (wasArmed.current !== armed) {
    wasArmed.current = armed
    armedAt.current = armed ? Date.now() : undefined
  }

  const chosen = useMemo(() => Object.entries(items).map(([k, label]) => ({ name: k.slice(ITEM.length), label })), [items])
  const data = useMemo(() => hudData(state, fast, params, units, {
    warnVolts, warnPercent, cells: showCells ? cellCount : 0, plane: vehicle?.firmware === 'ArduPlane',
    items: chosen.map(({ name, label }) => ({ name, label, value: itemText(name, state[name], unitMultiplier(units, fieldInfo[name]?.unit ?? '')) })),
  }, connected || lost, armedAt.current), [state, fast, params, units, warnVolts, warnPercent, showCells, cellCount, vehicle?.firmware, chosen, connected, lost])
  // gone about at the target, and back only clear of it
  const target = useRef(true)
  target.current = targetShown(target.current, data.wpDist / units.dist.multiplier, data.wpRadius)
  const atTarget = !target.current
  const shown = useMemo(() => (lost || atTarget ? { ...data, lost, atTarget } : data), [data, lost, atTarget])
  const style = styles.find((s) => s.label === styleName)?.id ?? 'titan'
  const options = useMemo<HudOptions>(() => ({
    ...defaultHudOptions, style, textSize: textSizes.find((s) => s.label === textName)?.id ?? 'medium', ...(clear && { background: 'none' as const }),
    // Snipes is an instrument of its own colors, white unless another is chosen, on brown ground: Alt Ground Color is its green
    ...(style === 'snipes'
      ? { color: color || '#fff', sky: snipes.sky, ground: brown ? snipes.green : snipes.brown, mesh, ...(!track && { hide: untracked }) }
      : { color: color || hud.text, target: hud.target, sky: hud.sky, ground: brown ? BROWN : hud.ground }),
  }), [style, textName, brown, mesh, track, color, clear, hud])
  return { data: shown, options, aspect, showCells, brown, mesh, track }
}

/** The HUD of the selected vehicle with TP's right-click menu; a double click opens it in a window of its own. `onSwap` is left out where there is no map to swap it with. `overlay`: the marks alone, over the 3D map. */
export function HudPane({ onSwap, popOut = false, overlay = false }: { onSwap?: () => void; popOut?: boolean; overlay?: boolean }) {
  const video = useHudVideo() && !overlay
  const { data, options, aspect, showCells, brown, mesh, track } = useHud(overlay || video)
  const [marks] = useSetting(OVERLAY, true)
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const [picking, setPicking] = useState(false)
  const [gps, setGps] = useState<Element>()
  const vehicle = useSelectedKey()

  const plugins = usePluginHud(options)

  if (overlay) return <Hud data={data} options={plugins.options} onPaint={plugins.onPaint} />

  // TP's, in its order: contextMenuStripHud
  const entries: MenuEntry[] = [
    { label: 'HUD Style', items: styles.map((s) => ({ label: s.label, checked: options.style === s.id, onSelect: () => writeSetting(STYLE, s.label) })) },
    ...(options.style === 'titan' ? [{ label: 'Font Size', items: textSizes.map((s) => ({ label: s.label, checked: options.textSize === s.id, onSelect: () => writeSetting(TEXT, s.label) })) }] : []),
    { label: 'Aspect Ratio', items: aspects.map((a) => ({ label: a.label, checked: aspect === a.id, onSelect: () => setAspect(a.id) })) },
    { label: 'User Items', onSelect: () => setPicking(true) },
    ...(onSwap ? [{ label: 'Swap With Map', onSelect: onSwap }] : []),
    { label: 'Alt Ground Color', checked: brown, onSelect: () => writeSetting(ALT, !brown) },
    ...(options.style === 'snipes' ? [
      { label: '3D Ground Mesh', checked: mesh, onSelect: () => writeSetting(MESH, !mesh) },
      { label: 'Cross-Track and Turn Rate', checked: track, onSelect: () => writeSetting(TRACK, !track) },
    ] : []),
    { label: 'Battery Cell Voltage', checked: showCells, onSelect: () => { void toggleCells(showCells) } },
    ...pluginMenu('hudMenu'),
  ]
  return (
    <>
      <HudBackground free={aspect === 'free'} />
      <Hud data={data} options={plugins.options} onPaint={plugins.onPaint} hidden={video && !marks}
        onZone={(zone, at) => {
          if (plugins.onZone(zone)) return
          // Snipes' GPS marks say what each receiver has
          if (zone === 'gps1' || zone === 'gps2') setGps(at)
          else showWindow(zone === 'vibe' ? 'vibration' : zone)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY })
        }}
        {...(!popOut && { onDoubleClick: popOutHud })} />
      {menu && <Menu entries={entries} anchor={menu} label="HUD" onClose={() => setMenu(undefined)} />}
      {gps && vehicle !== undefined && <GpsDetails vehicle={vehicle} anchor={gps} inject={!popOut} onClose={() => setGps(undefined)} />}
      {picking && <UserItems onClose={() => setPicking(false)} />}
    </>
  )
}

const popOutHud = () => void desktop.call('window.popOut', { view: 'hud', title: 'HUD', width: 640, height: 400 }).catch(console.error)

export type Aspect = '4:3' | '16:9' | 'free'
const aspects: { id: Aspect; label: string }[] = [{ id: '4:3', label: '4:3' }, { id: '16:9', label: '16:9' }, { id: 'free', label: 'Freeform' }]
const aspectOf = (wide: boolean, free: boolean): Aspect => (free ? 'free' : wide ? '16:9' : '4:3')
/** TP starts at 4:3. A new install of this planner starts freeform, sized at 16:9 of its side until the bar is moved (the maintainer's layout). */
export function useAspect(): Aspect {
  const [wide] = useSetting('HUD_SixteenXNine', true)
  const [free] = useSetting('HUD_Freeform', true)
  return aspectOf(wide, free)
}
function setAspect(a: Aspect): void {
  if (a !== 'free') writeSetting('HUD_SixteenXNine', a === '16:9')
  writeSetting('HUD_Freeform', a === 'free')
}

async function toggleCells(shown: boolean): Promise<void> {
  if (shown) return writeSetting('HUD_showbatterycell', false)
  const text = await prompt({
    title: 'Battery Cell Count', label: 'Cell Count', value: '4', action: 'Show Cell Voltage',
    check: (t) => (/^\s*[1-9]\d?\s*$/.test(t) ? undefined : 'This must be a number of cells'),
  })
  if (text === null) return
  writeSetting('HUD_batterycellcount', Number(text))
  writeSetting('HUD_showbatterycell', true)
}

/** TP's User Items: any value of the vehicle's state on the HUD, with a text before it. */
function UserItems({ onClose }: { onClose(): void }) {
  const chosen = useSettingsFrom(ITEM)
  const [search, setSearch] = useState('')
  const names = useMemo(() => itemList(true), [])
  const wanted = search.trim().toLowerCase()
  const shown = names.filter((n) => !wanted || n.toLowerCase().includes(wanted) || (fieldInfo[n]?.text ?? '').toLowerCase().includes(wanted))
  const toggle = async (name: string, on: boolean) => {
    if (!on) return writeSetting(ITEM + name, null)
    const label = await prompt({ title: 'Hud Header', label: 'Please enter your item prefix', value: `${name}: `, action: 'Add' })
    if (label !== null) writeSetting(ITEM + name, label)
  }
  return (
    <Dialog title="User Items" subtitle="Shown on the HUD" width={640} onClose={onClose}>
      <div className="col g10">
        <Field value={search} onChange={setSearch} icon="search" placeholder="Search values" clearable autoFocus aria-label="Search values" />
        <div className="scroll" style={{ height: 380, display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: '4px 12px', alignContent: 'start' }}>
          {shown.map((n) => <Checkbox key={n} checked={ITEM + n in chosen} onChange={(on) => { void toggle(n, on) }}>{n}</Checkbox>)}
        </div>
      </div>
    </Dialog>
  )
}
export const HudPopOut = () => <HudPane popOut />
