import './dashboard.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { colorFor, insertTile, moveTile, removeTile, replaceTile, resetTiles, tileOf, writeTiles, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { cx, Menu, type Anchor, type MenuEntry } from '../../components/index.ts'
import { useTouch } from '../../stores/form.ts'
import { desktop, useLinks, useSelectedVehicle, useSetting, useSettingsFrom, useUnits, writeSetting } from '../../stores/index.ts'
import { arrange, BESIDE, roomFor, measure, nearest, widthOf } from './arrange.ts'
import { EditTile } from './EditTile.tsx'
import { useKeptTiles } from './kept.ts'
import { useLook } from '../../theme/theme.ts'
import { token, useAmount } from '../../theme/tokens.ts'
import { useTheme } from './look.ts'
import { isMenuKey, openMenu } from './menu-key.ts'
import { Tile } from './Tile.tsx'
import { ValueList } from './ValueList.tsx'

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
/** Until the app's font is there, the texts are measured in another one. */
const onFont = (changed: () => void) => {
  document.fonts.addEventListener('loadingdone', changed)
  return () => document.fonts.removeEventListener('loadingdone', changed)
}
const hasFont = () => [getComputedStyle(document.body).fontFamily, token('font.figures')].map((f) => document.fonts.check(`600 12px ${f}`)).join()
/** In a window of its own there is nothing to undock it to. */
const undocked = new URLSearchParams(location.search).has('view')
/** how far a tile is taken before it is dragged */
const DRAG = 5

/** Its place in the page is its value's, so that a tile that is moved stays the same one. */
function keysOf(tiles: readonly DashboardTile[]): string[] {
  const seen = new Map<string, number>()
  return tiles.map(({ value }) => {
    const n = seen.get(value) ?? 0
    seen.set(value, n + 1)
    return `${value}#${n}`
  })
}

