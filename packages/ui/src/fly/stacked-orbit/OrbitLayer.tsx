import { useMemo } from 'react'
import { circlePoints, collection, GeoLayer, MapMarker, polygonFeature } from '../../map/index.ts'
import { readParam } from '../../stores/index.ts'
import { orbitRadius } from './orbit.ts'
import { useOrbit } from './state.ts'
import { slot } from '../../theme/tokens.ts'

/** The stack's center on the FLY map, and the widest circle of the aircraft ticked. TP FlightData.cs DrawStackedOrbit. */
export function OrbitLayer() {
  const { center, ticked, open } = useOrbit()
  const data = useMemo(() => {
    if (!center || open === 0) return undefined
    const radius = Math.max(0, ...[...ticked].map((key) => orbitRadius((name) => readParam(name, key)?.value) ?? 0))
    return collection(radius > 0 ? [polygonFeature(circlePoints(center, radius))] : [])
  }, [center, ticked, open])
  return (
    <>
      <GeoLayer id="stacked-orbit" data={data} layers={[{ id: 'stacked-orbit-l', type: 'line', paint: { 'line-color': slot('map.orbit'), 'line-width': 2.5 } }]} />
      {center && open > 0 && <MapMarker at={center} z={3}><span className="pill s12 b" style={{ padding: '3px 8px', height: 'auto', fontFamily: "'Open Sans', sans-serif" }}>Stacked Orbit</span></MapMarker>}
    </>
  )
}
