/** The flight, where its log has a photo, and the photos matched. TP georefimage.cs, its map. */
import { useEffect, useMemo } from 'react'
import { LngLatBounds } from 'maplibre-gl'
import type { GeotagMatch } from '@tgcs/core/api/services-geotag.ts'
import { collection, GeoLayer, MapView, polygonFeature, useMap, ZoomRail } from '../../map/index.ts'
import { useSetting } from '../../stores/index.ts'
import { slot } from '../../theme/tokens.ts'

const NEAR = 12
const point = (p: { lat: number; lng: number }, shown = false): GeoJSON.Feature => ({ type: 'Feature', properties: { shown }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })

function Layers({ match, shown, onPick }: Props) {
  const map = useMap()
  const path = useMemo(() => collection(match && match.path.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: match.path } }] : []), [match])
  const marks = useMemo(() => collection(match?.marks.map((m) => point(m)) ?? []), [match])
  const photos = useMemo(() => collection(match?.photos?.map((p) => point(p, p.path === shown)) ?? []), [match, shown])
  const ground = useMemo(() => collection((match?.photos ?? []).filter((p) => p.path === shown).map((p) => polygonFeature(p.footprint))), [match, shown])
  useEffect(() => {
    const b = new LngLatBounds()
    for (const p of match?.path ?? []) b.extend(p)
    for (const p of match?.photos ?? []) b.extend([p.lng, p.lat])
    if (!b.isEmpty()) map.fitBounds(b, { padding: 40, animate: false, maxZoom: 19 })
  }, [map, match])
  useEffect(() => {
    const pick = (e: { point: { x: number; y: number } }) => {
      let best: string | undefined
      let least = NEAR
      for (const p of match?.photos ?? []) {
        const at = map.project([p.lng, p.lat])
        const d = Math.hypot(at.x - e.point.x, at.y - e.point.y)
        if (d < least) [best, least] = [p.path, d]
      }
      if (best) onPick(best)
    }
    map.on('click', pick)
    return () => { map.off('click', pick) }
  }, [map, match, onPick])
  return (
    <>
      <GeoLayer id="geotag-ground" data={ground} layers={[{ id: 'geotag-ground-f', type: 'fill', paint: { 'fill-color': slot('map.geotag.ground'), 'fill-opacity': 0.15 } }, { id: 'geotag-ground-l', type: 'line', paint: { 'line-color': slot('map.geotag.ground'), 'line-width': 1.5 } }]} />
      <GeoLayer id="geotag-path" data={path} layers={[{ id: 'geotag-path-b', type: 'line', paint: { 'line-color': slot('map.casing'), 'line-width': 4, 'line-opacity': 0.5 } }, { id: 'geotag-path-l', type: 'line', paint: { 'line-color': slot('map.geotag.path'), 'line-width': 2 } }]} />
      <GeoLayer id="geotag-marks" data={marks} layers={[{ id: 'geotag-marks-c', type: 'circle', paint: { 'circle-radius': 6, 'circle-color': 'transparent', 'circle-stroke-color': slot('map.label'), 'circle-stroke-width': 1.5 } }]} />
      <GeoLayer id="geotag-photos" data={photos} layers={[{ id: 'geotag-photos-c', type: 'circle', paint: { 'circle-radius': ['case', ['get', 'shown'], 7, 4.5], 'circle-color': ['case', ['get', 'shown'], slot('map.geotag.chosen'), slot('map.geotag.photo')] as never, 'circle-stroke-color': slot('map.casing'), 'circle-stroke-width': 1 } }]} />
      <ZoomRail />
    </>
  )
}
interface Props { match: GeotagMatch | undefined; shown: string | undefined; onPick(path: string): void }
export function GeotagMap(props: Props) {
  const [provider] = useSetting('MapType', '')
  return <MapView provider={provider} remember="geotag" label="The flight and its photos"><Layers {...props} /></MapView>
}
