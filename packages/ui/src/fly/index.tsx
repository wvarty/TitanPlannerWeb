import './fly.css'
import { Activity, Suspense, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { Menu, Splitter, Tabs, type MenuEntry } from '../components/index.ts'
import { useArrive } from '../theme/motion.ts'
import { preload } from '../components/lazy.ts'
import { ErrorBoundary } from '../shell/ErrorBoundary.tsx'
import { usePage } from '../shell/navigation.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { useDisplay } from '../stores/display.ts'
import { desktop, useSetting, writeSetting } from '../stores/index.ts'
import { HudPane, useAspect } from './hud/HudPane.tsx'
import { FlyMap } from './map/FlyMap.tsx'
import { pluginTab, tabId } from '../plugins/parts.tsx'
import { useAdded } from '../plugins/store.ts'
import { arranged, keep as keepTabs, keys, NEVER } from './open-tab.ts'
import type { Sides } from './tab-arrangement.ts'
import { flyTabs, isDisplayed, mapOpenDefault } from './tabs.tsx'

const own = new Map(flyTabs.map((t) => [t.id, t]))
// the maintainer's layout: a little under half the width for the HUD side, and a freeform HUD that starts at 16:9 of it
const leftWidth = ({ width }: { width: number }) => width * 0.475
const hudHeight = ({ width }: { width: number }) => (width * 9) / 16
/** The tabs under the HUD keep this much of the height. TP FlightData.cs LeastHudTabsShare. */
const LEAST_TABS = 0.15, BAR = 6
const mostHudHeight = ({ height }: { height: number }) => height * (1 - LEAST_TABS) - BAR
/** How wide the HUD's side gets before its HUD, as tall as its shape makes it, takes the tabs' height; freeform it is twice as wide as tall at most. */
const mostHudWidth = (shape: number) => (box: { width: number; height: number }) => mostHudHeight(box) * shape
const shapes = { '4:3': 4 / 3, '16:9': 16 / 9, free: 2 } as const
const byId = { get: (id: string) => own.get(id) ?? pluginTab(id) }
// a plugin's tab is drawn by the main window alone
const popOut = (id: string) => void (own.has(id) && desktop.call('window.popOut', { view: `fly:${id}`, title: byId.get(id)!.label, width: 620, height: 520 }).catch(console.error))

export default function Fly() {
  const [hudList] = useSetting(keys.hud, NEVER)
  const [mapList] = useSetting(keys.map, NEVER)
  const [removedList] = useSetting(keys.removed, NEVER)
  const [mapOpen, setMapOpen] = useSetting(keys.open, mapOpenDefault)
  const [swapped, setSwapped] = useSetting('HudSwap', false)
  const [hudOpen, setHudOpen] = usePage<string>('fly', 'tabQuick')
  const display = useDisplay()
  const plugged = useAdded('tab')
  const names = useMemo(() => [...flyTabs.map((t) => t.id).filter((n) => isDisplayed(n, display)), ...plugged.map(tabId)], [display, plugged])
  const sides = useMemo(() => arranged(names, hudList, mapList, removedList), [names, hudList, mapList, removedList])
  const aspect = useAspect()
  useEffect(() => { preload(flyTabs.map((t) => t.View)) }, [])
  const open = sides.hud.includes(hudOpen) ? hudOpen : sides.hud[0]
  const under = sides.map.includes(mapOpen) ? mapOpen : undefined
  // what the pane under the map shows on its way out
  const [last, setLast] = useState(under)
  if (under !== undefined && under !== last) setLast(under)
  useTabKeys(sides.hud, setHudOpen)
  const openOn = (side: keyof Sides, id: string) => (side === 'hud' ? setHudOpen(id) : setMapOpen(id))

  const hud = <HudPane onSwap={() => setSwapped(!swapped)} />
  const map = <FlyMap />
  const tabs = (
    <div className="pn col grow">
      <Strip side="hud" names={names} sides={sides} value={open} onChange={setHudOpen} onOpen={openOn} label="Vehicle" />
      <Pages ids={sides.hud} open={open} />
    </div>
  )
  // at 4:3 and 16:9 the HUD's shape sets the split; freeform, or with the map in its place, the bar moves
  const left = swapped || aspect === 'free'
    ? <Splitter id="SubMainLeft" direction="down" initial={swapped ? 420 : hudHeight} min={160} minOther={120} most={swapped ? undefined : mostHudHeight} label="Size of the HUD">{[<div key="a" className="pn grow rel">{swapped ? map : hud}</div>, tabs]}</Splitter>
    : <div className="col g6 grow"><div className="pn rel" style={{ aspectRatio: aspect === '4:3' ? '4 / 3' : '16 / 9', flex: 'none' }}>{hud}</div>{tabs}</div>
  const top = <div className="pn grow rel">{swapped ? <div className={`letterbox ${aspect === 'free' ? 'free' : aspect === '4:3' ? 'narrow' : ''}`}><div>{hud}</div></div> : map}</div>
  return (
    <div className="body"><Splitter id="MainH" direction="across" initial={leftWidth} min={320} minOther={320} most={swapped ? undefined : mostHudWidth(shapes[aspect])} label="Size of the left side">
      {[left, (
        <div key="right" className={`col grow fly-right ${under === undefined ? '' : 'open'}`}>
          {/* the map stays the same one, and is pushed up */}
          <Splitter id="MapBottom" direction="down" sized="second" initial={250} min={80} minOther={160} open={under !== undefined} label="Size of the pane under the map">
            {[top, <div key="under" className="pn col grow fly-under"><Pages ids={sides.map} open={last} /></div>]}
          </Splitter>
          <Strip side="map" names={names} sides={sides} value={under} onChange={(id) => setMapOpen(id === under ? '' : id)} onOpen={openOn} label="Under the map" />
        </div>
      )]}
    </Splitter></div>
  )
}

function Strip({ side, names, sides, value, onChange, onOpen, label }: {
  side: keyof Sides; names: readonly string[]; sides: Sides; value: string | undefined; onChange(id: string): void
  /** opens a tab in either strip: one dragged to the other opens there, as TP's InsertTab(index, page, open: true) */
  onOpen(side: keyof Sides, id: string): void
  label: string
}) {
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; entries: MenuEntry[] }>()
  const keep = (next: Sides) => keepTabs(next, names)
  const other = side === 'hud' ? 'map' : 'hud'
  const mine = sides[side]
  const add = names.filter((n) => !sides.hud.includes(n) && !sides.map.includes(n)).map((n) => ({
    label: byId.get(n)!.label,
    onSelect: () => {
      keep({ ...sides, [side]: [...mine, n] })
      onChange(n)
    },
  }))
  const move = (id: string, by: number) => {
    const next = mine.filter((n) => n !== id)
    next.splice(mine.indexOf(id) + by, 0, id)
    keep({ ...sides, [side]: next })
  }
  // TP ThemedTabStrip.TabDropped and MoveTab: in this strip to its new place, or to the other's, opened there
  const drop = (id: string, strip: string, at: number) => {
    const to: keyof Sides = strip === 'map' ? 'map' : 'hud'
    if (to === side) {
      const from = mine.indexOf(id)
      const next = mine.filter((n) => n !== id)
      next.splice(at > from ? at - 1 : at, 0, id)
      keep({ ...sides, [side]: next })
      return
    }
    const there = [...sides[to]]
    there.splice(Math.min(at, there.length), 0, id)
    keep({ ...sides, [side]: mine.filter((n) => n !== id), [to]: there })
    onOpen(to, id)
  }
  const reset: MenuEntry = { label: 'Reset Tabs', onSelect: () => { for (const k of Object.values(keys)) writeSetting(k, null) } }
  const hint: MenuEntry = { label: 'Drag a tab to move it between the left and right strips', disabled: true }
  const show = (e: MouseEvent, entries: MenuEntry[]) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ at: { x: e.clientX, y: e.clientY }, entries })
  }
  return (
    <div onContextMenu={(e) => show(e, [reset, hint])}>
      <Tabs tabs={mine.map((id) => ({ id, label: byId.get(id)!.label }))} value={value} onChange={onChange} label={label} add={add} onTabDoubleClick={popOut}
        drag={{ group: 'fly', strip: side, onDrop: drop }}
        onTabContextMenu={(id, e) => show(e, [
          { label: 'Pop Out', icon: 'pop', disabled: !own.has(id), end: 'Double-click', onSelect: () => popOut(id) },
          { label: side === 'hud' ? 'Move Under the Map' : 'Move Under the HUD', onSelect: () => keep({ ...sides, [side]: mine.filter((n) => n !== id), [other]: [...sides[other], id] }) },
          { label: 'Move Left', disabled: mine[0] === id, onSelect: () => move(id, -1) },
          { label: 'Move Right', disabled: mine.at(-1) === id, onSelect: () => move(id, 1) },
          'divider',
          { label: 'Remove', onSelect: () => keep({ ...sides, [side]: mine.filter((n) => n !== id) }) },
          reset,
        ])} />
      {menu && <Menu entries={menu.entries} anchor={menu.at} label={label} onClose={() => setMenu(undefined)} />}
    </div>
  )
}

