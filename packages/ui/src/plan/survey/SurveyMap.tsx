/** The survey over the map: its area, whose corners can be dragged, the lines, the photos and the ground they cover. */
import { useEffect, useMemo, useState } from 'react'
import { LngLatBounds } from 'maplibre-gl'
import { distanceOf, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import { distanceText } from '@tgcs/core/mission/polygons.ts'
import { collection, GeoLayer, lineFeature, MapMarker, MapView, polygonFeature, useMap, ZoomRail, type LngLat } from '../../map/index.ts'
import { useSetting } from '../../stores/index.ts'
import { css, slot } from '../../theme/tokens.ts'

export interface Shown {
  boundary: boolean
  lines: boolean
  waypoints: boolean
}
interface Props {
  area: LatLng[]
  /** Closed, or a line as a corridor and a face's foot are */
  closed: boolean
  onArea(area: LatLng[]): void
  paths: readonly (readonly LatLng[])[]
  waypoints: readonly LatLng[]
  photos: readonly LatLng[]
  footprints: readonly (readonly LatLng[])[]
  shown: Shown
  feet: boolean
}
const point = (p: LngLat, n: number): GeoJSON.Feature => ({ type: 'Feature', properties: { n }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })

/** Each photo's ground in a color of its own. TP GridUI.cs. */
const footprintColor = (a: number): string => `rgb(${250 - ((a * 5) % 240)},${250 - ((a * 3) % 240)},${250 - ((a * 9) % 240)})`

function Fit({ area }: { area: readonly LatLng[] }) {
  const map = useMap()
  const [first] = useState(area)
  useEffect(() => {
    const b = new LngLatBounds()
    for (const p of first) b.extend([p.lng, p.lat])
    if (!b.isEmpty()) map.fitBounds(b, { padding: 60, animate: false, maxZoom: 20 })
  }, [map, first])
  return null
}
function Layers({ area, closed, onArea, paths, waypoints, photos, footprints, shown, feet, pointer }: Props & { pointer: LngLat | undefined }) {
  const map = useMap()
  const [drag, setDrag] = useState<LatLng[]>()
  const outline = drag ?? area
  const boundary = useMemo(() => collection(shown.boundary && outline.length > 1 ? [closed ? polygonFeature(outline) : lineFeature(outline)] : []), [outline, closed, shown.boundary])
  const lines = useMemo(() => collection(shown.lines ? paths.filter((p) => p.length > 1).map((p) => lineFeature(p)) : []), [paths, shown.lines])
  const dots = useMemo(() => collection(shown.waypoints ? waypoints.map(point) : []), [waypoints, shown.waypoints])
  const taken = useMemo(() => collection(photos.map(point)), [photos])
  const ground = useMemo(() => collection(footprints.map((f, a) => polygonFeature(f, { color: footprintColor(a) }))), [footprints])
  const start = paths[0]?.[0]
  const end = paths.at(-1)?.at(-1)
  // TP says how long the line under the pointer is
  const hover = useMemo(() => {
    if (!pointer || !shown.lines) return undefined
    const at = map.project([pointer.lng, pointer.lat])
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [map.project([path[i - 1]!.lng, path[i - 1]!.lat]), map.project([path[i]!.lng, path[i]!.lat])]
        const long = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
        const t = long === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / long))
        if (Math.hypot(a.x + t * (b.x - a.x) - at.x, a.y + t * (b.y - a.y) - at.y) < 6) return distanceOf(path[i - 1]!, path[i]!)
      }
    return undefined
  }, [map, pointer, paths, shown.lines])
  return (
    <>
      <GeoLayer id="survey-ground" data={ground} layers={[{ id: 'survey-ground-l', type: 'line', paint: { 'line-color': ['case', ['>', slot('map.survey.groundByPhoto'), 0], ['get', 'color'], slot('map.survey.ground')] as never, 'line-width': 1 } }, { id: 'survey-ground-f', type: 'fill', paint: { 'fill-color': slot('map.survey.ground'), 'fill-opacity': slot('map.survey.groundFill') as never } }]} />
      <GeoLayer id="survey-area" data={boundary} layers={[{ id: 'survey-area-l', type: 'line', paint: { 'line-color': slot('map.survey.area'), 'line-width': slot('map.survey.areaWidth') as never } }]} />
      <GeoLayer id="survey-lines" data={lines} layers={[{ id: 'survey-lines-b', type: 'line', paint: { 'line-color': slot('map.casing'), 'line-opacity': ['case', ['>', slot('map.survey.casingWidth'), 0], 0.5, 0] as never, 'line-width': ['+', slot('map.survey.lineWidth'), slot('map.survey.casingWidth')] as never } }, { id: 'survey-lines-l', type: 'line', paint: { 'line-color': slot('map.survey.line'), 'line-width': slot('map.survey.lineWidth') as never } }]} />
      <GeoLayer id="survey-photos" data={taken} layers={[{ id: 'survey-photos-c', type: 'circle', paint: { 'circle-radius': 2.5, 'circle-color': slot('map.survey.photo') } }]} />
      <GeoLayer id="survey-dots" data={dots} layers={[{ id: 'survey-dots-c', type: 'circle', paint: { 'circle-radius': 3.5, 'circle-color': slot('map.survey.dot'), 'circle-stroke-color': slot('map.casing'), 'circle-stroke-width': 1 } }]} />
      {shown.boundary && outline.map((p, i) => (
        <MapMarker key={i} at={p} draggable z={3} onDrag={(at) => { setDrag(area.map((c, j) => (j === i ? { lat: at.lat, lng: at.lng } : c))) }} onDrop={(at) => {
          setDrag(undefined)
          onArea(area.map((c, j) => (j === i ? { lat: at.lat, lng: at.lng } : c)))
        }}><span className="survey-corner" data-tip={`Corner ${i + 1}`} /></MapMarker>
      ))}
      {shown.lines && start && <MapMarker at={start} z={4}><span className="survey-end" data-tip="Start" style={{ background: css('map.survey.start') }} /></MapMarker>}
      {shown.lines && end && <MapMarker at={end} z={4}><span className="survey-end" data-tip="End" style={{ background: css('map.survey.end') }} /></MapMarker>}
      {hover !== undefined && <div className="survey-note">Line: {distanceText(hover, feet)}</div>}
      <ZoomRail />
    </>
  )
}
export function SurveyMap(props: Props) {
  const [provider] = useSetting('MapType', '')
  const [pointer, setPointer] = useState<LngLat>()
  return <MapView provider={provider} remember="survey" label="Survey map" onPointer={setPointer}><Fit area={props.area} /><Layers {...props} pointer={pointer} /></MapView>
}
