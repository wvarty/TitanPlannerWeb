/**
 * The bingo battery level along a mission, from a PPS export: at each waypoint, the battery predicted on arrival and the
 * battery needed there to return straight home (RTL) with a margin to spare. TP Controls/PPS/BingoPlan.cs.
 */
import { MAV_CMD } from '../mavlink/generated/enums.ts'
import { formatFixed } from '../mission/dotnet.ts'
import { bearingOf, DEG, distanceOf, type LatLng } from '../mission/geodesy.ts'
import type { MissionItem } from '../mission/item.ts'
import type { MissionProfile, ProfilePoint } from '../mission/profile.ts'
import { loadedVoltage, type BatteryModel } from './battery.ts'
import { bestRangeSpeed, isOutsideSweep, performanceAt, powerAt, propulsiveEfficiency, type Pps } from './pps.ts'

/**
 * `ok`: arrives with more than the bingo level to spare; `close`: within CLOSE_MARGIN %; `below`: under it; `passed`:
 * already flown; `unreachable`: the wind is stronger than the airspeed on the way there or back.
 */
export type BingoStatus = 'ok' | 'close' | 'below' | 'passed' | 'unreachable'
export interface BingoRow {
  label: string
  /** The mission item's index in the list the plan was built from; -1 for RTL */
  item: number
  alongKm: number
  homeKm: number
  /** Predicted on arrival, % of the PPS energy; NaN when it can't be worked out */
  arrival: number
  /** Needed here to get home with the margin, % of the PPS energy */
  bingo: number
  slack: number
  status: BingoStatus
  /** Flown into the point, m/s */
  airspeed: number
  /** Under cruise load on arrival (for `now`, the voltage read), and at the bingo level turning for home; NaN without a battery model or below 0 % */
  arrivalVolts: number
  bingoVolts: number
}
export interface LivePosition extends LatLng {
  /** meters above sea level */
  alt: number
  usedWh: number
  /** The index in `mission` of the item being flown to; -1 when not known */
  nextItem: number
  /** The pack's now; NaN for none */
  volts: number
}
export interface BingoInput {
  /** Home first, then the route as flown */
  profile: MissionProfile | undefined
  /** The items the profile was built from, for speed changes and loiters */
  mission: readonly MissionItem[]
  pps: Pps | undefined
  /** The airspeed the mission and RTL fly at, m/s */
  cruise: number
  /** Meters above sea level RTL climbs or descends to; NaN to hold the altitude it starts at */
  rtlAlt?: number
  /** m/s, and the direction it blows from in degrees */
  windSpeed: number
  windFrom: number
  margin: number
  /** Meters, for LOITER_TURNS with no radius of their own */
  loiterRadius?: number
  /** In flight: from the vehicle's position and the energy it has used, not from a full battery at home */
  live?: LivePosition | undefined
  /** For the voltages */
  battery?: BatteryModel | undefined
}
export interface BingoResult {
  rows: BingoRow[]
  /** The vehicle now: its battery, the bingo from where it is, and the slack */
  now: BingoRow | undefined
  /** The first row still to fly that arrives under bingo or can't be reached */
  pointOfNoReturn: BingoRow | undefined
  /** The margin is 0 */
  moMode: boolean
  /** How far from home the energy above the margin gets back from, in still air */
  rangeHomeKm: number
  /** Why there is nothing to show */
  problem: string | undefined
  /** What the numbers leave out */
  notes: string[]
}

/** Arriving within this many % of bingo is close. */
export const CLOSE_MARGIN = 5
const G = 9.80665
const UNLIMITED = 'An unlimited loiter is counted as no time at all.'

const makeRow = (label: string, values: Partial<BingoRow> = {}): BingoRow =>
  ({ label, item: -1, alongKm: 0, homeKm: 0, arrival: NaN, bingo: NaN, slack: NaN, status: 'ok', airspeed: NaN, arrivalVolts: NaN, bingoVolts: NaN, ...values })
