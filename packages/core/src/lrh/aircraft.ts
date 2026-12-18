/**
 * The bingo levels of the aircraft as it is: which mission, cruise speed, RTL altitude, wind and battery go into
 * bingoPlan, and what to say about them. TP Controls/LRHDashboard.cs UpdateBingo and VehicleMission.
 */
import { formatFixed } from '../mission/dotnet.ts'
import type { LatLng, LatLngAlt } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import { missionProfile, type MissionProfile } from '../mission/profile.ts'
import { cellsFrom, chemistryNames, meanCellVoltage, type BatteryChemistry, type BatteryModel } from './battery.ts'
import { bingoPlan, type BingoResult } from './bingo.ts'
import type { Pps } from './pps.ts'
import { STEPS_NEEDED } from './resistance.ts'

/** The Bingo tab's settings */
export interface BatterySettings {
  chemistry: BatteryChemistry
  /** 0: worked out from the voltage */
  cells: number
  parallel: number
  cellMilliohm: number
  /** use the resistance the throttle steps give once there is one */
  liveResistance: boolean
}
export interface LiveAircraft extends LatLng {
  /** meters above sea level */
  altasl: number
  volts: number
  watts: number
  usedWh: number
  usedMah: number
  wpno: number
  windSpeed: number
  windFrom: number
}
export interface PlannedMission { home: LatLngAlt | undefined; items: readonly MissionItem[] }
export interface AircraftBingo {
  result: BingoResult
  /** "Vehicle mission · 6S1P Li-ion ... · cruise 18.0 m/s · no wind · ..." */
  details: string
}

const isSet = (p: LatLng | undefined): p is LatLng => p !== undefined && (p.lat !== 0 || p.lng !== 0)
/**
 * The mission downloaded from the vehicle, home apart; undefined when there is none. ArduPilot's list starts with home,
 * any other's with the first item.
 */
export function vehicleMission(items: readonly MissionItem[], ardupilot: boolean, reportedHome: LatLngAlt | undefined): PlannedMission | undefined {
  if (items.length < 2) return undefined
  const first = items[0]!
  return {
    home: ardupilot && isSet(first) ? { lat: first.lat, lng: first.lng, alt: first.alt } : isSet(reportedHome) ? reportedHome : undefined,
    items: ardupilot ? items.slice(1) : items,
  }
}
/** For bingoPlan: the ground doesn't matter to it. */
export const bingoProfile = ({ home, items }: PlannedMission): MissionProfile | undefined => missionProfile({ home, mission: items, vehicle: 'Plane' }, () => NaN)

export function aircraftBingo(o: {
  pps: Pps
  source: 'Vehicle mission' | 'PLAN screen'
  mission: PlannedMission
  profile: MissionProfile | undefined
  /** whether `mission` is an ArduPilot's own, so wpno counts home */
  ardupilot: boolean
  margin: number
  battery: BatterySettings
  param: (name: string) => number | undefined
  /** undefined: not connected, or no position yet */
  live: LiveAircraft | undefined
  /** what the throttle steps say */
  resistance: { ohm: number; steps: number }
}): AircraftBingo {
  const { pps, live, battery: set } = o
  const param = (name: string) => o.param(name) ?? NaN
  const above = (values: readonly number[]) => values.find((v) => v > 0)
  const cruise = above([param('AIRSPEED_CRUISE'), param('TRIM_ARSPD_CM') / 100]) ?? pps.cruiseSpeed
  const rtl = above([param('RTL_ALTITUDE'), param('ALT_HOLD_RTL') / 100]) ?? NaN
  const radius = Math.abs(param('WP_LOITER_RAD'))
  const windSpeed = live?.windSpeed ?? 0
  const windFrom = live?.windFrom ?? 0
  const usedWh = live ? (live.usedWh > 0 ? live.usedWh : (live.usedMah / 1000) * live.volts) : 0

  // the pack: its cells as set, else from the live voltage against the charge PPS says is left, else 6S
  const cellOhm = set.cellMilliohm / 1000
  const detected = live ? cellsFrom(live.volts, ((pps.usableWh - usedWh) / pps.usableWh) * 100, live.watts, set.chemistry, (6 * cellOhm) / set.parallel) : 0
  const cells = set.cells || detected || 6
  const cellsText = set.cells ? '' : detected ? ' (from the live voltage)' : ' (assumed; set the cells or connect)'
  // its resistance: the cells' in series over the strings in parallel, or the live estimate once it has one
  const fromCells = (cells * cellOhm) / set.parallel
  const useLive = set.liveResistance && !Number.isNaN(o.resistance.ohm)
  const battery: BatteryModel = { chemistry: set.chemistry, cells, resistanceOhm: useLive ? o.resistance.ohm : fromCells }
  const waiting = set.liveResistance ? `; live: ${o.resistance.steps} of ${STEPS_NEEDED} throttle steps` : ''
  const resistanceText = useLive ? `${formatFixed(o.resistance.ohm * 1000, 0)} mΩ pack (live, ${o.resistance.steps} throttle steps)`
    : `${formatFixed(fromCells * 1000, 0)} mΩ pack (${formatFixed(set.cellMilliohm, 1, 1)} mΩ/cell)${waiting}`

  const home = o.profile?.waypoints[0]
  const result = bingoPlan({
    pps, cruise, windSpeed, windFrom, battery, profile: o.profile, mission: o.mission.items, margin: o.margin,
    rtlAlt: (home?.altitude ?? NaN) + rtl, loiterRadius: radius > 1 ? radius : 60,
    live: live && {
      lat: live.lat, lng: live.lng, alt: live.altasl, usedWh, volts: live.volts > 1 ? live.volts : NaN,
      nextItem: o.source === 'Vehicle mission' && live.wpno >= 1 ? live.wpno - (o.ardupilot ? 1 : 0) : -1,
    },
  })
  // the autopilot's battery against the energy PPS flies on, at the chemistry's mean voltage
  const capacity = param('BATT_CAPACITY')
  if (live && capacity > 0 && live.volts > 1) {
    const wh = (capacity / 1000) * cells * meanCellVoltage(set.chemistry)
    if (Math.abs(wh - pps.usableWh) > pps.usableWh * 0.1) result.notes.unshift(`BATT_CAPACITY (about ${formatFixed(wh, 0)} Wh) differs from PPS's ${formatFixed(pps.usableWh, 0)} Wh.`)
  }
  const wind = windSpeed > 0.5 ? `wind ${formatFixed(windSpeed, 1)} m/s from ${formatFixed(windFrom, 0).padStart(3, '0')}°` : 'no wind'
  const details = [o.source, `${cells}S${set.parallel}P ${chemistryNames[set.chemistry]}${cellsText}, ${resistanceText}`, `cruise ${formatFixed(cruise, 1)} m/s`, wind, result.notes.join(' ')]
  return { result, details: details.filter(Boolean).join(' · ') }
}
