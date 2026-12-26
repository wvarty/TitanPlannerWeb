import { LngLatBounds } from 'maplibre-gl'
import { useEffect, useMemo, useState } from 'react'
import type { LogCommand, LogTrack, TrackPoint } from '@tgcs/core/logs/query.ts'
import { useStore, type StoreApi } from 'zustand'
import { cx } from '../components/index.ts'
import { collection, GeoLayer, lineFeature, MapMarker, MapView, useMap, ZoomRail, type LngLat } from '../map/index.ts'
import { nearestPlace, nearestPoint } from './model.ts'
import { css, slot } from '../theme/tokens.ts'

export interface LogPlaces { tracks: LogTrack[]; photos: TrackPoint[]; missions: LogCommand[][] }
export interface Cursor { /** ms, under the pointer or picked */ at?: number | undefined }
/** one for each GPS and the position worked out from them */
const colors = ['map.log.line1', 'map.log.line2', 'map.log.line3', 'map.log.line4', 'map.log.line5', 'map.log.line6'] as const
const trackColor = (i: number) => colors[i % colors.length]!
type Layers = Parameters<typeof GeoLayer>[0]['layers']
const round = { 'line-join': 'round', 'line-cap': 'round' }
const layers = [
  { id: 'lb-mission', type: 'line', filter: ['==', ['get', 'kind'], 'mission'], paint: { 'line-color': slot('map.log.mission'), 'line-opacity': 0.7, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
  { id: 'lb-all', type: 'line', filter: ['==', ['get', 'kind'], 'all'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.35, 'line-width': 2 } },
  { id: 'lb-case', type: 'line', filter: ['==', ['get', 'kind'], 'now'], layout: round, paint: { 'line-color': slot('map.casing'), 'line-opacity': 0.45, 'line-width': 5 } },
  { id: 'lb-now', type: 'line', filter: ['==', ['get', 'kind'], 'now'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 2.5 } },
  { id: 'lb-photos', type: 'circle', filter: ['==', ['get', 'kind'], 'photo'], paint: { 'circle-radius': 3.5, 'circle-color': slot('map.log.photo'), 'circle-stroke-color': slot('map.casing'), 'circle-stroke-width': 1 } },
] as unknown as Layers

/** Where the vehicle was: all of it faintly, what the graph shows brightly, and a mark where the graph's pointer is. A press goes to that moment. */
export function LogMap({ places, view, cursor, onPick }: { places: LogPlaces; view: readonly [number, number] | undefined; cursor: StoreApi<Cursor>; onPick(ms: number): void }) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const shown = useMemo(() => places.tracks.map((t, i) => ({ ...t, color: slot(trackColor(i)) })).filter((t) => !hidden.has(t.source)), [places, hidden])
  const data = useMemo(() => collection([
    ...places.missions.map((m) => lineFeature(m.filter((c) => c.lat !== 0 && c.lng !== 0 && c.seq > 0), { kind: 'mission' })),
    ...shown.map((t) => lineFeature(t.points, { kind: view ? 'all' : 'now', color: t.color })),
    ...(view ? shown.map((t) => lineFeature(t.points.filter((p) => p.timeMs >= view[0] && p.timeMs <= view[1]), { kind: 'now', color: t.color })) : []),
    ...places.photos.map((p): GeoJSON.Feature => ({ type: 'Feature', properties: { kind: 'photo' }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })),
  ].filter((f) => f.geometry.type !== 'LineString' || f.geometry.coordinates.length > 1)), [places, shown, view])
  const none = places.tracks.length === 0
  return (
    <div className="col grow lb-map">
      <MapView remember="LogBrowseMap" label="Where the vehicle was" onClick={(at) => {
        const p = nearestPlace(shown.flatMap((t) => t.points), at)
        if (p) onPick(p.timeMs)
      }}>
        <Fit tracks={places.tracks} />
        <GeoLayer id="lb" data={data} layers={layers} />
        <Here track={shown.at(-1)} cursor={cursor} />
        <ZoomRail />
      </MapView>
      <div className="keys">
        {none ? <span className="pill s12">This log has no position</span> : places.tracks.map((t, i) => (
          <button key={t.source} type="button" className={cx('pill s11 b', hidden.has(t.source) && 'off')} aria-pressed={!hidden.has(t.source)} onClick={() => {
            const next = new Set(hidden)
            if (!next.delete(t.source)) next.add(t.source)
            setHidden(next)
          }}><i style={{ background: css(trackColor(i)) }} />{t.source}</button>
        ))}
      </div>
    </div>
  )
}
function Fit({ tracks }: { tracks: LogTrack[] }) {
  const map = useMap()
  useEffect(() => {
    const points = tracks.flatMap((t) => t.points)
    if (points.length) map.fitBounds(points.reduce((b, p) => b.extend([p.lng, p.lat]), new LngLatBounds()), { padding: 40, maxZoom: 18, animate: false })
  }, [map, tracks])
  return null
}
function Here({ track, cursor }: { track: LogTrack | undefined; cursor: StoreApi<Cursor> }) {
  const at = useStore(cursor, (c) => c.at)
  const p: LngLat | undefined = at === undefined || !track ? undefined : track.points[nearestPoint(track.points, at)]
  return p ? <MapMarker at={p}><i className="lb-here" /></MapMarker> : null
}
