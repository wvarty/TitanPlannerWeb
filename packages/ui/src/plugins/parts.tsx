/** Where the plugins' additions show: tabs, pages, menus, the map and the HUD. */
import './plugins.css'
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { Control, HudPart, MapMenuItem, Marker, MenuItem } from '@tgcs/plugins'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { Button, Card, Checkbox, EmptyState, Field, Labeled, ProgressBar, Select, type MenuEntry } from '../components/index.ts'
import type { HudOptions } from '../hud/data.ts'
import { GeoLayer, MapMarker } from '../map/layers.tsx'
import type { Page } from '../shell/PagedScreen.tsx'
import { shortcutList } from '../shell/shortcut-list.ts'
import { useShortcut } from '../shell/shortcuts.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { added, askToPaint, paintPlugins, press, useAdded, type Contribution, type Held } from './store.ts'
import { slot } from '../theme/tokens.ts'

// ---- menus and the Actions tab

type HeldMenu = Held<MenuItem> | Held<MapMenuItem>
export const pluginMenu = (kind: 'mapMenu' | 'hudMenu', ...args: unknown[]): MenuEntry[] => {
  const list = added(kind)
  const entry = (c: Contribution, m: HeldMenu): MenuEntry => ({
    label: m.label, ...(m.checked !== undefined && { checked: m.checked }), ...(m.items ? { items: m.items.map((i) => entry(c, i)) } : { onSelect: () => press(c, m.onSelect, ...args) }),
  })
  return list.length ? ['divider', ...list.map((c) => entry(c, c.value as HeldMenu))] : []
}
export const pressAction = (c: Contribution): void => press(c, (c.value as { onSelect: Callback }).onSelect)

type HeldShortcut = { keys: string; description: string; onSelect: Callback }
function One({ c }: { c: Contribution }) {
  const { keys, description, onSelect } = c.value as HeldShortcut
  useShortcut(keys, description, () => press(c, onSelect))
  return null
}
/** The plugins' keys; one the app has itself stays the app's. */
export function PluginShortcuts(): ReactNode {
  useShortcut('Ctrl+P', 'Open the plugin manager', () => showWindow('plugins'))
  return useAdded('shortcut').filter((c) => !appKeys.has(c.key)).map((c) => <One key={`${c.plugin}:${c.key}`} c={c} />)
}
const appKeys = new Set(shortcutList.map((s) => s.keys))

// ---- tabs and pages

