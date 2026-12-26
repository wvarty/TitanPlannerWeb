import 'maplibre-gl/dist/maplibre-gl.css'
import './MapView.css'
import './worker.ts'
import { create } from 'zustand'
import { createContext, use, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { AJAXError, config, Map as GlMap, type MapMouseEvent, type StyleSpecification } from 'maplibre-gl'
import type { MapProvider } from '@tgcs/core/api/services.ts'
import { IconButton, Pill } from '../components/index.ts'
import { tileUrl } from '../stores/browser.ts'
import { readSetting, services, writeSetting } from '../stores/index.ts'
import { blenderControls, dress, sky } from './camera.ts'
import { scaleBar } from './scale.ts'
import { forget } from './terrain.ts'
import { PointerMark } from './PointerMark.tsx'
import { amount, token, useTokens } from '../theme/tokens.ts'

const Context = createContext<GlMap | undefined>(undefined)
/** The MapLibre map around this component. */
export const useMap = (): GlMap => {
  const map = use(Context)
  if (!map) throw new Error('useMap outside a MapView')
  return map
}

let providers: Promise<MapProvider[]> | undefined
const useProviderList = create<{ list: MapProvider[] }>(() => ({ list: [] }))
/** Every map provider. Asked for once; after a failure, asked again. */
export function useProviders(): MapProvider[] {
  useEffect(() => { loadProviders().catch((e: unknown) => console.error('No map providers', e)) }, [])
  return useProviderList((s) => s.list)
}
function loadProviders(): Promise<MapProvider[]> {
  return (providers ??= services.call('tiles.providers', {}).then((list) => {
    useProviderList.setState({ list })
    return list
  }, (e: unknown) => {
    providers = undefined
    throw e
  }))
}
/** Asks again after a map's address or key was set. The services learn of a setting a moment after it is saved, so it waits for `until`. */
export async function refreshProviders(until: (list: MapProvider[]) => boolean = () => true): Promise<void> {
  for (let i = 0; i < 20; i++) {
    providers = undefined
    if (until(await loadProviders())) return
    await new Promise((r) => setTimeout(r, 100))
  }
}
export const pickProvider = (list: MapProvider[], id: string): MapProvider | undefined =>
  list.find((p) => p.id === id) ?? list.find((p) => p.default) ?? list[0]

const TILE = 256
/** the deepest zoom of the coarse pictures that are drawn under the map's own, and how many tiles a map that can be tilted keeps */
const COARSE = 10, KEPT = 700
// MapLibre asks for 16 pictures at a time, and for 8 while the map moves, which one that follows a vehicle always does: a tilted
// view has a hundred tiles and their heights to fetch. They come from this computer's cache, or through it.
config.MAX_PARALLEL_IMAGE_REQUESTS = 64
config.MAX_PARALLEL_IMAGE_REQUESTS_PER_FRAME = 48
/** The theme's tone for the imagery. On the tiles' own layers, so that what is drawn over them keeps its colors. */
const tone = () => ({ 'raster-saturation': amount('map.imagery.saturation'), 'raster-contrast': amount('map.imagery.contrast'), 'raster-brightness-max': amount('map.imagery.brightness') })
/** what the services say of a map that turned this app away */
const BLOCKED = 'blocks this app'
/** The style for one provider: its layers, bottom first. MapLibre's zoom is one less than everyone else's for 256-pixel tiles. */
export function providerStyle(p: MapProvider | undefined): StyleSpecification {
  const ids = p ? (p.layers?.length ? p.layers : [p.id]) : []
  const source = (id: string, maxzoom: number) => ({
    type: 'raster' as const, tiles: [tileUrl(id, '{z}', '{x}', '{y}')], tileSize: TILE, minzoom: p?.minZoom ?? 0, maxzoom,
    ...(p?.bounds && { bounds: [p.bounds.west, p.bounds.south, p.bounds.east, p.bounds.north] as [number, number, number, number] }),
  })
  // Under the map's own pictures, the same from far fewer and coarser tiles, which are there at once and stay: the ground is
  // never bare while the fine ones of a place newly in view are on their way
  const coarse = ids[0] !== undefined && (p?.maxZoom ?? 19) > COARSE && (p?.minZoom ?? 0) < COARSE ? ids[0] : undefined
  return {
    version: 8,
    sources: { ...(coarse !== undefined && { [`base:coarse:${coarse}`]: source(coarse, COARSE) }), ...Object.fromEntries(ids.map((id) => [`base:${id}`, source(id, p?.maxZoom ?? 19)])) },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': token('map.ground') } },
      ...(coarse !== undefined ? [{ id: `base:coarse:${coarse}`, type: 'raster' as const, source: `base:coarse:${coarse}`, paint: { 'raster-fade-duration': 0, ...tone() } }] : []),
      ...ids.map((id) => ({ id: `base:${id}`, type: 'raster' as const, source: `base:${id}`, paint: { 'raster-fade-duration': 100, ...tone() } })),
    ],
  }
}

