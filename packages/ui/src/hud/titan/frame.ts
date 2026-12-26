import { DISTANCE_UNITS, SPEED_UNITS, type Unit } from '@tgcs/core/util/units.ts'
import { byName, type HudData, type HudOptions, type HudPart } from '../data.ts'
import { angleDiff } from '../geometry.ts'
import { BLINK_MS, HEADING_RANGE, TREND_SECONDS, clamp, itemLabel, known, targetLabel, type Item } from './rules.ts'

/** 0 well, 1 a caution, 2 a warning */
export type Alert = 0 | 1 | 2
/** The link's, the EKF's and the vibration's rows in the top left corner. */
export interface SystemRow {
  text: string
  alert: Alert
  /** the link's quality, as bars before the text */
  signal?: number
  id?: 'ekf' | 'vibe'
  /** a plugin's color for its own text */
  color?: string
  /** the text at its widest, so that what keeps clear of the row stays where it is as it changes */
  widest?: string
}
export interface Battery { label: string; voltage: number | undefined; current: number | undefined; remaining: number | undefined; cells: number; alert: Alert }

/** What Titan shows of the HUD's data: undefined for what the vehicle has not reported or an option leaves out. TP HudFrame.cs */
export interface Frame {
  /** packets are coming; without them every mark is light gray, so that no old value reads as a live one */
  live: boolean
  connected: boolean
  roll: number
  pitch: number
  heading: number
  /** the marker of the way through the air: down from the nose by the angle of attack, right by the sideslip */
  path: { aoa: number; ssa: number } | undefined
  track: number | undefined
  /** the change of heading in six seconds */
  turn: number
  targetHeading: number | undefined
  /** AS or GS: the ground speed where there is no airspeed */
  speed: { value: number; air: boolean; trend: number; range: number; target: number | undefined; low: boolean }
  groundspeed: { value: number; low: boolean }
  alt: { value: number; trend: number; range: number; target: number | undefined; ground: boolean }
  /** in the speed's unit, as TP's */
  climb: number
  xtrack: number | undefined
  home: { distance: number; bearing: number } | undefined
  target: { label: string; distance: number; bearing: number; eta: number | undefined } | undefined
  wind: { speed: number; from: number } | undefined
  systems: SystemRow[]
  batteries: Battery[]
  prearm: 'ready' | 'not ready' | undefined
  safety: boolean
  items: Item[]
  mode: string
  /** over the middle, the first the lowest */
  callouts: string[]
  message: { text: string; alert: Alert } | undefined
}

const per = (units: Readonly<Record<string, Unit>>, name: string) => Object.values(units).find((u) => u.name === name)?.multiplier ?? 1
const above = (v: number, caution: number, warning: number): Alert => (v > warning ? 2 : v > caution ? 1 : 0)
/** a link is open, or a log plays */
export const isOpen = (d: Pick<HudData, 'connected' | 'lost'>): boolean => d.connected && !d.lost
/** packets are coming on it */
export const isLive = (d: Pick<HudData, 'connected' | 'lost' | 'linkQuality'>): boolean => isOpen(d) && d.linkQuality > 0
/** Whether something flashes, and the HUD is to be drawn again each BLINK_MS though nothing comes. */
export const flashes = (d: HudData, o: HudOptions): boolean => o.style === 'titan' && isOpen(d) && (d.failsafe || !isLive(d))
export const blinkOn = (now: number): boolean => Math.floor(now / BLINK_MS) % 2 === 0