const look = { good: 'gn', caution: 'yl', bad: 'rd' }
function Controls({ c, list }: { c: Contribution; list: Held<Control>[] }): ReactNode {
  return list.map((x, i) => <One1 key={i} c={c} x={x} />)
}
/** Text as it is typed; the plugin hears of it as it changes, and its answer does not move the caret. */
function TextControl({ c, x }: { c: Contribution; x: Extract<Held<Control>, { type: 'field' }> }) {
  const [text, setText] = useState(x.value)
  const last = useRef(x.value)
  useEffect(() => {
    if (x.value !== last.current) setText(x.value)
    last.current = x.value
  }, [x.value])
  return <Labeled label={x.label}><Field value={text} onChange={(v) => {
    setText(v)
    last.current = v
    press(c, x.onChange, v)
  }} /></Labeled>
}
function One1({ c, x }: { c: Contribution; x: Held<Control> }): ReactNode {
  switch (x.type) {
    case 'text': return <p className={`msg-text ${x.tone ? look[x.tone] : ''}`}>{x.text}</p>
    case 'value': return <div className="fx g8 pl-value"><span className="t2 s12">{x.label}</span><span className={`n s15 ${x.tone ? look[x.tone] : ''}`}>{x.value}</span></div>
    case 'gauge': return (
      <div className="col g4"><div className="fx g8 pl-value"><span className="t2 s12">{x.label}</span><span className="n s18">{x.value.toFixed(1)}{x.unit && <span className="t2 s12"> {x.unit}</span>}</span></div>
        <ProgressBar reading label={x.label} value={Math.max(0, Math.min(100, ((x.value - x.min) / (x.max - x.min)) * 100))} /></div>
    )
    case 'button': return <Button size="small" variant={x.look ?? 'default'} disabled={x.disabled} onClick={() => press(c, x.onPress)}>{x.label}</Button>
    case 'check': return <Checkbox checked={x.value} {...(x.disabled !== undefined && { disabled: x.disabled })} onChange={(v) => press(c, x.onChange, v)}>{x.label}</Checkbox>
    case 'field': return <TextControl c={c} x={x} />
    case 'select': return <Labeled label={x.label}><Select value={x.value} options={x.options} onChange={(v) => press(c, x.onChange, v)} /></Labeled>
    case 'table': return <table className="pl-table"><thead><tr>{x.columns.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{x.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
    case 'row': return <div className="fx g8 wrap"><Controls c={c} list={x.items} /></div>
    case 'card': return <Card title={x.title}><Controls c={c} list={x.items} /></Card>
  }
}
function PanelView({ plugin, id }: { plugin: string; id: string }) {
  const c = useAdded('panel').find((p) => p.plugin === plugin && p.key === id)
  return <div className="pl-panel col g8">{c ? <Controls c={c} list={c.value as Held<Control>[]} /> : <EmptyState icon="clock" title="Nothing to show yet" />}</div>
}
// a component of its own for each, the same one every time, or React would begin it anew
const views = new Map<string, ComponentType>()
const viewOf = (c: Contribution): ComponentType => {
  const id = `${c.plugin}:${c.kind}:${c.key}`
  let v = views.get(id)
  if (!v) views.set(id, (v = function PluginPanel() { return <PanelView plugin={c.plugin} id={`${c.kind}:${c.key}`} /> }))
  return v
}
/** Kept in FlightData_HudTabs, whose lists TP divides with ";" */
export const tabId = (c: Contribution): string => `plugin_${c.plugin}_${c.key}`.replace(/[;,]/g, '_')
export function pluginTab(id: string): { id: string; label: string; View: ComponentType } | undefined {
  const c = added('tab').find((t) => tabId(t) === id)
  return c && { id, label: (c.value as { title: string }).title, View: viewOf(c) }
}
/** SETUP's pages with the plugins': those a plugin adds to TP's SETUP or to its CONFIG, which is in SETUP here. */
export function usePluginPages(own: readonly Page[]): readonly Page[] {
  const pages = useAdded('page')
  return useMemo(() => [...own, ...pages.flatMap((c, i): Page[] => {
    const p = c.value as { screen: string; title: string; needs: 'vehicle' | 'link' | 'none' }
    return p.screen === 'setup' || p.screen === 'config' ? [{ id: `plugin_${c.plugin}_${c.key}`, title: p.title, section: 'Plugins', order: 10_000 + i, needs: p.needs, View: viewOf(c) }] : []
  })], [own, pages])
}

// ---- the map

const prop = (name: string, otherwise: string | number) => ['coalesce', ['get', name], otherwise]
export function PluginLayers() {
  const layers = useAdded('layer')
  const markers = useAdded('markers')
  return (
    <>
      {layers.map((c) => <PluginLayer key={`${c.plugin}:${c.key}`} c={c} />)}
      {markers.flatMap((c) => (c.value as Held<Marker>[]).map((m) => (
        <MapMarker key={`${c.plugin}:${c.key}:${m.id}`} at={m.at} z={3}>
          <button type="button" className="pl-marker" aria-label={m.label ?? m.id} data-tip={m.label} style={{ pointerEvents: m.onClick || m.label ? 'auto' : 'none' }} onClick={() => press(c, m.onClick)}>
            <i style={{ background: m.color ?? 'var(--cy)' }} />{m.label && <span>{m.label}</span>}
          </button>
        </MapMarker>
      )))}
    </>
  )
}
function PluginLayer({ c }: { c: Contribution }) {
  const id = `plugin-${c.plugin}-${c.key}`
  const layers = useMemo(() => [
    { id: `${id}-fill`, type: 'fill' as const, filter: ['==', ['geometry-type'], 'Polygon'] as never, paint: { 'fill-color': prop('fill', slot('map.plugin')) as never, 'fill-opacity': prop('opacity', 0.2) as never } },
    { id: `${id}-line`, type: 'line' as const, filter: ['!=', ['geometry-type'], 'Point'] as never, paint: { 'line-color': prop('color', slot('map.plugin')) as never, 'line-width': prop('width', 2) as never } },
    { id: `${id}-point`, type: 'circle' as const, filter: ['==', ['geometry-type'], 'Point'] as never, paint: { 'circle-color': prop('color', slot('map.plugin')) as never, 'circle-radius': prop('width', 5) as never } },
  ], [id])
  return <GeoLayer id={id} data={c.value as GeoJSON.FeatureCollection} layers={layers} />
}

// ---- the HUD

/** The HUD's options with what the plugins hide and replace, and their drawing over it. */
export function usePluginHud(options: HudOptions) {
  const hide = useAdded('hide')
  const icons = useAdded('icon')
  const paints = useAdded('paint').length > 0
  const size = useRef({ width: 0, height: 0 })
  const [pictures, setPictures] = useState(0)
  useEffect(() => {
    if (!paints) return
    const t = setInterval(() => {
      if (size.current.width) askToPaint(size.current.width, size.current.height)
      setPictures((n) => n + 1)
    }, 100)
    return () => clearInterval(t)
  }, [paints])
  // another function for each picture: the HUD draws again when it changes
  const onPaint = useMemo(() => paints ? (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    size.current = { width, height }
    paintPlugins(ctx, width, height)
    void pictures
  } : undefined, [paints, pictures])
  const merged = useMemo<HudOptions>(() => (!hide.length && !icons.length ? options : {
    ...options,
    hide: new Set([...options.hide, ...hide.flatMap((c) => c.value as HudPart[])]),
    icons: Object.fromEntries(icons.map((c) => [c.key, c.value])),
  }), [options, hide, icons])
  return {
    options: merged, onPaint,
    /** whether a plugin took the press */
    onZone: (zone: string): boolean => {
      const c = icons.find((i) => i.key === zone)
      if (!c) return false
      press(c, (c.value as { onPress?: Callback }).onPress)
      return true
    },
  }
}
