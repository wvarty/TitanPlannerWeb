/** A KML or KMZ drawn over the map, to see and not to fly. TP FlightPlanner.cs kMLOverlayToolStripMenuItem_Click, processKML. */
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { openKml, readKmlOverlay, type KmlOverlay } from '@tgcs/core/mission/kml.ts'
import type { LatLng } from '@tgcs/core/mission/geodesy.ts'
import { confirm, showError, showMessage } from '../components/index.ts'
import { collection, GeoLayer, lineFeature, MapMarker, polygonFeature, useInView, useMap } from '../map/index.ts'
import { desktop } from '../stores/index.ts'
import { plan } from './context.ts'
import { fit } from './view.ts'

interface Shown extends KmlOverlay {
  /** on the FLY map too */
  fly: boolean
  /** object URLs by the image's path */
  pictures: Record<string, string>
}
const useOverlays = create<{ shown: readonly Shown[] }>(() => ({ shown: [] }))
export const hasKmlOverlays = (): boolean => useOverlays.getState().shown.length > 0
export function clearKmlOverlays(): void {
  for (const o of useOverlays.getState().shown) for (const url of Object.values(o.pictures)) URL.revokeObjectURL(url)
  useOverlays.setState({ shown: [] })
}
export async function showKmlOverlay(): Promise<void> {
  try {
    const found = await desktop.call('file.openFiles', { title: 'KML Overlay', filters: [{ name: 'Google Earth KML', extensions: ['kml', 'kmz'] }], multiple: false })
    const file = found?.files[0]
    if (!file) return
    const { kml, files } = openKml(file.data)
    const overlay = readKmlOverlay(kml)
    const places: LatLng[] = [...overlay.polygons, ...overlay.routes].flatMap((l) => l.points).concat(overlay.labels, overlay.images.flatMap((i) => i.corners))
    if (!places.length) return await showMessage('KML Overlay', `There is nothing to draw in ${file.name}.`)
    const pictures = Object.fromEntries(overlay.images.flatMap(({ image }) => {
      const data = files[image] ?? files[image.replace(/^\.?\//, '')]
      return data ? [[image, URL.createObjectURL(new Blob([data.slice()]))]] : []
    }))
    const fly = await confirm({ title: 'Load data', text: 'Do you want to load this into the flight data screen?', action: 'Yes', cancel: 'No' })
    useOverlays.setState((s) => ({ shown: [...s.shown, { ...overlay, fly, pictures }] }))
    const { map } = plan()
    if (map && await confirm({ title: 'Zoom To', text: `Zoom to ${file.name}?`, action: 'Yes', cancel: 'No' })) fit(map, places)
    const missing = overlay.images.filter((i) => !pictures[i.image])
    if (missing.length) await showMessage('KML Overlay', `${missing.length === 1 ? 'An image' : `${missing.length} images`} of the file can't be shown: only the images inside a KMZ are.`)
  } catch (e) {
    await showError('The KML could not be loaded', e)
  }
}

const layers = [{ id: 'kml', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as never, 'line-width': ['get', 'width'] as never } }]
/** `fly`: the FLY map, which has only those it was asked to. */
export function KmlLayer({ fly = false }: { fly?: boolean }) {
  const all = useOverlays((s) => s.shown)
  const shown = useMemo(() => all.filter((o) => !fly || o.fly), [all, fly])
  const data = useMemo(() => collection(shown.flatMap((o) => [
    ...o.polygons.map((l) => polygonFeature(l.points, { color: l.color, width: l.width })), ...o.routes.map((l) => lineFeature(l.points, { color: l.color, width: l.width })),
  ])), [shown])
  const inView = useInView()
  if (!shown.length) return null
  return (
    <>
      {shown.flatMap((o, n) => o.images.map((i, k) => o.pictures[i.image] && <Picture key={`${n}:${k}`} id={`kml-image-${n}-${k}`} url={o.pictures[i.image]!} corners={i.corners} />))}
      <GeoLayer id="kml" data={data} layers={layers} />
      {shown.flatMap((o) => o.labels).filter(inView).slice(0, 300).map((l, i) => <MapMarker key={i} at={l} z={0}><div className="wpm poi ghost"><i />{l.text}</div></MapMarker>)}
    </>
  )
}
function Picture({ id, url, corners: [ll, lr, ur, ul] }: { id: string; url: string; corners: KmlOverlay['images'][number]['corners'] }) {
  const map = useMap()
  useEffect(() => {
    const at = (p: LatLng): [number, number] => [p.lng, p.lat]
    map.addSource(id, { type: 'image', url, coordinates: [at(ul), at(ur), at(lr), at(ll)] })
    map.addLayer({ id, type: 'raster', source: id }, map.getLayer('kml') ? 'kml' : undefined)
    return () => {
      try {
        if (map.getLayer(id)) map.removeLayer(id)
        if (map.getSource(id)) map.removeSource(id)
      } catch { /* the map went first */ }
    }
  }, [map, id, url, ll, lr, ur, ul])
  return null
}