const statusOf = (slack: number): BingoStatus => Number.isNaN(slack) ? 'unreachable' : slack < 0 ? 'below' : slack < CLOSE_MARGIN ? 'close' : 'ok'

/**
 * The ground speed along a track at an airspeed, heading into the wind enough to hold the track; NaN when the wind
 * across the track is stronger than the airspeed.
 */
export function groundSpeed(airspeed: number, track: number, windSpeed: number, windFrom: number): number {
  const angle = (windFrom + 180 - track) * DEG
  const across = windSpeed * Math.sin(angle)
  return Math.abs(across) >= airspeed ? NaN : Math.sqrt(airspeed * airspeed - across * across) + windSpeed * Math.cos(angle)
}
/** Of a climb on top of level flight; a descent costs nothing extra. */
export function climbWh(pps: Pps, airspeed: number, climb: number): number {
  return climb > 0 ? ((pps.auw > 0 ? pps.auw : 0) * G * climb) / propulsiveEfficiency(performanceAt(pps, airspeed)) / 3600 : 0
}
interface Wind { windSpeed: number; windFrom: number }
/**
 * The energy of one leg: the power in level flight at the airspeed for the time the leg takes at the ground speed the
 * wind leaves, and the climb on top. Infinity when the wind is stronger than the airspeed along it.
 */
export function legWh(pps: Pps, airspeed: number, { windSpeed, windFrom }: Wind, from: LatLng, to: LatLng, distance: number, climb: number): number {
  const wh = climbWh(pps, airspeed, climb)
  if (distance < 1) return wh
  const speed = windSpeed > 0 ? groundSpeed(airspeed, bearingOf(from, to), windSpeed, windFrom) : airspeed
  return speed > 1 ? wh + (powerAt(pps, airspeed) * (distance / speed)) / 3600 : Infinity
}

/** DO_CHANGE_SPEED's airspeed (type 0) changes the speed from there on; -1 or 0 leaves it. */
const speedAfter = (item: MissionItem, speed: number): number =>
  item.command === MAV_CMD.DO_CHANGE_SPEED && Math.trunc(item.p1) === 0 && item.p2 > 0 ? item.p2 : speed

function loiterWh(item: MissionItem, airspeed: number, defaultRadius: number, pps: Pps, notes: string[]): number {
  switch (item.command) {
    case MAV_CMD.LOITER_TIME: return (powerAt(pps, airspeed) * Math.max(0, item.p1)) / 3600
    case MAV_CMD.LOITER_TURNS: {
      const radius = Math.abs(item.p3) > 1 ? Math.abs(item.p3) : defaultRadius
      return (powerAt(pps, airspeed) * ((2 * Math.PI * radius * Math.max(0, item.p1)) / airspeed)) / 3600
    }
    case MAV_CMD.LOITER_UNLIM:
      if (!notes.includes(UNLIMITED)) notes.push(UNLIMITED)
      return 0
    default: return 0
  }
}

/**
 * The first point of the route at or after a mission item; RTL points, which carry no item, count as the first RTL
 * command after the item before them. -1 when none is.
 */
function firstAtOrAfter(points: readonly ProfilePoint[], mission: readonly MissionItem[], item: number): number {
  let last = -1
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!
    const index = p.item < 0 && p.label === 'RTL' ? mission.findIndex((m, k) => k > last && m.command === MAV_CMD.RETURN_TO_LAUNCH) : p.item
    if (index >= item) return i
    if (index >= 0) last = index
  }
  return -1
}

