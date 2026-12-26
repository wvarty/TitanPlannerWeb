import './propagation.css'
import { useEffect, useMemo, useState } from 'react'
import type { CanvasSource } from 'maplibre-gl'
import type { MapArea, TerrainGrid } from '@tgcs/core/api/services.ts'
import { heightRange, rainbow, shadeClearance, shadeHeight } from '@tgcs/core/propagation/index.ts'
import { readField, services, useField, useSelectedKey, useSetting, useUnits } from '../stores/index.ts'
import { circlePoints, collection, GeoLayer, lineFeature } from './layers.tsx'
import { useMap, type LngLat } from './MapView.tsx'
import { slot } from '../theme/tokens.ts'

interface Home { lat: number; lng: number; alt: number }
const set = (h: Home | undefined): h is Home => h !== undefined && (h.lat !== 0 || h.lng !== 0)
const RETRY_MS = 5000
const failed = (e: unknown) => { if (!(e instanceof Error && e.name === 'AbortError')) console.error('Propagation', e) }

/**
 * The terrain colors, the RF coverage and the range that is left, as the Propagation window sets them. `home` is where the antenna
 * is; the vehicle's own home without it. TP ExtLibs/Maps/Propagation.cs
 */
export function PropagationLayer({ home: given }: { home?: Home | undefined }) {
  const own = useField<Home | undefined>('HomeLocation', undefined)
  const home = given ?? own
  const [clear] = useSetting('Propagation_Elemap', false)
  const [height] = useSetting('Propagation_Termap', false)
  const [rf] = useSetting('Propagation_RFmap', false)
  const [atHome] = useSetting('Propagation_home_kmleft', false)
  const [atDrone] = useSetting('Propagation_drone_kmleft', false)
  const vehicle = useSelectedKey() !== undefined
  return <>
    {((clear && vehicle) || height) && <TerrainColors mode={clear && vehicle ? 'clearance' : 'height'} />}
    {rf && set(home) && <RfCoverage home={home} />}
    {vehicle && (atHome || atDrone) && <RangeLeft home={atHome && set(home) ? home : undefined} drone={atDrone} />}
  </>
}

interface Held extends TerrainGrid { area: MapArea; columns: number; rows: number }
/** past the edges of the view, so that the colors are there while it is moved */
const MARGIN = 192

function TerrainColors({ mode }: { mode: 'clearance' | 'height' }) {
  const map = useMap()
  const unit = useUnits().alt
  const [cell] = useSetting('Propagation_Resolution', 4)
  const [clearance] = useSetting('Propagation_Clearance', 5)
  const [band] = useSetting('Propagation_Setalt', false)
  const [low] = useSetting('Propagation_Minalt', 100)
  const [high] = useSetting('Propagation_Maxalt', 400)
  const [scale] = useSetting('Propagation_ShowScale', false)
  // a tenth of a meter is finer than the colors
  const altitude = Math.round(useField('altasl', 0) * 10) / 10
  const [grid, setGrid] = useState<Held>()

  useEffect(() => {
    let abort: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      abort?.abort()
      clearTimeout(timer)
      const a = (abort = new AbortController())
      const { clientWidth: w, clientHeight: h } = map.getCanvas()
      const corners = [[-MARGIN, -MARGIN], [w + MARGIN, -MARGIN], [-MARGIN, h + MARGIN], [w + MARGIN, h + MARGIN]].map(([x, y]) => map.unproject([x!, y!]))
      const area = {
        west: Math.min(...corners.map((c) => c.lng)), east: Math.max(...corners.map((c) => c.lng)),
        south: Math.max(-85, Math.min(...corners.map((c) => c.lat))), north: Math.min(85, Math.max(...corners.map((c) => c.lat))),
      }
      const size = Math.max(1, cell)
      const pixels = 512 * 2 ** map.getZoom()
      const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
      const columns = Math.min(2000, Math.max(1, Math.round((((area.east - area.west) / 360) * pixels) / size)))
      const rows = Math.min(2000, Math.max(1, Math.round(((y(area.north) - y(area.south)) * pixels) / size)))
      services.call('elevation.grid', { area, columns, rows }, { signal: a.signal }).then((g) => {
        if (a.signal.aborted) return
        setGrid({ ...g, area, columns, rows })
        if (g.loading) timer = setTimeout(load, RETRY_MS)
      }, failed)
    }
    const soon = () => {
      clearTimeout(timer)
      timer = setTimeout(load, 120)
    }
    load()
    map.on('moveend', soon)
    map.on('resize', soon)
    return () => {
      map.off('moveend', soon)
      map.off('resize', soon)
      clearTimeout(timer)
      abort?.abort()
    }
  }, [map, cell])

  const range = useMemo(() => (band ? { low, high } : grid && heightRange(grid.heights)) ?? undefined, [band, low, high, grid])
  useEffect(() => {
    if (!grid) return
    const pixels = mode === 'clearance' ? shadeClearance(grid.heights, altitude, clearance) : range && shadeHeight(grid.heights, range.low, range.high, band)
    const canvas = document.createElement('canvas')
    canvas.width = grid.columns
    canvas.height = grid.rows
    if (pixels) canvas.getContext('2d')!.putImageData(new ImageData(pixels, grid.columns, grid.rows), 0, 0)
    const { west, east, north, south } = grid.area
    const place = () => {
      if (map.getLayer(ID)) map.removeLayer(ID)
      if (map.getSource(ID)) map.removeSource(ID)
      map.addSource(ID, { type: 'canvas', canvas, animate: false, coordinates: [[west, north], [east, north], [east, south], [west, south]] })
      // over the base map and under everything else
      const above = map.getStyle().layers.find((l) => l.id !== 'ground' && !l.id.startsWith('base:'))?.id
      map.addLayer({ id: ID, type: 'raster', source: ID, paint: { 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } }, above)
    }
    place()
  }, [map, grid, mode, altitude, clearance, range, band])
  useEffect(() => () => {
    try {
      if (map.getLayer(ID)) map.removeLayer(ID)
      if (map.getSource<CanvasSource>(ID)) map.removeSource(ID)
    } catch { /* the map is gone */ }
  }, [map])

  const shown = (m: number) => `${Math.round(m * unit.multiplier)} ${unit.name}`
  if (grid?.tooWide) return <div className="pill ghost s12 terrain-scale">Zoom in to color the terrain</div>
  if (!scale || (mode === 'height' && !range)) return null
  return (
    <div className="terrain-scale" role="img" aria-label={mode === 'clearance' ? `Clearance, red 0 to pink ${shown(clearance)}` : `Elevation, red ${shown(range!.high)} to pink ${shown(range!.low)}`}
      style={{ background: gradient }}>
      <span className="n">{mode === 'clearance' ? shown(0) : shown(range!.high)}</span>
      <span>{mode === 'clearance' ? 'Rel to Terrain' : 'Elevation (AMSL)'}</span>
      <span className="n">{mode === 'clearance' ? shown(clearance) : shown(range!.low)}</span>
    </div>
  )
}
const ID = 'terrain-colors'
const gradient = `linear-gradient(90deg, ${Array.from({ length: 21 }, (_, i) => `rgb(${rainbow(Math.min(i / 20, 0.999)).join(' ')}) ${i * 5}%`).join(', ')})`