/** The open tab's page. One that was open keeps its state, and does nothing until it is open again. */
function Pages({ ids, open }: { ids: string[]; open: string | undefined }): ReactNode {
  const [seen, setSeen] = useState<readonly string[]>([])
  if (open !== undefined && !seen.includes(open)) setSeen([...seen, open])
  const arrive = useArrive(open, open === undefined ? 0 : ids.indexOf(open), 'x')
  return seen.filter((id) => ids.includes(id)).map((id) => {
    const { View, label } = byId.get(id)!
    return (
      <Activity key={id} mode={id === open ? 'visible' : 'hidden'}>
        <div className="page" ref={id === open ? arrive : undefined} role="tabpanel" aria-label={label}><ErrorBoundary name={label}><Suspense fallback={null}><View /></Suspense></ErrorBoundary></div>
      </Activity>
    )
  })
}

/** Ctrl+1 to Ctrl+0 open the first ten tabs. */
function useTabKeys(ids: string[], open: (id: string) => void): void {
  const go = (n: number) => { if (ids[n] !== undefined) open(ids[n]) }
  useShortcut('Ctrl+1', 'Open the 1st FLY tab', () => go(0))
  useShortcut('Ctrl+2', 'Open the 2nd FLY tab', () => go(1))
  useShortcut('Ctrl+3', 'Open the 3rd FLY tab', () => go(2))
  useShortcut('Ctrl+4', 'Open the 4th FLY tab', () => go(3))
  useShortcut('Ctrl+5', 'Open the 5th FLY tab', () => go(4))
  useShortcut('Ctrl+6', 'Open the 6th FLY tab', () => go(5))
  useShortcut('Ctrl+7', 'Open the 7th FLY tab', () => go(6))
  useShortcut('Ctrl+8', 'Open the 8th FLY tab', () => go(7))
  useShortcut('Ctrl+9', 'Open the 9th FLY tab', () => go(8))
  useShortcut('Ctrl+0', 'Open the 10th FLY tab', () => go(9))
}
