import { useEffect, useMemo, useState } from 'react'
import type { MapLayerMouseEvent } from 'maplibre-gl'
import { distanceOf, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import { nearHongKong, type NoFlyZone } from '@tgcs/core/outputs/nofly.ts'
import { inEffect, isOver, type TfrNotice } from '@tgcs/core/outputs/tfr.ts'
import type { Airport } from '@tgcs/core/outputs/airports.ts'
import { confirm } from '../../components/index.ts'
import { desktop, link, useSetting, writeSetting } from '../../stores/index.ts'
import { circlePoints, collection, GeoLayer, lineFeature, polygonFeature } from '../layers.tsx'
import { useMap, type LngLat } from '../MapView.tsx'
import { Tip } from './AdsbLayer.tsx'
import { slot } from '../../theme/tokens.ts'

let folder: Promise<string> | undefined
const dataDir = () => (folder ??= desktop.call('app.info', {}).then((i) => i.dataDir))

/** The middle of the map, once it has moved so far (m). */
function useCenter(step: number): LatLng {
  const map = useMap()
  const [center, setCenter] = useState<LatLng>(() => map.getCenter().wrap())
  useEffect(() => {
    const moved = () => {
      const { lat, lng } = map.getCenter().wrap()
      setCenter((c) => (distanceOf(c, { lat, lng }) > step ? { lat, lng } : c))
    }
    map.on('moveend', moved)
    return () => { map.off('moveend', moved) }
  }, [map, step])
  return center
}
/** What the link host knows of around a place; asked again every `every` ms. What was there stays while it is asked. */
function useAround<T>(ask: ((at: LatLng) => Promise<T[]>) | undefined, at: LatLng, every?: number): T[] {
  const [found, setFound] = useState<T[]>([])
  const on = ask !== undefined
  useEffect(() => {
    if (!ask) return
    let gone = false
    const get = () => { ask(at).then((f) => { if (!gone) setFound(f) }, (e: unknown) => { if (!gone) console.warn('Map overlay', e) }) }
    get()
    const timer = every ? setInterval(get, every) : undefined
    return () => {
      gone = true
      clearInterval(timer)
    }
  }, [ask, at, every])
  return useMemo(() => (on ? found : []), [on, found])
}
/** The text of what the pointer is on. */
function useHover(layer: string): { at: LngLat; text: string } | undefined {
  const map = useMap()
  const [tip, setTip] = useState<{ at: LngLat; text: string }>()
  useEffect(() => {
    const move = (e: MapLayerMouseEvent) => {
      const text = e.features?.[0]?.properties.text as string | undefined
      setTip(text ? { at: e.lngLat, text } : undefined)
    }
    const leave = () => { setTip(undefined) }
    map.on('mousemove', layer, move)
    map.on('mouseleave', layer, leave)
    return () => {
      map.off('mousemove', layer, move)
      map.off('mouseleave', layer, leave)
    }
  }, [map, layer])
  return tip
}

/** TP GMapMarkerAirport: it is 50 by 50 pixels to the pointer, however large its circle. */
const AIRPORT = 25
/** The airport the pointer is on. */
function useAirportHover(list: readonly Airport[]): { at: LngLat; text: string } | undefined {
  const map = useMap()
  const [tip, setTip] = useState<Airport>()
  useEffect(() => {
    setTip(undefined)
    if (!list.length) return
    const move = ({ point }: { point: { x: number; y: number } }) => {
      setTip(list.find((a) => {
        const p = map.project(a)
        return Math.abs(p.x - point.x) <= AIRPORT && Math.abs(p.y - point.y) <= AIRPORT
      }))
    }
    const leave = () => { setTip(undefined) }
    map.on('mousemove', move)
    map.on('mouseout', leave)
    return () => {
      map.off('mousemove', move)
      map.off('mouseout', leave)
    }
  }, [map, list])
  return useMemo(() => tip && { at: tip, text: tip.name }, [tip])
}

/** What the sky and the ground allow: airports, no-fly zones and US TFRs, each by its setting. PLAN has the airports always, as TP does. */
export function Airspace({ plan = false }: { plan?: boolean }) {
  const airports = useSetting('showairports', true)[0], zones = useSetting('ShowNoFly', true)[0], tfrs = useSetting('showtfr', true)[0]
  const map = useMap()
  // the aircraft are asked for around it where no vehicle says where it is
  const center = useCenter(1000)
  useEffect(() => { void link.call('traffic.center', { lat: center.lat, lng: center.lng }).catch(() => {}) }, [center, map])
  return <>
    <AirportsLayer on={airports || plan} />
    <NoFlyLayer on={zones} />
    <TfrLayer on={tfrs} />
  </>
}

const airportLayers = [{ id: 'airports', type: 'fill' as const, minzoom: 2, paint: { 'fill-color': slot('map.airspace.airport'), 'fill-opacity': 25 / 255 } }]
const airportsAt = ({ lat, lng }: LatLng) => link.call('airports.near', { lat, lng })
/** TP GMapMarkerAirport */
export function AirportsLayer({ on }: { on: boolean }) {
  const list = useAround<Airport>(on ? airportsAt : undefined, useCenter(20_000))
  const data = useMemo(() => collection(list.map((a) => polygonFeature(circlePoints(a, a.radius), {}))), [list])
  const tip = useAirportHover(list)
  return <><GeoLayer id="airports" data={data} layers={airportLayers} />{tip && <Tip {...tip} />}</>
}

const zoneLayers = [
  { id: 'nofly', type: 'fill' as const, filter: ['==', ['geometry-type'], 'Polygon'] as never, paint: { 'fill-color': slot('map.airspace.zone'), 'fill-opacity': 30 / 255 } },
  { id: 'nofly-line', type: 'line' as const, paint: { 'line-color': slot('map.airspace.zoneLine'), 'line-width': 2 } },
]
/** TP NoFly.cs. Near Hong Kong it asks, once, whether to fetch its zones. */
export function NoFlyLayer({ on }: { on: boolean }) {
  const center = useCenter(5000)
  const [asked] = useSetting('hknfzshowask', false)
  const [show] = useSetting('hknfzshow', true)
  const [force] = useSetting('hknfzforceshow', false)
  const near = on && nearHongKong(center)
  useEffect(() => {
    if (!near || asked) return
    writeSetting('hknfzshowask', true)
    void confirm({ title: 'NoFly Zones', text: 'Show Hong Kong No fly zones?', action: 'Yes' }).then((yes) => {
      writeSetting('hknfzshow', yes)
      writeSetting('hknfzforceshow', yes)
    })
  }, [near, asked])
  const hongKong = asked && show && force
  const ask = useMemo(() => (on ? async ({ lat, lng }: LatLng) => link.call('nofly.zones', { lat, lng, dataDir: await dataDir(), hongKong }) : undefined), [on, hongKong])
  const list = useAround<NoFlyZone>(ask, center)
  const data = useMemo(() => collection(list.map((z) => (z.area ? polygonFeature : lineFeature)(z.points, { text: [z.name, z.description.replace(/<[^>]*>/g, ' ').slice(0, 300)].filter(Boolean).join('\n') }))), [list])
  const tip = useHover('nofly')
  return <><GeoLayer id="nofly" data={data} layers={zoneLayers} />{tip && <Tip {...tip} />}</>
}

const tfrColor = ['case', ['get', 'now'], slot('map.airspace.active'), slot('map.airspace.scheduled')] as never
const tfrLayers = [
  { id: 'tfr', type: 'fill' as const, layout: { 'fill-sort-key': ['case', ['get', 'now'], 1, 0] as never }, paint: { 'fill-color': tfrColor, 'fill-opacity': 30 / 255 } },
  { id: 'tfr-line', type: 'line' as const, layout: { 'line-sort-key': ['case', ['get', 'now'], 1, 0] as never }, paint: { 'line-color': tfrColor, 'line-width': 3 } },
]
const until = (t: number | undefined) => (t === undefined ? '' : new Date(t).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' }))
export function tfrFeatures(notices: readonly TfrNotice[], now: number) {
  return collection(notices.flatMap((n) => n.areas.filter((a) => !isOver(a, now)).map((a) => {
    const active = inEffect(a, now), start = until(a.windows[0]?.start), end = until(a.windows.at(-1)?.end)
    return polygonFeature(a.points, { now: active, text: [`TFR ${n.id}`, active ? 'In effect' : 'Scheduled', start && `From ${start}`, end && `Until ${end}`].filter(Boolean).join('\n') })
  })))
}
/** TP NoFly/TfrLayer.cs: the ones in effect red, over the scheduled ones in orange; gone once they are over. */
export function TfrLayer({ on }: { on: boolean }) {
  const ask = useMemo(() => (on ? async ({ lat, lng }: LatLng) => (await link.call('tfr.notices', { lat, lng, dataDir: await dataDir() })).notices : undefined), [on])
  const list = useAround<TfrNotice>(ask, useCenter(50_000), 30_000)
  // the list is new every 30 s, and so is what is in effect
  const data = useMemo(() => tfrFeatures(list, Date.now()), [list])
  const tip = useHover('tfr')
  return <><GeoLayer id="tfr" data={data} layers={tfrLayers} />{tip && <Tip {...tip} />}</>
}

/** Where the TFRs shown are from, for the map's settings. */
export function TfrStatus() {
  const [text, setText] = useState('')
  useEffect(() => {
    const ask = async () => {
      // a place in the sea: it only says how those held are
      setText((await link.call('tfr.notices', { lat: 0, lng: 0, dataDir: await dataDir() })).status)
    }
    void ask().catch(() => {})
    const timer = setInterval(() => { void ask().catch(() => {}) }, 5000)
    return () => { clearInterval(timer) }
  }, [])
  return text ? <p className="s12 t3">{text}</p> : null
}
