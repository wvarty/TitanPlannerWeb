import { useMemo } from 'react'
import { missionLegs } from '@tpn/core/mission/estimate.ts'
import type { MissionItem } from '@tpn/core/mission/item.ts'
import { missionOverlay } from '@tpn/core/mission/overlay.ts'
import type { LatLngAlt } from '@tpn/core/state/geo.ts'
import type { VehicleClass } from '@tpn/core/state/current-state.ts'
import { cx } from '../../components/cx.ts'
import { ActiveLine, collection, FenceLayer, GeoLayer, lineFeature, FlownPart, MapMarker, MissionLayer, RallyLayer } from '../../map/index.ts'
import { legacyOverlay } from '../../map/legacy.ts'
import { useField, useItems, useParam, useSelectedVehicle, useSetting, useUnits } from '../../stores/index.ts'
import { goToWaypoint } from './commands.tsx'
import { slot } from '../../theme/tokens.ts'

const nowhere: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
/** The vehicle's mission: its home, and its items with waypoint 1 first. */
function useMission(): { home: LatLngAlt | undefined; items: MissionItem[] } {
  const known = useItems(0)
  const own = useField<LatLngAlt>('HomeLocation', nowhere), planned = useField<LatLngAlt>('PlannedHomeLocation', nowhere)
  return useMemo(() => {
    const first = known.find((k) => k.seq === 0)?.item
    // TP: the vehicle's home, or before it has one, the mission's
    const home = [own, first, planned].find((h) => h && (h.lat !== 0 || h.lng !== 0))
    return { home: home && { lat: home.lat, lng: home.lng, alt: home.alt }, items: known.filter((k) => k.seq > 0).map((k) => k.item) }
  }, [known, own, planned])
}
const useRadius = (names: [string, string]): number => {
  const [a, b] = [useParam(names[0])?.value, useParam(names[1])?.value]
  return a ?? b ?? 0
}

const guidedLayers = [{ id: 'guided', type: 'line' as const, paint: { 'line-color': slot('map.guided'), 'line-width': 3 } }]
/** The vehicle's mission, fence, rally points and where Guided takes it. TP FlightData.cs mainloop, WPOverlay2.cs. */
export function MissionOnMap() {
  const { home, items } = useMission()
  const fence = useItems(1), rally = useItems(2)
  const vehicleClass = useField<VehicleClass>('vehicleClass', 'Copter')
  const wpno = useField('wpno', 0), mode = useField('mode', '')
  const units = useUnits()
  const [click] = useSetting('Map2D_ClickWaypointGoThere', true)
  const copterRadius = useRadius(['WP_RADIUS_M', 'WPNAV_RADIUS'])
  const planeRadius = useRadius(['WP_RADIUS', 'WP_RADIUS'])
  const metric = useParam('WP_RADIUS_M') !== undefined
  // WPNAV_RADIUS is in centimeters, the others in meters
  const wpRadius = vehicleClass === 'Copter' ? (metric ? copterRadius : copterRadius / 100) : planeRadius
  const loiterRadius = useRadius(['WP_LOITER_RAD', 'WP_LOITER_RAD'])
  const [now] = useSetting('UseWPOverlay2', true)
  const overlay = useMemo(() => {
    const all = missionOverlay(home, items, { vehicle: vehicleClass, wpRadius, loiterRadius, units })
    return now ? all : legacyOverlay(all, home, items)
  }, [home, items, vehicleClass, wpRadius, loiterRadius, units, now])
  const fenceItems = useMemo(() => fence.map((f) => f.item), [fence]), rallyItems = useMemo(() => rally.map((r) => r.item), [rally])
  const guided = useSelectedVehicle()?.guided
  const lat = useField('lat', 0), lng = useField('lng', 0)
  const target = guided && mode.toLowerCase() === 'guided' && (guided.lat !== 0 || guided.lng !== 0) ? guided : undefined
  const here = useMemo(() => ({ lat, lng }), [lat, lng])
  const line = useMemo(() => collection(target && (lat !== 0 || lng !== 0) ? [lineFeature([{ lat, lng }, target])] : []), [target, lat, lng])
  const altitude = (i: MissionItem) => `Alt: ${(i.alt * units.alt.multiplier).toFixed(0)} ${units.alt.name}`
  // Only in Auto is a waypoint being flown to (TP MissionProgress.cs, as the strip over the map): in another mode the vehicle still
  // says a waypoint's number, and nothing here is drawn by it
  const flying = mode.toLowerCase() === 'auto' && wpno > 0, current = flying ? wpno : 0
  return (
    <>
      <FenceLayer items={fenceItems} home={home} />
      <MissionLayer overlay={overlay} plain={!now} {...(flying && { current })} {...(click && { onClick: (n: number) => { if (n > 0) void goToWaypoint(n) } })} />
      <FlownPart overlay={overlay} current={current} at={here} />
      <ActiveLine overlay={overlay} current={current} at={here} />
      <RallyLayer items={rallyItems} altitude={altitude} />
      <GeoLayer id="guided" data={line} layers={guidedLayers} />
      {target && <MapMarker at={target} z={2}><div className="wpm active" role="img" aria-label="Guided target" data-tip={`Guided Mode\n${altitude(target)}`}>G</div></MapMarker>}
    </>
  )
}

/** The mission's waypoints along the top, with how far along it is. TP MissionProgress.cs: only in Auto is a leg under way. */
export function MissionProgressBar() {
  const { home, items } = useMission()
  const wpno = useField('wpno', 0), left = useField('wp_dist', 0), mode = useField('mode', '')
  const unit = useUnits().dist
  const [shown] = useSetting('Map2D_ShowMissionProgress', true)
  const { legs, ends, along } = useMemo(() => missionLegs(home, items, wpno), [home, items, wpno])
  const total = legs.reduce((a, b) => a + b, 0)
  if (!shown || items.length === 0 || total === 0) return null
  const flying = mode.toLowerCase() === 'auto' && wpno > 0
  const done = flying ? Math.max(0, Math.min(total, along - left)) : 0
  const starts = legs.map((_, i) => legs.slice(0, i + 1).reduce((a, b) => a + b, 0))
  const text = (m: number) => {
    const d = m * unit.multiplier
    return unit.name === 'm' && d >= 10_000 ? `${(d / 1000).toFixed(1)} km` : `${d.toFixed(0)} ${unit.name}`
  }
  // more than fit are left out, not squeezed: the bar alone then
  const points = starts.length <= 24 ? starts : []
  // a point has its number where it doesn't lie on the one before
  const numbered = new Set<number>()
  points.reduce((before, at, i) => (at - before < total * 0.07 ? before : (numbered.add(i), at)), -total)
  return (
    <div className="pill fly-progress" data-part="mission-strip" role="progressbar" aria-label="Mission progress" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(done)}>
      <span className="cap">Mission</span>
      <div className="line" data-part="mission-line">
        <i style={{ width: `${(done / total) * 100}%` }} />
        {points.map((at, i) => <b key={i} data-part="mission-mark" data-state={flying && done >= at ? 'done' : flying && ends[i] === wpno ? 'next' : 'ahead'} className={cx(done >= at && flying && 'done', flying && ends[i] === wpno && 'next', numbered.has(i) && 'num')} style={{ left: `${(at / total) * 100}%` }}>{numbered.has(i) && (ends[i] || 'H')}</b>)}
        {flying && <em data-part="mission-vehicle" style={{ left: `${(done / total) * 100}%` }} />}
      </div>
      <span className="n nw s12">{text(done)} / {text(total)}</span>
    </div>
  )
}
