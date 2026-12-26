import { useEffect, useMemo, useState } from 'react'
import { gatherPhotos, MOST_ROLL, OVERLAP_COLORS, overlapCounts, tiltedFootprint, type PhotoOnMap } from '@tgcs/core/grid/photos.ts'
import { covers, groundOn, latticeOver, postsOf, type Lattice } from '@tgcs/core/grid/terrain.ts'
import { collection, GeoLayer, polygonFeature, useMap } from '../../map/index.ts'
import { readParam, services, useSelectedVehicle, useSetting, useUnits } from '../../stores/index.ts'
import { recordPhotos, systemOf, usePhotos } from './photos.ts'
import { css, slot } from '../../theme/tokens.ts'

recordPhotos()
/** Footprints drawn without being pointed at. TP FlightData.cs */
const LAST = 4
const none: never[] = []

/** The photos taken by the selected aircraft, the ground of the last of them, and how often the ground is covered. */
export function PhotoLayer() {
  const vehicle = useSelectedVehicle()
  const map = useMap()
  const shots = usePhotos((s) => (vehicle ? s.shots[systemOf(vehicle)] : undefined)) ?? none
  const overlap = usePhotos((s) => s.overlap)
  // degrees, from Survey's camera. TP's names: h across the photo, v along it
  const [across] = useSetting('camera_fovh', 63)
  const [along] = useSetting('camera_fovv', 43)
  const alt = useUnits().alt
  const [hovered, setHovered] = useState<{ photo: PhotoOnMap; x: number; y: number }>()
  const photos = useMemo(() => gatherPhotos(shots, vehicle?.compid ?? 1, (vehicle ? readParam('CAM_MIN_INTERVAL', vehicle.key)?.value ?? 0 : 0) / 1000), [shots, vehicle])
  const ground = useLattice(photos)
  const footprints = useMemo(() => {
    if (!ground) return []
    return photos.map((p) => tiltedFootprint(p, across, along, ground))
  }, [photos, across, along, ground])
  const areas = useMemo(() => {
    const shown = new Set(photos.map((_, i) => i).slice(-LAST))
    if (hovered) shown.add(photos.indexOf(hovered.photo))
    return collection([...shown].flatMap((i) => (footprints[i] ? [polygonFeature(footprints[i])] : [])))
  }, [photos, footprints, hovered])
  const points = useMemo(() => collection(photos.map((p, i) => ({ type: 'Feature' as const, properties: { i, early: p.early }, geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] } }))), [photos])
  const dots = useMemo(() => (overlap ? collection(overlapCounts(footprints.filter((f, i) => f !== undefined && Math.abs(photos[i]!.roll) < MOST_ROLL) as { lat: number; lng: number }[][]).map((c) => ({
    type: 'Feature' as const, properties: { color: OVERLAP_COLORS[Math.min(c.count, OVERLAP_COLORS.length) - 1]! }, geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] },
  }))) : undefined), [overlap, footprints, photos])
  useEffect(() => {
    const move = (e: { point: { x: number; y: number } }) => {
      const hit = map.getLayer('photos-c') ? map.queryRenderedFeatures([e.point.x, e.point.y], { layers: ['photos-c'] })[0] : undefined
      const photo = hit && photos[Number(hit.properties['i'])]
      setHovered((was) => (photo ? { photo, x: e.point.x, y: e.point.y } : was && undefined))
    }
    map.on('mousemove', move)
    return () => { map.off('mousemove', move) }
  }, [map, photos])
  return (
    <>
      <GeoLayer id="photo-overlap" data={dots} layers={[{ id: 'photo-overlap-c', type: 'circle', paint: { 'circle-color': ['get', 'color'], 'circle-opacity': 0.55, 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, 1, 22, 180] } }]} />
      <GeoLayer id="photo-ground" data={areas} layers={[{ id: 'photo-ground-l', type: 'line', paint: { 'line-color': slot('map.photo.ground'), 'line-width': 1.5 } }, { id: 'photo-ground-f', type: 'fill', paint: { 'fill-color': slot('map.photo.ground'), 'fill-opacity': 0.08 } }]} />
      <GeoLayer id="photos" data={points} layers={[{ id: 'photos-c', type: 'circle', paint: { 'circle-radius': 5, 'circle-color': ['case', ['get', 'early'], slot('map.photo.early'), slot('map.photo.mark')] as never, 'circle-stroke-color': slot('map.casing'), 'circle-stroke-width': 1.5 } }]} />
      {hovered && (
        <div className="pill s12" style={{ position: 'absolute', left: hovered.x + 14, top: hovered.y + 10, height: 'auto', padding: '6px 10px', whiteSpace: 'pre', pointerEvents: 'none', zIndex: 10 }}>
          {`Photo\nAlt: ${(hovered.photo.alt * alt.multiplier).toFixed(0)} ${alt.name}\nNo: ${hovered.photo.image}\nRoll: ${hovered.photo.roll.toFixed(1)}°${hovered.photo.early ? '\nToo soon after the last' : ''}`}
        </div>
      )}
      {overlap && (
        <div className="pill s11 b fx g4" role="img" aria-label="Photos over each place, 1 to 8 and more" style={{ position: 'absolute', left: '50%', bottom: 12, transform: 'translateX(-50%)', padding: '4px 8px', zIndex: 10 }}>
          <span>Photos</span>
          {OVERLAP_COLORS.map((c, i) => <span key={c} style={{ background: c, color: [2, 4, 5].includes(i) ? css('map.waypoint.text') : css('map.label'), borderRadius: 'var(--r1)', padding: '0 6px' }}>{i + 1}{i === 7 ? '+' : ''}</span>)}
        </div>
      )}
    </>
  )
}
/** The ground under the photos. Until it is known they have no footprints: how high a photo was is above sea level. */
function useLattice(photos: readonly PhotoOnMap[]) {
  const [known, setKnown] = useState<{ lattice: Lattice; heights: (number | null)[] }>()
  useEffect(() => {
    if (photos.length === 0 || (known && covers(known.lattice, photos))) return
    const lattice = latticeOver(photos, 1000)
    if (!lattice) return
    let gone = false
    const timer = setTimeout(() => {
      services.call('elevation.at', { points: postsOf(lattice) }).then((heights) => { if (!gone) setKnown({ lattice, heights }) }, (e: unknown) => { console.warn('The terrain was not read', e) })
    }, 300)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [photos, known])
  return useMemo(() => {
    if (!known?.heights.some((h) => h !== null)) return undefined
    return groundOn(known.lattice, known.heights)
  }, [known])
}