export function bingoPlan(input: BingoInput): BingoResult {
  const { pps, profile, mission, live, windSpeed, windFrom, battery, loiterRadius = 60, rtlAlt = NaN } = input
  const margin = Math.max(0, input.margin)
  const notes: string[] = []
  const result: BingoResult = { rows: [], now: undefined, pointOfNoReturn: undefined, moMode: margin <= 0, rangeHomeKm: NaN, problem: undefined, notes }
  if (!pps) return { ...result, problem: 'Load a PPS export to see the bingo levels.' }
  const usable = pps.usableWh
  if (!(usable > 0)) return { ...result, problem: 'The PPS export doesn\'t give the battery energy (Range × Wh/km).' }

  const cruise = [input.cruise, pps.cruiseSpeed].find((v) => v > 0) ?? bestRangeSpeed(pps)
  if (isOutsideSweep(pps, cruise)) notes.push(`Cruise airspeed ${formatFixed(cruise, 1)} m/s is outside the PPS sweep; its end is used.`)
  const left = live ? usable - Math.max(0, live.usedWh) : usable
  const percent = (wh: number) => (wh / usable) * 100

  const points = profile?.waypoints ?? []
  const home = points[0]
  if (home?.label !== 'H')
    return { ...result, problem: 'No mission with a home position to work out the bingo levels for.', now: live && makeRow('Now', { arrival: percent(left) }) }

  // straight home from a point, climbing or descending to the RTL altitude first
  const bingoAt = (p: LatLng, alt: number): number => {
    const wh = climbWh(pps, cruise, (Number.isNaN(rtlAlt) ? alt : rtlAlt) - alt) + legWh(pps, cruise, input, p, home, distanceOf(p, home), 0)
    return wh === Infinity ? NaN : percent(wh) + margin
  }

  // home is left out: it is where the route starts
  const next = live && live.nextItem >= 0 ? firstAtOrAfter(points, mission, live.nextItem) : -1
  const start = Math.max(1, next)
  let speed = cruise
  let lastItem = -1
  let energy = left
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1]!
    const to = points[i]!
    // speed changes between the two points apply from here on
    if (to.item >= 0) {
      for (const item of mission.slice(lastItem + 1, to.item + 1)) speed = speedAfter(item, speed)
      lastItem = to.item
    }
    const row = makeRow(to.label, { item: to.item, airspeed: speed, alongKm: to.distance / 1000, homeKm: distanceOf(to, home) / 1000, bingo: bingoAt(to, to.altitude) })
    result.rows.push(row)
    if (i < start) {
      row.status = 'passed'
      continue
    }
    // in flight, the first leg is from where the vehicle is
    energy -= i === start && live
      ? legWh(pps, speed, input, live, to, distanceOf(live, to), to.altitude - live.alt)
      : legWh(pps, speed, input, from, to, to.distance - from.distance, to.altitude - from.altitude)
    const item = mission[to.item]
    if (item) energy -= loiterWh(item, speed, loiterRadius, pps, notes)

    row.arrival = energy === -Infinity ? NaN : percent(energy)
    row.slack = row.arrival - row.bingo
    row.status = statusOf(row.slack)
    if (row.status === 'below' || row.status === 'unreachable') result.pointOfNoReturn ??= row
  }

  if (live) {
    const now = makeRow('Now', { homeKm: distanceOf(live, home) / 1000, arrival: percent(left), bingo: bingoAt(live, live.alt) })
    now.slack = now.arrival - now.bingo
    now.status = statusOf(now.slack)
    result.now = now
  }

  if (battery) {
    const homePower = powerAt(pps, cruise)
    for (const row of result.rows) {
      if (row.status !== 'passed') row.arrivalVolts = loadedVoltage(battery, row.arrival, powerAt(pps, row.airspeed))
      row.bingoVolts = loadedVoltage(battery, row.bingo, homePower)
    }
    if (result.now && live) {
      result.now.arrivalVolts = live.volts > 0 ? live.volts : loadedVoltage(battery, result.now.arrival, homePower)
      result.now.bingoVolts = loadedVoltage(battery, result.now.bingo, homePower)
    }
  }

  // still air, level, at cruise
  result.rangeHomeKm = Math.max(0, left - (usable * margin) / 100) / (powerAt(pps, cruise) / cruise / 3.6)
  if (windSpeed > 0.5) notes.push(`Wind ${formatFixed(windSpeed, 1)} m/s from ${formatFixed(windFrom, 0)}° is held steady along the whole route.`)
  notes.push("Descents give nothing back, and turns at the waypoints aren't counted.")
  return result
}