/** TP Controls/Dashboard.cs: tiles that fill the room, each as near twice as wide as high as their count allows, or in the theme's columns. */
export default function Dashboard() {
  const { tiles: saved, setting, joined } = useKeptTiles(), touch = useTouch()
  const customSettings = useSettingsFrom('customfield')
  // TP has the names in capitals, since a NAMED_VALUE_FLOAT is looked up that way
  const customNames = useMemo(() => new Map(Object.entries(customSettings).map(([k, v]) => [k, v.toUpperCase()])), [customSettings])
  const units = useUnits(), planner = useMemo(() => plannerUnits(units), [units]), theme = useTheme(), live = useLive()
  const locked = isLocked(useSetting('displayview', '')[0])
  const save = (next: readonly DashboardTile[]) => writeSetting(setting, writeTiles(next))

  // the tile as it is being edited, in place of the kept one
  const [editing, setEditing] = useState<{ at: number; tile: DashboardTile }>()
  const edited = editing && saved[editing.at] ? editing : undefined
  const tiles = useMemo(() => (edited ? replaceTile(saved, edited.at, edited.tile) : saved), [saved, edited])
  const latest = useRef(editing)
  useEffect(() => { latest.current = editing })
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; tile: number }>()
  const [adding, setAdding] = useState<{ at: number; anchor: Anchor }>()

  const box = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    read()
    const size = new ResizeObserver(read)
    size.observe(el)
    return () => size.disconnect()
  }, [])
  const font = useSyncExternalStore(onFont, hasFont), layout = useLook((s) => s.tile)
  const pad = useAmount('dashboard.padding'), gap = useAmount('dashboard.gap'), largest = useAmount('dashboard.numberMax'), { columns } = layout, room = useMemo(() => ({ pad, gap, columns }), [pad, gap, columns])
  const its = useMemo(() => (touch ? roomFor(tiles.length, width, height, room) : { height, room }), [touch, tiles.length, width, height, room]), over = its.height > height
  const cells = useMemo(() => arrange(tiles.length, width, its.height, its.room), [tiles.length, width, its])
  const sizes = useMemo(() => (void font, measure(cells, widthOf, { most: largest, low: touch, ...(layout.trend === 'beside' && { trend: BESIDE.width }) })), [cells, font, theme, largest, layout.trend, touch])

  // the tile dragged, and the place it would go to: those between move up
  const [drag, setDrag] = useState<{ from: number; to: number }>()
  const [settling, setSettling] = useState(false)
  const order = useMemo(() => { const all = tiles.map((_, i) => i); return drag ? moveTile(all, drag.from, drag.to) : all }, [tiles, drag])
  const lifted = useRef({ x: 0, y: 0 })
  const lift = () => { const el = box.current?.querySelector<HTMLElement>('.lifted'); if (el) el.style.translate = `${lifted.current.x}px ${lifted.current.y}px` }
  useLayoutEffect(lift)
  useEffect(() => {
    if (!settling) return
    const t = setTimeout(() => setSettling(false), 250)
    return () => clearTimeout(t)
  }, [settling])
  const tileAt = (e: { target: EventTarget }) => { const el = (e.target as Element).closest<HTMLElement>('[data-at]'); return el && box.current?.contains(el) ? Number(el.dataset['at']) : -1 }
  const press = (e: PointerEvent) => {
    const from = tileAt(e), el = box.current
    if (e.button !== 0 || locked || from < 0 || !el) return
    const { left, top: edge } = el.getBoundingClientRect(), top = edge - el.scrollTop, cell = cells[from]!, start = { x: e.clientX, y: e.clientY }, grab = { x: e.clientX - left - cell.left, y: e.clientY - top - cell.top }
    let to = -1
    const move = (m: globalThis.PointerEvent) => {
      if (to < 0 && Math.abs(m.clientX - start.x) <= DRAG && Math.abs(m.clientY - start.y) <= DRAG) return
      // up or down is scrolling
      if (to < 0 && over && e.pointerType === 'touch' && Math.abs(m.clientY - start.y) > Math.abs(m.clientX - start.x)) return end(false)
      lifted.current = { x: m.clientX - left - grab.x, y: m.clientY - top - grab.y }
      const place = nearest(cells, m.clientX - left, m.clientY - top)
      if (place === to) return lift()
      to = place
      setDrag({ from, to })
    }
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
      if (to < 0) return
      setDrag(undefined)
      setSettling(true)
      if (drop && to !== from) save(moveTile(saved, from, to))
    }
    const up = () => end(true), cancel = () => end(false)
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== 'Escape' || to < 0) return
      k.preventDefault()
      k.stopPropagation()
      end(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
  }

  const pickUnit = useRef<(at: number, unit: string) => void>(() => undefined)
  useEffect(() => { pickUnit.current = (at, unit) => { const tile = saved[at]; if (tile) save(replaceTile(saved, at, { ...tile, unit })) } })
  // the same one each time: a tile renders for its own value alone
  const setUnit = useCallback((at: number, unit: string) => { pickUnit.current(at, unit) }, [])
  const edit = (at: number) => { const tile = tiles[at]; if (tile && !locked) setEditing({ at, tile }) }
  const cellOn = (at: number): Anchor => box.current?.querySelector(`[data-at="${at}"]`) ?? box.current!
  const keys = (e: KeyboardEvent) => {
    const at = (e.target as HTMLElement).matches('.tile') ? tileAt(e) : -1
    if (at < 0) return
    const by = e.altKey && !locked ? { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key] : undefined
    if (isMenuKey(e)) openMenu(e.target as HTMLElement)
    else if (e.key === 'Enter') edit(at)
    else if (by !== undefined) { if (tiles[at + by]) save(moveTile(saved, at, at + by)) } else return
    e.preventDefault()
  }
  const entries = (at: number, point: Anchor): MenuEntry[] => {
    const parts: MenuEntry[][] = [
      at >= 0 && !locked ? [{ label: 'Edit Tile...', onSelect: () => edit(at) }, { label: 'Remove Tile', onSelect: () => save(removeTile(saved, at)) }] : [],
      locked ? [] : [{ label: 'Add Tile...', onSelect: () => setAdding(at >= 0 ? { at: at + 1, anchor: cellOn(at) } : { at: tiles.length, anchor: point }) }],
      [
        ...(undocked ? [] : [{ label: 'Undock', onSelect: () => void desktop.call('window.popOut', { view: 'fly:tabQuick', title: 'Dashboard', width: 300, height: 450 }).catch(console.error) }]),
        ...(locked ? [] : [{ label: 'Reset', onSelect: () => (joined ? writeSetting(setting, null) : save(resetTiles(useLook.getState().resetColors))) }]),
      ],
    ]
    return parts.filter((p) => p.length > 0).flatMap((p, i): MenuEntry[] => (i ? ['divider', ...p] : p))
  }
  const names = keysOf(tiles), place = drag && cells[order.indexOf(drag.from)]
  return (
    <div
      data-part="dashboard" className={cx('dash', (drag || settling) && 'sorting', over && 'over')} ref={box} onPointerDown={press} onKeyDown={keys}
      onContextMenu={(e: MouseEvent) => {
        e.preventDefault()
        const tile = tileAt(e), point = { x: e.clientX, y: e.clientY }
        if (entries(tile, point).length > 0) setMenu({ at: point, tile })
      }}
      onDoubleClick={(e) => {
        // the events of a window opened from it come up through here as well
        if (locked || !box.current?.contains(e.target as Node) || (e.target as Element).closest('button.unit')) return
        const at = tileAt(e)
        if (at >= 0) edit(at)
        else if (tiles.length > 0) setAdding({ at: tiles.length, anchor: { x: e.clientX, y: e.clientY } })
      }}
    >
      {width > 0 && tiles.map((tile, at) => {
        const c = cells[order.indexOf(at)]!
        return <Tile key={names[at]} at={at} tile={tile} left={c.left} top={c.top} width={c.right - c.left} height={c.bottom - c.top} {...{ sizes, theme, layout, planner, customNames, live, locked }} lifted={drag?.from === at} onUnit={setUnit} />
      })}
      {place && <i className="space" style={{ translate: `${place.left}px ${place.top}px`, width: place.right - place.left, height: place.bottom - place.top }} />}
      {tiles.length === 0 && !locked && <button type="button" className="add" onClick={(e) => setAdding({ at: 0, anchor: e.currentTarget })}>+ Add Tile</button>}
      {menu && <Menu entries={entries(menu.tile, menu.at)} anchor={menu.at} label="Dashboard" onClose={() => setMenu(undefined)} />}
      {adding && (
        <ValueList
          anchor={adding.anchor} customNames={customNames} planner={planner} onClose={() => setAdding(undefined)}
          onPick={(value) => {
            setAdding(undefined)
            save(insertTile(saved, adding.at, tileOf(value, { color: colorFor(value, saved) })))
          }}
        />
      )}
      {edited && (
        <EditTile
          tile={edited.tile} bars={layout.range === 'bar'} planner={planner} customNames={customNames} onChange={(tile) => setEditing({ at: edited.at, tile })} onCancel={() => setEditing(undefined)}
          onRemove={() => {
            setEditing(undefined)
            save(removeTile(saved, edited.at))
          }}
          onDone={() => {
            // with what the field being left has just given it
            const { at, tile } = latest.current ?? edited
            save(replaceTile(saved, at, { ...tile, label: tile.label.trim() }))
            setEditing(undefined)
          }}
        />
      )}
    </div>
  )
}
