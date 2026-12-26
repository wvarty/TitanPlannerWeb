import { useEffect } from 'react'
import { useField, useItems, useParams, useSelectedVehicle, useSetting, useUnits } from '../stores/index.ts'
import type { LatLngAlt } from '@tgcs/core/state/geo.ts'
import { editor, usePlanScreen, vehicleClassOf } from './context.ts'
import { extraCommands, setPlanSettings } from './state.ts'

/** TP setWPParams: meters, from the first of the names the vehicle has. */
export function radiiOf(param: (name: string) => number | undefined): { wpRadius?: number; loiterRadius?: number } {
  const cm = param('WPNAV_RADIUS')
  const wp = param('WP_RADIUS_M') ?? (cm === undefined ? param('WP_RADIUS') : cm / 100)
  const loiter = param('LOITER_RADIUS') ?? param('WP_LOITER_RAD')
  return { ...(wp !== undefined && { wpRadius: wp }), ...(loiter !== undefined && { loiterRadius: loiter }) }
}
const nowhere: LatLngAlt = { lat: 0, lng: 0, alt: 0 }
const real = (p: LatLngAlt | undefined): p is LatLngAlt => !!p && p.lat !== 0 && p.lng !== 0

const samePlace = (a: LatLngAlt | undefined, b: LatLngAlt | undefined) => a === b || (!!a && !!b && a.lat === b.lat && a.lng === b.lng && a.alt === b.alt)

/**
 * Whether the plan's home goes with the vehicle's. A disarmed ArduPilot moves its home along with every GPS fix, so one that was
 * placed, typed or loaded since the vehicle was chosen stays, until the vehicle arms. TP takes the vehicle's as the screen is
 * opened and as it arms: FlightPlanner.cs updateHome, MainV2.cs.
 */
export function homeFollower() {
  let key: string | undefined, wasArmed = false
  /** the plan's home when it last went with the vehicle */
  let mine: LatLngAlt | undefined
  return (vehicle: { key: string; armed: boolean; home: LatLngAlt | undefined }, plan: LatLngAlt | undefined): LatLngAlt | undefined => {
    if (vehicle.key !== key || (vehicle.armed && !wasArmed)) mine = plan
    key = vehicle.key
    wasArmed = vehicle.armed
    const { home } = vehicle
    if (home && samePlace(home, plan)) mine = plan
    if (!home || samePlace(home, plan) || (plan && !samePlace(plan, mine))) return undefined
    return (mine = { lat: home.lat, lng: home.lng, alt: home.alt })
  }
}
const follower = homeFollower()
// the last the plan has taken, so that coming back to the screen doesn't take them again over what was typed since
let radiiTaken = ''

/** Has the plan follow the vehicle and the settings while the screen is shown. Nothing here is sent. */
export function PlanSync() {
  const units = useUnits()
  const vehicle = useSelectedVehicle()
  const [labels] = useSetting('PlannerExtraCommand', ''), [ids] = useSetting('PlannerExtraCommandIDs', '')
  useEffect(() => editor.configure({ units, extraCommands: extraCommands(labels, ids) ?? { labels: {}, ids: {} } }), [units, labels, ids])

  const vehicleClass = vehicle && vehicleClassOf(vehicle)
  useEffect(() => {
    if (!vehicleClass || vehicleClass === 'Unknown') return
    usePlanScreen.setState({ vehicleClass })
    editor.configure({ vehicle: vehicleClass })
  }, [vehicleClass])

  const mission = useItems(0), fence = useItems(1), rally = useItems(2)
  useEffect(() => editor.setVehicleItems(0, mission.filter((k) => k.seq > 0).map((k) => k.item)), [mission])
  useEffect(() => editor.setVehicleItems(1, fence.map((k) => k.item)), [fence])
  useEffect(() => editor.setVehicleItems(2, rally.map((k) => k.item)), [rally])

  const own = useField<LatLngAlt>('HomeLocation', nowhere), planned = useField<LatLngAlt>('PlannedHomeLocation', nowhere)
  const armed = useField<boolean>('armed', false)
  useEffect(() => {
    // the planned one is this plan's own, as it was sent to the link host
    const home = real(own) ? own : !editor.home && real(planned) ? planned : undefined
    const next = vehicle && follower({ key: vehicle.key, armed, home }, editor.home)
    if (next) editor.followHome(next)
  }, [vehicle, own, planned, armed])

  const params = useParams()
  const radii = vehicle && JSON.stringify([vehicle.key, radiiOf((n) => params.get(n)?.value)])
  useEffect(() => {
    if (!radii || radii === radiiTaken) return
    radiiTaken = radii
    const [, found] = JSON.parse(radii) as [string, ReturnType<typeof radiiOf>]
    if (Object.keys(found).length) setPlanSettings(found)
  }, [radii])
  return null
}
