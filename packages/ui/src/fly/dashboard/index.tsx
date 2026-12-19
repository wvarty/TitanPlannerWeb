import './dashboard.css'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Menu, prompt, type MenuEntry } from '../../components/index.ts'
import { desktop, useLinks, useSelectedVehicle, useSetting, useSettingsFrom, useUnits, writeSetting } from '../../stores/index.ts'
import { slideFrom } from '../../theme/motion.ts'
import { EditItem } from './EditItem.tsx'
import {
  beside, columnsIn, defaults, defaultTile, MOST, readDashboard, resize, setTile, swap, writeDashboard, type Dashboard as Layout,
} from './layout.ts'
import { EmptyTile, TileView, type TileActions } from './TileView.tsx'

/** Whether a vehicle's data is coming: its link is open, or a log is playing. TP HasVehicleData. */
function useLive(): boolean {
  const link = useSelectedVehicle()?.linkId
  const state = useLinks((s) => (link === undefined ? undefined : s.links[link]?.state))
  return state === 'open' || state === 'playback'
}
/** TP's display view, a JSON text, can lock the dashboard. */
function isLocked(view: string): boolean {
  try {
    return (JSON.parse(view) as { lockQuickView?: unknown } | null)?.lockQuickView === true
  } catch {
    return false
  }
}
const count = (text: string) => (/^\d+$/.test(text.trim()) && Number(text) >= 1 && Number(text) <= MOST ? undefined : `A whole number from 1 to ${MOST}`)

/** TP's "Quick" tab: a grid of values, each one the user's choice. */
export default function Dashboard() {
  const settings = useSettingsFrom('dashboard')
  const customSettings = useSettingsFrom('customfield')
  // TP has the names in capitals, since a NAMED_VALUE_FLOAT is looked up that way
  const customNames = useMemo(() => new Map(Object.entries(customSettings).map(([k, v]) => [k, v.toUpperCase()])), [customSettings])
  const units = useUnits()
  const live = useLive()
  const locked = isLocked(useSetting('displayview', '')[0])
  const layout = useMemo(() => readDashboard(settings), [settings])
  const [editing, setEditing] = useState<number>()
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; tile: number }>()
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const size = new ResizeObserver(() => setWidth(el.clientWidth))
    size.observe(el)
    return () => size.disconnect()
  }, [])

  const save = (next: Layout) => {
    for (const [k, v] of Object.entries(writeDashboard(next, settings, units))) writeSetting(k, v)
  }
  // two tiles that change places are seen to do so
  const swapped = useRef<[number, number]>(undefined)
  const change = (l: Layout, from: number, to: number) => {
    swapped.current = [from, to]
    now.current.save(swap(l, from, to))
  }
  useLayoutEffect(() => {
    const [a, b] = (swapped.current ?? []).map((i) => box.current?.children[i])
    swapped.current = undefined
    if (!a || !b) return
    const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()]
    slideFrom(a, rb)
    slideFrom(b, ra)
  }, [layout])
  const now = useRef({ layout, save, change })
  useEffect(() => {
    now.current = { layout, save, change }
  })
  const actions = useMemo<TileActions>(() => ({
    edit: setEditing,
    setUnit(at, unit) {
      const { layout: l, save: keep } = now.current
      const tile = l.tiles[at]
      if (tile) keep(setTile(l, at, { ...tile, unit }))
    },
    menu(e: MouseEvent, tile) {
      e.preventDefault()
      e.stopPropagation()
      setMenu({ at: { x: e.clientX, y: e.clientY }, tile })
    },
    drop(from, to) {
      const { layout: l, change: go } = now.current
      if (from !== to && from >= 0 && from < l.tiles.length) go(l, from, to)
    },
  }), [])

  const setViewCount = async () => {
    const cols = await prompt({ title: 'Columns', label: 'Enter number of columns to have.', value: String(layout.cols), check: count })
    if (cols === null) return
    const rows = await prompt({ title: 'Rows', label: 'Enter number of rows to have.', value: String(layout.rows), check: count })
    if (rows !== null) now.current.save(resize(now.current.layout, Number(cols), Number(rows)))
  }
  const entries = (at: number): MenuEntry[] => {
    const tile = layout.tiles[at]
    const move = (label: string, dCol: number, dRow: number): MenuEntry => {
      const to = beside(layout, at, dCol, dRow)
      return { label, disabled: locked || to === undefined, onSelect: () => to !== undefined && change(layout, at, to) }
    }
    return [
      { label: 'Edit', end: 'Double-click', disabled: locked, onSelect: () => setEditing(at) },
      { label: tile?.gauge ? 'Show as Number' : 'Show as Gauge', disabled: locked || !tile, onSelect: () => tile && save(setTile(layout, at, { ...tile, gauge: !tile.gauge })) },
      { label: 'Set View Count', onSelect: () => void setViewCount() },
      { label: 'Pop Out', onSelect: () => void desktop.call('window.popOut', { view: 'fly:tabQuick', title: 'Dashboard', width: 300, height: 450 }).catch(console.error) },
      'divider',
      move('Move Left', -1, 0), move('Move Right', 1, 0), move('Move Up', 0, -1), move('Move Down', 0, 1),
      'divider',
      { label: 'Reset', disabled: locked, onSelect: () => save(setTile(layout, at, defaultTile(layout, at))) },
      { label: 'Reset All', disabled: locked, onSelect: () => save(defaults) },
    ]
  }
  const shared = { units, customNames, live, locked, actions }
  return (
    <div className="dash" ref={box} style={{ gridTemplateColumns: `repeat(${columnsIn(width, layout.cols)},minmax(0,1fr))` }}>
      {layout.tiles.map((tile, at) => (tile ? <TileView key={at} at={at} tile={tile} {...shared} /> : <EmptyTile key={at} at={at} {...shared} />))}
      {menu && <Menu entries={entries(menu.tile)} anchor={menu.at} label="Dashboard" onClose={() => setMenu(undefined)} />}
      {editing !== undefined && (
        <EditItem
          tile={layout.tiles[editing] ?? defaultTile(layout, editing)} units={units} customNames={customNames}
          onDone={(tile) => {
            if (tile) save(setTile(layout, editing, tile))
            setEditing(undefined)
          }}
        />
      )}
    </div>
  )
}
