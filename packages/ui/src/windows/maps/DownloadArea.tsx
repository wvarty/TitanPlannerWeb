import { useEffect, useMemo, useState } from 'react'
import type { MapArea, MapProvider } from '@tpn/core/api/services.ts'
import { Button, Dialog, Field, Labeled, NumberField, showError, showMessage, Slider } from '../../components/index.ts'
import { ask } from '../../components/dialogs.tsx'
import { missingTerrain, useMapArea, viewArea } from '../../map/area.ts'
import { pickProvider, useProviders } from '../../map/MapView.tsx'
import { readSetting, services, useSetting } from '../../stores/index.ts'
import { withProgress } from './progress.tsx'
import { areaName, defaultMaxZoom, formatSize, plural, sizeText, spaced } from './text.ts'

interface Choice { name: string; minZoom: number; maxZoom: number; provider: string }
let asking = false

/** TP OfflineMapsForm.DownloadArea: the picked area, or the one in view. */
export async function downloadArea(): Promise<void> {
  if (asking) return
  asking = true
  try {
    const { map, selected } = useMapArea.getState()
    const area = selected ?? (map && viewArea(map))
    if (!area || area.east <= area.west || area.north <= area.south) return await showMessage('Offline Maps', 'The map has no area to download yet. Open FLY or PLAN first.')
    const c = await ask<Choice | null>((done) => <Ask area={area} picked={selected !== undefined} done={done} />)
    if (!c) return
    const r = await withProgress('Downloading map', (w) => services.call('offline.download', { ...c, area }, w))
    const failed = r.failed ? ` ${plural(r.failed, 'tile')} could not be fetched; downloading the area again asks for those only.` : ''
    if (r.cancelled) await showMessage('Offline Maps', `Download cancelled after ${plural(r.fetched, 'tile')}. ${r.area ? 'The zooms that were finished are in the list.' : 'The tiles stay in the map cache.'}`)
    else if (r.failed || !r.area) await showMessage('Offline Maps', `${plural(r.fetched, 'tile')} on disk.${failed}`)
  } catch (e) {
    await showError('Offline Maps', e)
  } finally {
    asking = false
  }
}

function Ask({ area, picked, done }: { area: MapArea; picked: boolean; done(c: Choice | null): void }) {
  const providers = useProviders()
  const [type] = useSetting('MapType', '')
  const p = pickProvider(providers, type)
  return p ? <Zooms key={p.id} p={p} area={area} picked={picked} done={done} /> : null
}

function Zooms({ p, area, picked, done }: { p: MapProvider; area: MapArea; picked: boolean; done(c: Choice | null): void }) {
  const first = p.downloadZooms?.minZoom ?? Math.max(p.minZoom ?? 0, 1)
  const last = p.downloadZooms?.maxZoom ?? Math.min(p.maxZoom, 24)
  const suggested = useMemo(() => areaName(area), [area])
  const [name, setName] = useState(suggested)
  const [zooms, setZooms] = useState<{ zoom: number; tiles: number }[]>()
  const [min, setMin] = useState(first)
  // the estimate only suggests one: it can come after the user has chosen
  const [highest, setMax] = useState<number>()
  const max = highest ?? (zooms ? defaultMaxZoom(zooms) : last)
  const [terrain, setTerrain] = useState<number>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    services.call('tiles.estimate', { provider: p.id, area, minZoom: first, maxZoom: last }).then((e) => setZooms(e.zooms), (e: unknown) => setError(String(e)))
    missingTerrain(area).then((m) => setTerrain(m.length), () => undefined)
  }, [p.id, area, first, last])
  const chosen = zooms?.filter((z) => z.zoom >= min && z.zoom <= max) ?? []
  // a hybrid is two pictures a tile
  const layers = Math.max(1, (p.layers ?? []).length)
  const tiles = chosen.reduce((n, z) => n + z.tiles, 0)
  const offline = readSetting('offline', false) || readSetting('mapCache', 'ServerAndCache') !== 'ServerAndCache'
  const why = offline ? 'Maps come from the cache only, or are not kept in it, as set in Map Access, so nothing can be downloaded.'
    : p.configured === false || !p.layers?.length ? `${p.name} has no server to download from.` : undefined
  const go = () => { if (zooms && !why) done({ name: name.trim() || suggested, minZoom: min, maxZoom: max, provider: p.id }) }
  const zoomRow = (label: string, value: number, set: (z: number) => void, from: number, to: number) => (
    <div className="fx g12">
      <span className="t2" style={{ width: 96 }}>{label}</span>
      <div className="grow"><Slider label={label} value={value} min={first} max={last} onChange={(z) => set(Math.min(to, Math.max(from, z)))} /></div>
      <NumberField value={value} min={from} max={to} step={1} decimals={0} width={76} aria-label={label} onChange={set} />
    </div>
  )
  return (
    <Dialog title="Download map area" width={560} onClose={() => done(null)} footer={<>
      <Button variant="primary" disabled={!zooms || why !== undefined} onClick={go}>Download</Button><Button onClick={() => done(null)}>Cancel</Button>
    </>}>
      <Labeled label={picked ? 'Name for the area selected on the map' : 'Name for the current map view'}>
        <Field value={name} onChange={setName} aria-label="Name" autoFocus onKeyDown={(e) => { if (e.key === 'Enter') go() }} />
      </Labeled>
      {!picked && <p className="s12 t2">Hold Alt and drag on the map to pick an exact area instead.</p>}
      <div className="kv"><span className="t2 grow">Map</span><span>{p.name}</span></div>
      <div className="kv"><span className="t2 grow">Size</span><span className="n s14">{sizeText(area)}</span></div>
      {zoomRow('Lowest zoom', min, setMin, first, max)}
      {zoomRow('Highest zoom', max, setMax, min, last)}
      <div className="zooms n s12" role="list" aria-label="Tiles at each zoom">
        {chosen.map((z) => <span role="listitem" key={z.zoom}>Zoom {z.zoom}: {spaced(z.tiles * layers)}</span>)}
      </div>
      {zooms && <p>Estimated: {plural(tiles * layers, 'tile')}, about {formatSize(tiles * layers * 15_000)}</p>}
      {p.bulkDiscouraged && <p className="s12 yl">{p.name} does not allow areas to be downloaded in bulk. Choose another map, or one of your own.</p>}
      {p.terms === 'restricted' && <p className="s12 yl">This map’s terms limit using its tiles directly, or do not clearly allow it.</p>}
      {terrain ? <p className="s12 t2">Terrain heights of this area are missing for {plural(terrain, 'one-degree cell')}. They are fetched as the map and the profile need them, so look over the area before going offline.</p> : null}
      {(why ?? error) && <p className="rd" role="alert">{why ?? error}</p>}
    </Dialog>
  )
}