/** TP HUD.Titan.cs FillTitanFrame, HudPainter.cs Normalize */
export function titanFrame(d: HudData, o: HudOptions): Frame {
  const shows = (part: HudPart) => !o.hide.has(part)
  const live = isLive(d), any = (v: number) => known(v) ?? 0
  const speedPer = per(SPEED_UNITS, d.speedUnit), altPer = per(DISTANCE_UNITS, d.altUnit)
  /** m/s */
  const over = any(d.groundspeed) / speedPer
  const roll = angleDiff(any(d.roll), 0), heading = ((any(d.heading) % 360) + 360) % 360
  const airspeed = known(d.airspeed) ?? 0, air = airspeed > 0
  const homeSet = d.homeAlt !== 0 || d.distToHome > 0
  const wp = known(d.wpDist)
  const wind = known(d.windSpeed)
  // the autopilot's targets are its own only while it flies
  const aim = (v: number) => (d.armed && v !== 0 ? known(v) : undefined)
  return {
    live, connected: isOpen(d), roll, pitch: clamp(any(d.pitch), -90, 90), heading,
    path: shows('aoa') ? { aoa: clamp(any(d.aoa), -90, 90), ssa: clamp(any(d.ssa), -90, 90) } : undefined,
    track: over > 2 ? known(d.groundcourse) : undefined,
    // the rate of a coordinated turn at this bank
    turn: over > 1 ? clamp(((9.80665 * Math.tan((roll * Math.PI) / 180)) / over) * (180 / Math.PI) * TREND_SECONDS, -HEADING_RANGE, HEADING_RANGE) : 0,
    targetHeading: d.armed ? known(d.targetHeading) : undefined,
    speed: { value: air ? airspeed : any(d.groundspeed), air, trend: d.armed ? any(d.accelAir) * TREND_SECONDS : 0, range: 12 * speedPer, target: aim(d.targetSpeed), low: d.armed && d.lowAirspeed },
    groundspeed: { value: any(d.groundspeed), low: d.armed && d.lowGroundspeed },
    alt: { value: any(d.alt), trend: any(d.climb) * altPer * TREND_SECONDS, range: 15 * altPer, target: aim(d.targetAlt), ground: homeSet },
    climb: any(d.climb) * speedPer,
    xtrack: shows('xtrack') ? known(d.xtrackError) : undefined,
    home: homeSet && shows('wp') ? { distance: any(d.distToHome), bearing: any(d.azToMav) + 180 } : undefined,
    target: shows('wp') && !d.atTarget && wp !== undefined && (wp > 0 || d.armed)
      ? { label: targetLabel(d.mode, d.wpno), distance: wp, bearing: any(d.targetBearing), eta: over > 1 ? wp / per(DISTANCE_UNITS, d.distUnit) / over : undefined } : undefined,
    wind: shows('wind') && wind !== undefined ? { speed: wind, from: any(d.windDir) } : undefined,
    systems: systems(d, o, live),
    batteries: shows('battery') ? d.batteries.slice(0, 2).map((b, i) => ({
      label: i ? 'BAT2' : 'BAT', voltage: b.voltage > 0 ? known(b.voltage) : undefined,
      // what is not measured is sent as -1
      current: b.current >= 0 ? known(b.current) : undefined, remaining: b.remaining >= 0 ? clamp(b.remaining, 0, 100) : undefined,
      cells: b.cells ?? 0, alert: d.batteryLevel === 'critical' ? 2 : d.batteryLevel === 'low' ? 1 : 0,
    })) : [],
    prearm: !d.armed && shows('prearm') ? (d.prearmOk ? 'ready' : 'not ready') : undefined,
    safety: d.safety,
    // one named string is a line of the user's own
    items: byName(d.items).map((i) => (i.name === 'string' ? { label: i.label.trim(), value: undefined } : { label: itemLabel(i.label, i.name), value: i.value })),
    mode: d.mode.toUpperCase() || '----',
    callouts: [...(live ? [] : ['LINK LOST']), ...(d.failsafe ? ['FAILSAFE'] : [])],
    // MAV_SEVERITY: an error and what is worse is a warning, a warning a caution
    message: d.message ? { text: d.message, alert: d.severity <= 3 ? 2 : d.severity === 4 ? 1 : 0 } : undefined,
  }
}

function systems(d: HudData, o: HudOptions, live: boolean): SystemRow[] {
  const rows: SystemRow[] = []
  if (!live) rows.push({ text: 'LOST', alert: 2, signal: 0, widest: '100%' })
  else if (!o.hide.has('link') && Number.isFinite(d.linkQuality)) {
    const q = clamp(d.linkQuality, 0, 100)
    rows.push({ text: `${Math.round(q)}%`, alert: q >= 80 ? 0 : q >= 50 ? 1 : 2, signal: q, widest: '100%' })
  }
  const row = (id: 'ekf' | 'vibe', name: string, value: number, caution: number, warning: number) => {
    if (o.hide.has(id)) return
    const own = o.icons?.[id]
    rows.push({ id, text: own?.text ?? name, alert: above(value, caution, warning), ...(own && { color: own.color }) })
  }
  row('ekf', 'EKF', d.ekf, 0.5, 0.8)
  row('vibe', 'VIB', Math.max(...d.vibe), 30, 60)
  if (d.load >= 90) rows.push({ text: `CPU ${Math.round(d.load)}%`, alert: 1, widest: 'CPU 100%' })
  return rows
}
