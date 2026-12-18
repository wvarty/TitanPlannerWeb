/**
 * The compasses' calibration, which the vehicle does itself: what it has said of each (MAG_CAL_PROGRESS, then MAG_CAL_REPORT
 * over and over until it is rebooted). One left going on, or started elsewhere, shows too. TP ConfigurationView/CompassCalibration.cs.
 */
import { MAG_CAL_STATUS } from '../mavlink/generated/enums.ts'
import type { MavMessages } from '../mavlink/generated/messages.ts'

export interface CompassReport { status: number; fitness: number; x: number; y: number; z: number; autosaved: boolean }
export interface CompassTry {
  /** it is being calibrated: how far that is, in percent, and which try it is */
  trying: boolean
  percent: number
  attempt: number
  /** how its last try went, and when that was first said (ms); undefined before one has ended */
  report?: CompassReport | undefined
  reportAt: number
  /** the vehicle has kept what came of it, or it was ended before anything did */
  saved: boolean
  stopped: boolean
}
export interface CompassCalState {
  compasses: CompassTry[]
  /** started, with nothing heard of it yet */
  waiting: boolean
  /** accepted or canceled */
  ended: boolean
  /** ms: when anything was heard of it last */
  heardAt: number
  /** COMPASS_PRIOn_ID as the vehicle had them when it started. It takes up another order when it is rebooted, and doesn't calibrate until then. */
  started?: number[] | undefined
}
/** the vehicle calibrates the first three it has */
export const MOST = 3
/** One that failed is tried again a moment after that is said. How long the vehicle can say nothing before the page does. ms */
const RETRY = 3000
export const QUIET = 5000

export const isDone = (c: CompassTry): boolean => c.report?.status === MAG_CAL_STATUS.MAG_CAL_SUCCESS
export const hasFailed = (c: CompassTry): boolean => c.report !== undefined && !isDone(c)
export const isHeard = (c: CompassTry): boolean => c.trying || c.stopped || c.report !== undefined
/** nothing more is to come of it */
export const isOver = (c: CompassTry, now: number): boolean => !c.trying && !(hasFailed(c) && now - c.reportAt < RETRY)
export const isRunning = (s: CompassCalState, now: number): boolean => s.waiting || s.compasses.some((c) => !isOver(c, now))
/** there is one to accept or cancel */
export const isOpen = (s: CompassCalState, now: number): boolean => isRunning(s, now) || s.compasses.some((c) => isDone(c) && !c.saved)
/** The vehicle doesn't arm until it is rebooted, as it doesn't once it has calibrated, canceled or not. */
export const needsReboot = (s: CompassCalState, now: number): boolean => !isOpen(s, now) && (s.ended || s.compasses.some((c) => c.saved))

export function barText(c: CompassTry): string {
  return c.trying ? `${c.attempt > 1 ? `Attempt ${c.attempt}, ` : ''}${c.percent}%` : isDone(c) ? 'Calibrated' : hasFailed(c) ? 'Failed' : 'Stopped'
}
const WHY: Record<number, string> = {
  [MAG_CAL_STATUS.MAG_CAL_FAILED_ORIENTATION]: "it isn't mounted as its orientation says",
  [MAG_CAL_STATUS.MAG_CAL_FAILED_RADIUS]: "the field around it is much stronger or weaker than the earth's",
  [MAG_CAL_STATUS.MAG_CAL_FAILED_OFFSETS]: 'something magnetic is too near it',
  [MAG_CAL_STATUS.MAG_CAL_FAILED_DIAG_SCALING]: 'metal near it distorts what it reads',
}
export function tell(c: CompassTry, now: number): string | undefined {
  const r = c.report
  if (!r) return undefined
  return isDone(c) ? `Fitness ${r.fitness.toFixed(1)} (lower is better), offsets ${r.x.toFixed(0)}, ${r.y.toFixed(0)}, ${r.z.toFixed(0)}`
    : `${isOver(c, now) ? 'It failed' : 'The last try failed'}: ${WHY[r.status] ?? "its readings didn't fit closely enough"}`
}
export function noteOf(s: CompassCalState, now: number): string | undefined {
  if (!isRunning(s, now) || now - s.heardAt <= QUIET) return undefined
  return s.waiting ? 'The vehicle says nothing of a calibration. Check that a compass is connected and in use.' : 'Nothing heard from the vehicle for a while. Check the link.'
}
export function rebootText(s: CompassCalState): string {
  if (!s.compasses.some((c) => c.saved)) return "Nothing was changed, but the vehicle doesn't arm until it has been rebooted."
  return `${s.compasses.some((c) => c.stopped) ? 'What was calibrated is saved, and the rest keep what they had. ' : 'The calibration is saved. '}The vehicle doesn't arm until it has been rebooted.`
}

const fresh = (): CompassTry => ({ trying: false, percent: 0, attempt: 0, reportAt: 0, saved: false, stopped: false })
export class CompassTracker {
  readonly state: CompassCalState = { compasses: [fresh(), fresh(), fresh()], waiting: false, ended: false, heardAt: 0 }
  #deafUntil = 0

  progress(m: MavMessages['MAG_CAL_PROGRESS'], now: number): boolean {
    if (now < this.#deafUntil || m.compass_id >= MOST) return false
    const c = this.state.compasses[m.compass_id]!
    // a calibrated one is being calibrated again; one that failed keeps why while it is tried again
    if (isDone(c)) c.report = undefined
    Object.assign(c, { saved: false, stopped: false, trying: true, percent: m.completion_pct, attempt: m.attempt })
    return this.#heard(now)
  }
  report(m: MavMessages['MAG_CAL_REPORT'], now: number): boolean {
    // one that hasn't ended has nothing to report
    if (now < this.#deafUntil || m.compass_id >= MOST || m.cal_status < MAG_CAL_STATUS.MAG_CAL_SUCCESS) return false
    const c = this.state.compasses[m.compass_id]!
    if (c.trying || !c.report) c.reportAt = now
    c.report = { status: m.cal_status, fitness: m.fitness, x: m.ofs_x, y: m.ofs_y, z: m.ofs_z, autosaved: m.autosaved === 1 }
    const done = isDone(c)
    Object.assign(c, { trying: false, stopped: false, percent: done ? 100 : 0, saved: done && m.autosaved === 1 })
    return this.#heard(now)
  }
  #heard(now: number): true {
    this.state.waiting = this.state.ended = false
    this.state.heardAt = now
    return true
  }
  started(now: number): void {
    this.forget()
    this.state.waiting = true
    this.state.heardAt = now
  }
  /** It was accepted (`keep`) or canceled; those the vehicle has saved already stay so. */
  end(keep: boolean, now: number): void {
    for (const c of this.state.compasses) {
      if (!isHeard(c)) continue
      c.trying = false
      c.saved ||= keep && isDone(c)
      if (c.saved) continue
      c.report = undefined
      c.stopped = true
    }
    this.state.waiting = false
    this.state.ended = true
    // what was said before it ended can come a little after
    this.#deafUntil = now + 1000
  }
  /** What the vehicle still says of the last calibration until it goes down is over. */
  rebooted(now: number): void {
    this.forget()
    this.#deafUntil = now + 4000
  }
  forget(): void {
    this.state.compasses = [fresh(), fresh(), fresh()]
    this.state.waiting = this.state.ended = false
    this.#deafUntil = 0
  }
}