const rfLayers = [{ id: 'rf-line', type: 'line' as const, paint: { 'line-color': slot('map.range.edge'), 'line-width': 3, 'line-dasharray': [3, 2] }, layout: { 'line-join': 'round' as const } }]
function RfCoverage({ home }: { home: Home }) {
  const [antenna] = useSetting('Propagation_Height', 2)
  const [km] = useSetting('Propagation_Range', 2)
  const [clearance] = useSetting('Propagation_Clearance', 5)
  const [step] = useSetting('Propagation_Rotational', 1)
  const [outline, setOutline] = useState<LngLat[]>([])
  const { lat, lng, alt } = home
  useEffect(() => {
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let drawn: number | undefined
    let again = false
    // the altitude changes all the time in flight: the next outline starts a third of a second after one is done, as TP's
    const look = async () => {
      const altitude = Math.round((readField('altasl') ?? 0) * 10) / 10
      if (altitude !== drawn || again) {
        const r = await services.call('elevation.sight', {
          home: { lat, lng, alt }, altitude, antenna, range: km * 1000, clearance, step: step > 0 ? step : 1,
        }, { signal: abort.signal })
        if (abort.signal.aborted) return
        setOutline(r.outline)
        drawn = altitude
        again = r.missing
      }
      timer = setTimeout(run, again ? RETRY_MS : 333)
    }
    const run = () => { look().catch(failed) }
    run()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [lat, lng, alt, antenna, km, clearance, step])
  const data = useMemo(() => collection(outline.length > 1 ? [lineFeature(outline)] : []), [outline])
  return <GeoLayer id="rf" data={data} layers={rfLayers} />
}

const ringLayers = [{ id: 'range-line', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as ['get', string], 'line-width': 1, 'line-dasharray': [6, 4] } }]
/** TP GMapMarkerDistance: red at the distance the battery has left, orange at a share of it. */
function RangeLeft({ home, drone }: { home: Home | undefined; drone: boolean }) {
  const [share] = useSetting('Propagation_Tolerance', 0.8)
  const meters = useField('battery_kmleft', 0) * 1000
  const lat = useField('lat', 0)
  const lng = useField('lng', 0)
  const data = useMemo(() => {
    if (!(meters > 0) || meters > 5_000_000) return undefined
    const at = [...(home ? [{ lat: home.lat, lng: home.lng }] : []), ...(drone && (lat || lng) ? [{ lat, lng }] : [])]
    return collection(at.flatMap((c) => [[meters, slot('map.range.limit')], ...(share > 0 ? [[meters * share, slot('map.range.warn')]] : [])].map(([r, color]) => {
      const points = circlePoints(c, r as number)
      return lineFeature([...points, points[0]!], { color })
    })))
  }, [home, drone, lat, lng, meters, share])
  return <GeoLayer id="range" data={data} layers={ringLayers} />
}
