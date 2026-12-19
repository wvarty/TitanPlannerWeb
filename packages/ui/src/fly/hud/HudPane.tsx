import { useEffect, useMemo, useRef, useState } from 'react'
import { fieldInfo, itemList } from '@tpn/core/state/field-info.ts'
import { unitMultiplier } from '@tpn/core/util/units.ts'
import { Checkbox, Dialog, Field, Menu, prompt, type MenuEntry } from '../../components/index.ts'
import { defaultHudOptions, Hud, type HudOptions } from '../../hud/index.ts'
import { desktop, fastRef, useAllFields, useLinks, useParams, useSelectedKey, useSelectedVehicle, useSetting, useSettingsFrom, useUnits, writeSetting } from '../../stores/index.ts'
import { HudBackground, useHudVideo } from '../../video/HudBackground.tsx'
import { OVERLAY } from '../../video/store.ts'
import { pluginMenu, usePluginHud } from '../../plugins/parts.tsx'
import { GpsDetails } from '../../shell/Gps.tsx'
import { showWindow } from '../../windows/WindowHost.tsx'
import { hudData, itemText } from './data.ts'

const ITEM = 'hud1_useritem_'
/** ours: TP has no switch for the grid on the ground */
const MESH = 'HUD_GroundMesh'
/** the cross-track error and turn rate marks: off until asked for, where TP has them on */
const TRACK = 'HUD_CrossTrack'
const untracked: HudOptions['hide'] = new Set(['xtrack'])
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
  const [brown] = useSetting('groundColorToolStripMenuItem', true)
  const [mesh] = useSetting(MESH, true)
  const [track] = useSetting(TRACK, false)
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
    warnVolts, warnPercent, cells: showCells ? cellCount : 0,
    items: chosen.map(({ name, label }) => ({ label, value: itemText(name, state[name], unitMultiplier(units, fieldInfo[name]?.unit ?? '')) })),
  }, connected || lost, armedAt.current), [state, fast, params, units, warnVolts, warnPercent, showCells, cellCount, chosen, connected, lost])
  const shown = useMemo(() => (lost ? { ...data, lost } : data), [data, lost])
  const options = useMemo<HudOptions>(() => ({ ...defaultHudOptions, ground: brown ? 'brown' : 'green', mesh, ...(!track && { hide: untracked }), ...(color && { color }), ...(clear && { background: 'none' as const }) }), [brown, mesh, track, color, clear])
  return { data: shown, options, aspect, brown, mesh, track, showCells }
}

/** The HUD of the selected vehicle with TP's right-click menu. `onSwap` is left out where there is no map to swap it with. `overlay`: the marks alone, over the 3D map. */
export function HudPane({ onSwap, popOut = false, overlay = false }: { onSwap?: () => void; popOut?: boolean; overlay?: boolean }) {
  const video = useHudVideo() && !overlay
  const { data, options, aspect, brown, mesh, track, showCells } = useHud(overlay || video)
  const [marks] = useSetting(OVERLAY, true)
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  const [picking, setPicking] = useState(false)
  const [gps, setGps] = useState<Element>()
  const vehicle = useSelectedKey()

  const plugins = usePluginHud(options)

  if (overlay) return <Hud data={data} options={plugins.options} onPaint={plugins.onPaint} />

  const entries: MenuEntry[] = [
    { label: 'Aspect Ratio', items: aspects.map((a) => ({ label: a.label, checked: aspect === a.id, onSelect: () => setAspect(a.id) })) },
    { label: 'User Items', onSelect: () => setPicking(true) },
    ...(onSwap ? [{ label: 'Swap With Map', onSelect: onSwap }] : []),
    { label: 'Alt Ground Color', checked: brown, onSelect: () => writeSetting('groundColorToolStripMenuItem', !brown) },
    { label: '3D Ground Mesh', checked: mesh, onSelect: () => writeSetting(MESH, !mesh) },
    { label: 'Cross-Track and Turn Rate', checked: track, onSelect: () => writeSetting(TRACK, !track) },
    { label: 'Battery Cell Voltage', checked: showCells, onSelect: () => { void toggleCells(showCells) } },
    ...pluginMenu('hudMenu'),
    ...(popOut ? [] : ['divider' as const, { label: 'Pop Out', icon: 'pop' as const, end: 'Double-click', onSelect: popOutHud }]),
  ]
  return (
    <>
      <HudBackground free={aspect === 'free'} />
      <Hud data={data} options={plugins.options} onPaint={plugins.onPaint} hidden={video && !marks}
        onZone={(zone, at) => {
          if (plugins.onZone(zone)) return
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
