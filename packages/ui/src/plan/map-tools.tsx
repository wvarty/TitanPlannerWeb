/** Map Tool's own windows. TP FlightPlanner.cs ContextMeasure_Click, rotateMapToolStripMenuItem_Click, prefetchToolStripMenuItem_Click, FetchPath. */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { bearingOf, distanceOf, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import { distanceText } from '@tgcs/core/mission/polygons.ts'
import type { MapArea } from '@tgcs/core/api/services.ts'
import { Button, Dialog, Labeled, NumberField, ProgressDialog, prompt, showError, showMessage, toast } from '../components/index.ts'
import { ask } from '../components/dialogs.tsx'
import { collection, GeoLayer, lineFeature, MapMarker } from '../map/index.ts'
import { pickProvider, useProviders } from '../map/MapView.tsx'
import { desktop, readSetting, readUnits, services, useUnits, writeSetting } from '../stores/index.ts'
import { appWindows } from '../windows/registry.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { plan } from './context.ts'
import { useDrawing } from './drawing.ts'
import { placesOf } from './view.ts'
import { usePointer } from './state.ts'
import { slot } from '../theme/tokens.ts'

// ---- measure ----

const useMeasure = create<{ from: LatLng | undefined }>(() => ({ from: undefined }))
export const azimuthText = (a: LatLng, b: LatLng): string => `${((bearingOf(a, b) + 360) % 360).toFixed(0)}°`
/** Two presses on the map. The map can be moved between them. */
export async function measure(): Promise<void> {
  const from = await plan().pickOnMap('Click where to measure from')
  if (!from) return
  useMeasure.setState({ from })
  const to = await plan().pickOnMap('Click where to measure to')
  useMeasure.setState({ from: undefined })
  if (to) await showMessage('Measure Distance', `Distance: ${distanceText(distanceOf(from, to), readUnits().dist.name === 'ft')} AZ: ${azimuthText(from, to)}`)
}
const layers = [{ id: 'plan-measure', type: 'line' as const, paint: { 'line-color': slot('map.measure'), 'line-width': slot('map.measureWidth') as never } }]
export function Measure() {
  const from = useMeasure((s) => s.from), at = usePointer((s) => s.at)
  const feet = useUnits().dist.name === 'ft'
  if (!from) return null
  return (
    <>
      <GeoLayer id="plan-measure" data={collection(at ? [lineFeature([from, at])] : [])} layers={layers} />
      <MapMarker at={from}><div className="wpm corner red ghost" /></MapMarker>
      {at && <MapMarker at={at} anchor="left" z={6}><div className="pill ghost n s12 nw" style={{ marginLeft: 16 }}>{distanceText(distanceOf(from, at), feet)}  {azimuthText(from, at)}</div></MapMarker>}
    </>
  )
}

export async function rotateMap(): Promise<void> {
  const { map } = plan()
  if (!map) return
  const text = await prompt({ title: 'Rotate Map', label: 'Enter new UP heading', value: String(Math.round((map.getBearing() + 360) % 360)), check: (t) => (t.trim() !== '' && Number.isFinite(Number(t)) ? undefined : 'A number') })
  if (text !== null) map.rotateTo(Number(text))
}

// ---- downloads ----

const areaOf = (points: readonly LatLng[]): MapArea => ({
  west: Math.min(...points.map((p) => p.lng)), east: Math.max(...points.map((p) => p.lng)), south: Math.min(...points.map((p) => p.lat)), north: Math.max(...points.map((p) => p.lat)),
})
/** The window of the offline maps, where the app has one. */
export function offlineMaps(): void {
  const w = appWindows.find((a) => /offline/i.test(a.id))
  if (w) showWindow(w.id)
  else prefetch()
}
/** The marked rectangle, or what is on the screen. */
export function prefetch(): void {
  const { map } = plan()
  if (!map) return
  const { area } = useDrawing.getState()
  const b = map.getBounds()
  const on = area ? areaOf([area.a, area.b]) : { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
  const mid = `${((on.south + on.north) / 2).toFixed(4)}, ${((on.west + on.east) / 2).toFixed(4)}`
  void ask<void>((done) => <Prefetch areas={[on]} name={`Area ${mid}`} text={area ? 'The area marked on the map.' : 'What is on the screen. To choose an area, drag over it with Alt held first.'} zoom={Math.round(map.getZoom() + 1)} onClose={() => done()} />)
}
/** The tiles under each leg, as TP fetches them leg by leg. */
export async function prefetchPath(): Promise<void> {
  const { editor } = plan()
  const points = placesOf([...(editor.home ? [editor.homeItem] : []), ...editor.rows])
  if (points.length < 2) return showMessage('Prefetch WP Path', 'There is no path yet.')
  await ask<void>((done) => <Prefetch areas={points.slice(1).map((p, i) => areaOf([points[i]!, p]))} name="Waypoint path" text="The map along the mission." zoom={20} first={1} onClose={() => done()} />)
}
function Prefetch({ areas, name, text, zoom, first, onClose }: { areas: readonly MapArea[]; name: string; text: string; zoom: number; first?: number; onClose(): void }) {
  const provider = pickProvider(useProviders(), readSetting('MapType', ''))
  const [min, setMin] = useState(first ?? Math.max(1, zoom - 3)), [max, setMax] = useState(Math.min(20, first ? zoom : zoom + 2))
  const [tiles, setTiles] = useState<{ tiles: number; bytes?: number } | undefined>()
  const [running, setRunning] = useState<{ abort: AbortController; percent: number; text: string }>()
  const id = provider?.id
  useEffect(() => {
    if (!id) return
    let gone = false
    setTiles(undefined)
    void Promise.all(areas.map((area) => services.call('tiles.estimate', { provider: id, area, minZoom: min, maxZoom: max })))
      .then((all) => { if (!gone) setTiles({ tiles: all.reduce((n, e) => n + e.tiles, 0) }) }).catch(() => undefined)
    return () => { gone = true }
  }, [id, areas, min, max])
  const start = async () => {
    if (!id) return
    const abort = new AbortController()
    setRunning({ abort, percent: -1, text: '' })
    let failed = 0, fetched = 0
    try {
      for (const [i, area] of areas.entries()) {
        if (abort.signal.aborted) break
        const options = { signal: abort.signal, onProgress: (p: { percent: number; text: string }) => setRunning({ abort, percent: p.percent < 0 ? -1 : (100 * i + p.percent) / areas.length, text: p.text }) }
        // an area on its own is kept in the list of offline areas; the legs of a path are only tiles
        const done = areas.length === 1 ? await services.call('offline.download', { name, provider: id, area, minZoom: min, maxZoom: max }, options)
          : await services.call('tiles.prefetch', { provider: id, area, minZoom: min, maxZoom: max }, options)
        fetched += done.fetched
        failed += done.failed
      }
      toast({ tone: failed ? 'caution' : 'success', title: `${fetched} tiles downloaded${failed ? `, ${failed} could not be` : ''}` })
    } catch (e) {
      if (!abort.signal.aborted) await showError('Prefetch', e)
    }
    onClose()
  }
  if (running) return <ProgressDialog title="Prefetch" subtitle={provider?.name} percent={running.percent} text={running.text} onCancel={() => running.abort.abort()} />
  return (
    <Dialog title="Prefetch" width={420} onClose={onClose} footer={<><Button variant="primary" disabled={!id || max < min} onClick={() => void start()}>Download</Button><Button onClick={onClose}>Cancel</Button></>}>
      <div className="col g12">
        <span className="t2">{text}</span>
        <div className="fx g12">
          <Labeled label="Minimum zoom"><NumberField value={min} onChange={setMin} min={1} max={max} step={1} decimals={0} width={120} onCard /></Labeled>
          <Labeled label="Maximum zoom"><NumberField value={max} onChange={setMax} min={min} max={Math.min(24, provider?.maxZoom ?? 20)} step={1} decimals={0} width={120} onCard /></Labeled>
        </div>
        <span className="t2">{provider?.name}{tiles && `: ${tiles.tiles.toLocaleString('en-US')} tiles`}</span>
        {provider?.bulkDiscouraged && <span className="yl s12">This map’s provider asks that areas are not downloaded in bulk.</span>}
      </div>
    </Dialog>
  )
}
/** TP BUT_InjectCustomMap_Click */
export async function injectCustomMap(): Promise<void> {
  const folder = await desktop.call('file.choosePath', { title: 'Inject Custom Map', filters: [], directory: true })
  if (!folder) return
  try {
    const { added, zooms } = await services.call('tiles.importFolder', { folder })
    if (added) writeSetting('MapType', 'Custom')
    await showMessage('Inject Custom Map', added ? `Number of tiles loaded per zoom :\n${zooms.map((z) => `${z.zoom} = ${z.tiles}`).join('\n')}` : 'There are no tiles in that folder. It holds {zoom}/{y}/{x} images.')
  } catch (e) {
    await showError('Inject Custom Map', e)
  }
}