export interface LngLat { lng: number; lat: number }
export interface MapViewProps {
  /** the setting the chosen provider is kept under: TP's MapType, shared by FLY and PLAN */
  provider?: string
  /** settings that keep the position, as TP's maplast_lat, _lng and _zoom */
  remember?: string
  onClick?: (at: LngLat, e: MapMouseEvent) => void
  onDoubleClick?: (at: LngLat, e: MapMouseEvent) => void
  onContextMenu?: (at: LngLat, e: ReactMouseEvent) => void
  onPointer?: (at: LngLat | undefined) => void
  /** it can be tilted and turned into the 3D map (camera.ts) */
  tilt?: boolean
  /** layers and controls: they find the map with useMap */
  children?: ReactNode
  label?: string
}

/** A map of the chosen provider, seen from above until it is tilted. Layers go inside it. */
export function MapView({ provider = '', remember = 'maplast', tilt = false, onClick, onDoubleClick, onContextMenu, onPointer, children, label = 'Map' }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<GlMap>()
  const [blocked, setBlocked] = useState(false)
  // WebGL, which the map is drawn with, refused: the screen around it goes on without it
  const [failed, setFailed] = useState(false)
  const calls = useRef({ onClick, onDoubleClick, onPointer })
  const list = useProviders()
  const chosen = pickProvider(list, provider)
  useEffect(() => { calls.current = { onClick, onDoubleClick, onPointer } })

  useEffect(() => {
    let m: GlMap
    try {
      m = new GlMap({
        container: box.current!, style: providerStyle(undefined), attributionControl: false, doubleClickZoom: false, dragRotate: false, pitchWithRotate: false,
        center: [readSetting(`${remember}_lng`, 149.16523), readSetting(`${remember}_lat`, -35.363261)], zoom: Math.max(0, readSetting(`${remember}_zoom`, 16) - 1),
        maxZoom: 23, fadeDuration: 0, trackResize: false, maxPitch: tilt ? 85 : 0,
        // what was in view a moment ago is still there when the map comes back to it
        ...(tilt && { maxTileCacheSize: KEPT }),
      })
    } catch (e) {
      console.warn('No map:', e)
      setFailed(true)
      return
    }
    setFailed(false)
    m.touchZoomRotate.disableRotation()
    // two fingers dragged up would tilt it without its terrain: the 3D button and the middle button do (camera.ts)
    m.touchPitch.disable()
    m.keyboard.disableRotation()
    m.on('click', (e) => calls.current.onClick?.(e.lngLat, e))
    m.on('dblclick', (e) => calls.current.onDoubleClick?.(e.lngLat, e))
    m.on('mousemove', (e) => calls.current.onPointer?.(e.lngLat))
    m.on('mouseout', () => calls.current.onPointer?.(undefined))
    // a tile that is missing is drawn over by its parent; anything else is worth a line
    m.on('error', (e) => {
      // the services say why: a map that turned this app away stays empty otherwise
      const body = e.error instanceof AJAXError && e.error.status === 502 ? e.error.body : undefined
      body?.text().then((t) => { if (t.includes(BLOCKED)) setBlocked(true) }, () => undefined)
      if (!/AJAXError|Failed to fetch|404/.test(e.error.message)) console.error(e.error)
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      const { lng, lat } = m.getCenter()
      writeSetting(`${remember}_lat`, Number(lat.toFixed(7)))
      writeSetting(`${remember}_lng`, Number(lng.toFixed(7)))
      writeSetting(`${remember}_zoom`, Number((m.getZoom() + 1).toFixed(2)))
    }
    // not while a vehicle is being followed: that moves the map many times a second
    m.on('moveend', () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        save()
      }, 1500)
    })
    const controls = tilt ? blenderControls(m) : undefined
    m.once('style.load', () => {
      if (tilt) dress(m)
      setMap(m)
    })
    // in the same frame as its box: its own way is every 50 ms, which lags behind a bar that is dragged and a panel that comes in
    const sizes = new ResizeObserver(() => { if (box.current?.clientWidth) m.resize().redraw() })
    sizes.observe(box.current!)
    return () => {
      sizes.disconnect()
      // the next map, of this screen or another, goes on from here
      if (timer !== undefined) save()
      clearTimeout(timer)
      setMap(undefined)
      controls?.()
      forget(m)
      m.remove()
    }
  }, [remember, tilt])

  useEffect(() => {
    if (!map || !chosen) return
    setBlocked(false)
    // only the base is exchanged: what others have added stays, with its order
    map.setStyle(providerStyle(chosen), {
      transformStyle: (before, next) => ({
        ...next,
        // the ground's heights and the sky of a tilted map stay
        ...(before?.terrain && { terrain: before.terrain }), ...(before?.sky && { sky: before.sky }),
        sources: { ...Object.fromEntries(Object.entries(before?.sources ?? {}).filter(([k]) => !k.startsWith('base:'))), ...next.sources },
        layers: [...next.layers, ...(before?.layers ?? []).filter((l) => l.id !== 'ground' && !l.id.startsWith('base:'))],
      }),
    })
    map.setMaxZoom(Math.min(23, chosen.maxZoom + 3))
  }, [map, chosen])

  useEffect(() => (map ? useTokens.subscribe(() => {
    if (map.getLayer('ground')) map.setPaintProperty('ground', 'background-color', token('map.ground'))
    if (map.getTerrain()) map.setSky(sky())
    for (const { id } of map.getStyle().layers) if (id.startsWith('base:')) for (const [k, v] of Object.entries(tone())) map.setPaintProperty(id, k as keyof ReturnType<typeof tone>, v)
  }) : undefined), [map])

  return (
    <div className="map" role="application" aria-label={label} onContextMenu={(e) => {
      if (!map || !onContextMenu || !(e.target instanceof HTMLCanvasElement || (e.target as Element).closest('.maplibregl-marker'))) return
      e.preventDefault()
      const r = box.current!.getBoundingClientRect()
      onContextMenu(map.unproject([e.clientX - r.left, e.clientY - r.top]), e)
    }}>
      <div className="gl" ref={box} />
      {map && <Context value={map}>{children}{tilt && <PointerMark />}</Context>}
      {blocked && <span className="pill ghost s12 blocked" role="status">{chosen?.name} blocks this app. Choose another map in Map Type.</span>}
      {failed && <span className="pill ghost s12 blocked" role="status">No map: WebGL could not be started on this computer.</span>}
      <span className="credit">{chosen?.attribution}</span>
    </div>
  )
}

