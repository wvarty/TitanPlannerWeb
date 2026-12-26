import { angleDiff } from '../geometry.ts'

/**
 * Snipes, the HUD of the mocks, which was the only one until Titan Planner's two came (titan/, legacy/).
 * Where things go, from the HUD's width and height. The sizes of its parts are the mocks'; where they are is the maintainer's,
 * who has it laid out as an aircraft's flight display is: a tape down each side from the top to the strip, with a box at each
 * of its ends (what it is of, or the height that is flown to, over it; the ground speed and the climb under it), a scale of
 * the climb at the right of the altitude's, the heading's
 * scale between them at the top and the strip between them at the bottom, and the middle, the roll scale with the ladder and
 * the aircraft, a share of the view and not a size of its own.
 */
export interface HudGeometry {
  W: number
  H: number
  /** everything is drawn this much larger: the mocks' sizes are fixed, and a popped-out HUD would be tiny symbols in a large window */
  scale: number
  cx: number
  cy: number
  /** roll scale radius */
  R: number
  /** how much larger than the mocks' the middle is drawn: the ladder and the aircraft, by the roll scale's radius to the mocks' 100 */
  mid: number
  /** pixels per degree of pitch */
  ppd: number
  ladder: { x: number; y: number; w: number; h: number }
  tape: { top: number; height: number; left: number; right: number; width: number }
  /** the scale of the climb, at the right of the altitude's tape and as high */
  climb: { x: number; width: number }
  /** top of the status strip */
  strip: number
}

export const HEADING_PX = 4.6
export const BAND = 26
export const STRIP = 44
/** how wide a tape is */
export const TAPE = 72
/** how wide the scale of the climb is */
export const CLIMB = 18
/** the roll scale's radius, as a share of the height between the heading's scale and the strip: three quarters of what fills it */
export const SHARE = 0.42 * 0.75

export function geometry(width: number, height: number): HudGeometry {
  let scale = Math.max(1, Math.min(width / 960, height / 540))
  if (width < 400 || height < 225) scale = Math.max(0.25, Math.min(width / 400, height / 225))
  const W = width / scale, H = height / scale
  // the middle of what is between the heading's scale and the strip, which is the tapes' middle too
  const cx = W / 2, cy = (H - STRIP + BAND) / 2
  // The middle is a share of the view: the roll scale's radius is SHARE of the height between the heading's scale and the
  // strip, and no more than leaves its marks under the heading's box, nor than 39% of the width that is free both sides of it
  const between = W - 2 * (TAPE + CLIMB)
  const R = Math.max(20, Math.min(SHARE * (H - STRIP - BAND), cy - 50, 0.39 * between - 8))
  // the ladder and the aircraft go with it, and are never under 7/8 of the mocks'
  const mid = Math.max(0.875, R / 100)
  const top = cy - R + 30
  // the ladder's window ends short of the tapes
  const wide = Math.max(0, Math.min(256 * mid, between - 20))
  return {
    W, H, scale, cx, cy, R, mid,
    ppd: 6 * mid,
    // it ends over the cross-track's scale and the ball, which are in the middle just over the strip
    ladder: { x: cx - wide / 2, y: top, w: wide, h: Math.max(0, Math.min(cy + 112 * mid, H - STRIP - 66) - top) },
    tape: { top: BAND, height: Math.max(0, H - STRIP - BAND), left: 0, right: W - TAPE - CLIMB, width: TAPE },
    climb: { x: W - CLIMB, width: CLIMB },
    strip: H - STRIP,
  }
}

/** x of a bearing on the heading scale, which is between the tapes; `off` when it is past an end, where it is held. */
export function headingX(g: HudGeometry, bearing: number, heading: number): { x: number; off: boolean } {
  const x = g.cx + angleDiff(bearing, heading) * HEADING_PX
  const from = g.tape.left + g.tape.width + 8, to = g.tape.right - 8
  return x < from ? { x: from, off: true } : x > to ? { x: to, off: true } : { x, off: false }
}

