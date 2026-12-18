/**
 * A Performance Prediction Software (PPS) export: the aircraft's steady-state performance across a sweep of airspeeds,
 * and a summary of the design. Columns are found by their header, so a column PPS adds or moves doesn't break the
 * reading; one that is missing reads as NaN. TP Controls/PPS/PpsPerformance.cs.
 */
const columns = {
  airspeed: 'airspeed', liftToDrag: 'l/d', rangeKm: 'range', enduranceH: 'endurance', climbRate: 'climb rate',
  inducedDrag: 'induced drag', parasiteDrag: 'parasite drag', totalDrag: 'total drag', whPerKm: 'efficiency', power: 'power',
  fuselageAoA: 'fuselage aoa', propRpm: 'prop rpm', throttle: 'throttle', propMotorEfficiency: 'prop+motor efficiency',
} as const
const keys = Object.keys(columns) as (keyof typeof columns)[]
/** One airspeed of the sweep, or a point between two. m/s, N, W, degrees, %; NaN where it isn't given. */
export type PpsPoint = Record<keyof typeof columns, number>

const summaryColumns = {
  auw: 'auw', stallSpeed: 'stall speed', cruiseSpeed: 'cruise speed', loiterSpeed: 'loiter speed', bestEfficiency: 'best eff',
  maxEnduranceH: 'max endurance', maxClimb: 'max climb', maxRangeKm: 'max range', minCurrent: 'min current',
  cruiseCurrent: 'cruise current', cruisePower: 'cruise power', cruiseAoA: 'cruise aoa', wingLoading: 'wing loading',
} as const
export interface Pps extends Record<keyof typeof summaryColumns, number> {
  /** The file's name without its extension, "Raptor_data" */
  name: string
  /** slowest first, two at least */
  sweep: PpsPoint[]
  prop: string
  motor: string
  /** The battery energy PPS flies on: each row's range × Wh/km (and endurance × power) gives it, so the median of them. */
  usableWh: number
}
export class PpsError extends Error {
  override name = 'PpsError'
}

/** "Airspeed (m/s)" -> "airspeed" */
const normalize = (header: string) => unquote(header).toLowerCase().split('(')[0]!.trim()
const unquote = (cell: string) => cell.trim().replace(/^"+|"+$/g, '')
function number(cell: string | undefined): number {
  const text = unquote(cell ?? '').trim()
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) ? Number(text) : NaN
}
/** Commas, with double-quoted cells that may hold them. */
function splitLine(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += c
        i++
      } else quoted = !quoted
    } else if (c === ',' && !quoted) {
      cells.push(cell)
      cell = ''
    } else cell += c
  }
  return [...cells, cell]
}

/** Throws PpsError when it isn't one. */
export function parsePps(csv: string, name: string): Pps {
  const lines = csv.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/).filter((l) => l.trim())
  if (lines.length < 3) throw new PpsError('A PPS export has a header and at least two rows of the airspeed sweep.')
  const header = splitLine(lines[0]!).map(normalize)
  // the sweep runs up to the first empty column; the summary follows it
  const gap = header.indexOf('')
  const sweepHeader = gap < 0 ? header : header.slice(0, gap)
  const at = keys.map((key) => ({ key, index: sweepHeader.indexOf(columns[key]) }))
  if (!sweepHeader.includes('airspeed') || !sweepHeader.includes('power')) throw new PpsError('A PPS export needs Airspeed (m/s) and Power (W) columns.')

  const sweep: PpsPoint[] = []
  for (const line of lines.slice(1)) {
    const cells = splitLine(line)
    const point = Object.fromEntries(at.map(({ key, index }) => [key, index < 0 ? NaN : number(cells[index])])) as PpsPoint
    if (point.airspeed > 0) sweep.push(point)
  }
  sweep.sort((a, b) => a.airspeed - b.airspeed)
  if (sweep.length < 2) throw new PpsError('A PPS export needs at least two airspeeds in its sweep.')

  const first = splitLine(lines[1]!)
  const cell = (key: string) => {
    const i = gap < 0 ? -1 : header.indexOf(key, gap)
    return i < 0 ? undefined : first[i]
  }
  const energies = [...sweep.map((p) => p.rangeKm * p.whPerKm), ...sweep.map((p) => p.enduranceH * p.power)]
    .filter((e) => e > 0 && e !== Infinity).sort((a, b) => a - b)
  const summary = Object.fromEntries(Object.entries(summaryColumns).map(([key, h]) => [key, number(cell(h))])) as Record<keyof typeof summaryColumns, number>
  return {
    name, sweep, ...summary, prop: (cell('prop') ?? '').trim(), motor: (cell('motor') ?? '').trim(),
    usableWh: energies.length ? energies[energies.length >> 1]! : NaN,
  }
}

export const minAirspeed = (pps: Pps): number => pps.sweep[0]!.airspeed
export const maxAirspeed = (pps: Pps): number => pps.sweep.at(-1)!.airspeed
/** The sweep's airspeed with the least energy per km in still air. */
export function bestRangeSpeed(pps: Pps): number {
  let best: PpsPoint | undefined
  for (const p of pps.sweep) if (!Number.isNaN(p.whPerKm) && (!best || p.whPerKm < best.whPerKm)) best = p
  return best?.airspeed ?? pps.cruiseSpeed
}

/** Linearly between the sweep's two nearest; outside the sweep, its end. */
export function performanceAt(pps: Pps, airspeed: number): PpsPoint {
  const { sweep } = pps
  if (!(airspeed > minAirspeed(pps))) return sweep[0]!
  if (airspeed >= maxAirspeed(pps)) return sweep.at(-1)!
  const i = sweep.findIndex((p) => p.airspeed >= airspeed)
  const a = sweep[i - 1]!
  const b = sweep[i]!
  const t = (airspeed - a.airspeed) / (b.airspeed - a.airspeed)
  return Object.fromEntries(keys.map((k) => [k, a[k] + (b[k] - a[k]) * t])) as PpsPoint
}
export const isOutsideSweep = (pps: Pps, airspeed: number): boolean => !(airspeed >= minAirspeed(pps) - 1e-6 && airspeed <= maxAirspeed(pps) + 1e-6)
/** In still, level flight, W. */
export const powerAt = (pps: Pps, airspeed: number): number => performanceAt(pps, airspeed).power

/**
 * The share of the battery's power that ends up pushing the aircraft along (drag × airspeed over power), for the cost of
 * a climb; else the prop and motor's efficiency; else a conservative half.
 */
export function propulsiveEfficiency(p: PpsPoint): number {
  const fromDrag = (p.totalDrag * p.airspeed) / p.power
  if (fromDrag > 0.05 && fromDrag < 1) return fromDrag
  if (p.propMotorEfficiency > 5 && p.propMotorEfficiency < 100) return p.propMotorEfficiency / 100
  return 0.5
}