/** The zoom, as everyone else counts it. */
export function useZoom(): number {
  const map = useMap()
  const [zoom, setZoom] = useState(() => map.getZoom() + 1)
  useEffect(() => {
    const on = () => { setZoom(map.getZoom() + 1) }
    map.on('zoom', on)
    // MapLibre has a zoom of its own doing without saying so: one that keeps the camera out of the ground
    map.on('moveend', on)
    return () => {
      map.off('zoom', on)
      map.off('moveend', on)
    }
  }, [map])
  return zoom
}

export function ZoomRail() {
  const map = useMap()
  const zoom = useZoom()
  const min = map.getMinZoom() + 1, max = map.getMaxZoom() + 1
  const to = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    map.jumpTo({ zoom: max - 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) * (max - min) })
  }
  return (
    <Pill className="zoom" data-part="map-zoom">
      <IconButton icon="plus" label="Zoom in" iconSize={17} onClick={() => { map.zoomTo(Math.round(map.getZoom()) + 1) }} />
      <span className="n s12">{Math.round(zoom)}</span>
      <div className="rail" role="slider" aria-label="Zoom" aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(zoom)} tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') map.zoomIn()
          if (e.key === 'ArrowDown') map.zoomOut()
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          to(e)
        }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) to(e) }}>
        <i data-part="map-zoom-knob" style={{ top: `${((max - zoom) / (max - min)) * 100}%` }} />
      </div>
      <IconButton icon="minus" label="Zoom out" iconSize={17} onClick={() => { map.zoomTo(Math.round(map.getZoom()) - 1) }} />
    </Pill>
  )
}

export function Scale({ feet = false }: { feet?: boolean }) {
  const map = useMap()
  useZoom()
  const { lat } = map.getCenter()
  const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom())
  const { width, text } = scaleBar(mpp, feet)
  return <div className="scale"><i style={{ width }} /><span className="n">{text}</span></div>
}