export interface TapeScale { px: number; minor: number; major: number }
const tapes: Record<string, TapeScale> = {
  kt: { px: 4, minor: 5, major: 10 }, kts: { px: 4, minor: 5, major: 10 }, knots: { px: 4, minor: 5, major: 10 },
  mph: { px: 3.6, minor: 5, major: 10 }, 'km/h': { px: 2.4, minor: 5, major: 20 }, kph: { px: 2.4, minor: 5, major: 20 },
  'm/s': { px: 8, minor: 1, major: 5 }, fps: { px: 2.4, minor: 5, major: 20 }, ft: { px: 0.9, minor: 10, major: 50 }, m: { px: 3, minor: 2, major: 10 },
}
export const tapeScale = (unit: string): TapeScale => tapes[unit] ?? { px: 4, minor: 5, major: 10 }

/** The marks a tape shows around `value`, lowest first. */
export function tapeMarks(value: number, scale: TapeScale, height: number): { value: number; dy: number; major: boolean }[] {
  const half = height / 2 - 4
  const marks = []
  for (let i = Math.ceil((value - half / scale.px) / scale.minor); i * scale.minor <= value + half / scale.px; i++) {
    const v = i * scale.minor
    marks.push({ value: v, dy: (value - v) * scale.px, major: v % scale.major === 0 })
  }
  return marks
}

/** The pitch ladder's bars within view: degrees, and y down from the center before the roll. */
export function ladderBars(g: HudGeometry, pitch: number): { deg: number; y: number }[] {
  const reach = (Math.hypot(g.ladder.w, g.ladder.h) / 2 + 30) / g.ppd
  const bars = []
  for (let i = Math.ceil(Math.max(-90, pitch - reach) / 2.5); i * 2.5 <= Math.min(90, pitch + reach); i++) {
    if (i !== 0) bars.push({ deg: i * 2.5, y: (pitch - i * 2.5) * g.ppd })
  }
  return bars
}

/** Distance as TP's HUD writes it: whole, then km or miles to one decimal past 1000. */
export function distance(d: number, unit: string): string {
  if (d < 1000) return `${Math.trunc(d)} ${unit}`
  const [v, u] = unit === 'm' ? [d / 1000, 'km'] : [d / 5280, 'mi']
  return `${Math.round(v * 10) / 10} ${u}`
}

/** The label of the waypoint readout: the number only in Auto, a sign for modes that go elsewhere. */
export function wpLabel(mode: string, wpno: number): string {
  switch (mode.toLowerCase()) {
    case 'auto': return wpno > 0 ? String(wpno) : ''
    case 'loiter': return '↻'
    case 'rtl': return 'H'
    case 'guided': return 'G'
    default: return ''
  }
}

export type Level = 'good' | 'plain' | 'caution' | 'bad' | 'off'
export const ekfLevel = (v: number): Level => (v > 0.8 ? 'bad' : v > 0.5 ? 'caution' : 'good')
export const vibeLevel = (v: readonly number[]): Level => (v.some((x) => x > 60) ? 'bad' : v.some((x) => x > 30) ? 'caution' : 'good')
const fixes: [string, Level][] = [['NO GPS', 'bad'], ['NO FIX', 'bad'], ['2D', 'caution'], ['3D', 'plain'], ['DGPS', 'good'], ['RTK FLT', 'good'], ['RTK', 'good']]
export const gpsText = (fix: number): [string, Level] => fixes[fix] ?? [String(fix), 'plain']

/** The status strip's right side: what is pressed to open EKF, Vibration and GPS. Laid out right to left. */
export interface Indicator { id: 'vibe' | 'ekf' | 'gps1' | 'gps2'; text: string; level: Level; row: 0 | 1 }
export function indicators(d: { connected: boolean; gps: number; gps2: number; ekf: number; vibe: readonly number[] }, hide: ReadonlySet<string>): Indicator[] {
  const out: Indicator[] = []
  const on = (l: Level): Level => (d.connected ? l : 'off')
  if (!hide.has('vibe')) out.push({ id: 'vibe', text: 'VIBE', level: on(vibeLevel(d.vibe)), row: 0 })
  if (!hide.has('ekf')) out.push({ id: 'ekf', text: 'EKF', level: on(ekfLevel(d.ekf)), row: 0 })
  if (!hide.has('gps')) {
    const [t1, l1] = d.connected ? gpsText(d.gps) : gpsText(0)
    if (d.gps2 > 0 && d.connected) {
      const [t2, l2] = gpsText(d.gps2)
      out.push({ id: 'gps2', text: `GPS2 ${t2}`, level: on(l2), row: 1 })
    }
    out.push({ id: 'gps1', text: d.gps === 0 || !d.connected ? t1 : `GPS1 ${t1}`, level: on(l1), row: 1 })
  }
  return out
}
