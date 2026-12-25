/**
 * Recon: where its marks go, in a frame of 650 x 366 that grows with the HUD. What is of the world (the horizon, the ladder) is where a
 * camera would see it, so that it lies on a picture; the heading's tape and the two scales are linear.
 */
import { angleDiff } from '../geometry.ts'
import { ekfLevel, gpsText, vibeLevel, type Level } from '../snipes/geometry.ts'

export const FRAME = { width: 650, height: 366 }
/** degrees across, where the video doesn't say its camera's */
export const FOV = 52
/** a mark nearer than this to straight up or down from the nose is on no picture */
const BEHIND = 80
const rad = Math.PI / 180

export interface ReconGeometry {
  scale: number
  W: number
  H: number
  cx: number
  cy: number
  /** the picture's distance from the eye, in its own pixels */
  F: number
  /** what the horizon and the ladder keep to */
  ladder: { left: number; right: number; top: number; bottom: number }
}
export function geometry(width: number, height: number, fov = FOV): ReconGeometry {
  const scale = Math.max(0.55, Math.min(2.2, Math.min(width / FRAME.width, height / FRAME.height)))
  const W = width / scale, H = height / scale, cx = W / 2, cy = H / 2
  return { scale, W, H, cx, cy, F: W / 2 / Math.tan((fov / 2) * rad), ladder: { left: cx - 207, right: cx + 207, top: Math.max(52, cy - 131), bottom: Math.min(H - 78, cy + 105) } }
}

type Attitude = { roll: number; pitch: number; heading: number }
/** y down from the center of an elevation, before the roll; none where it is behind the picture. */
export const elevationY = (g: Pick<ReconGeometry, 'F'>, elevation: number, pitch: number): number | undefined =>
  (Math.abs(elevation - pitch) < BEHIND ? -g.F * Math.tan((elevation - pitch) * rad) : undefined)
/** x right from the center of a bearing, before the roll. */
export function bearingX(g: Pick<ReconGeometry, 'F'>, bearing: number, heading: number): number | undefined {
  const by = angleDiff(bearing, heading)
  return Math.abs(by) < BEHIND ? g.F * Math.tan(by * rad) : undefined
}
/** A point about the center turned as the picture is, in the frame. */
export function turned(g: Pick<ReconGeometry, 'cx' | 'cy'>, x: number, y: number, roll: number): { x: number; y: number } {
  const sin = Math.sin(-roll * rad), cos = Math.cos(-roll * rad)
  return { x: g.cx + x * cos - y * sin, y: g.cy + x * sin + y * cos }
}
/** Where a place in the world is on the picture, by its bearing and its elevation: for a mark that is held there. */
export function project(g: ReconGeometry, to: { bearing: number; elevation: number }, { roll, pitch, heading }: Attitude): { x: number; y: number } | undefined {
  const x = bearingX(g, to.bearing, heading), y = elevationY(g, to.elevation, pitch)
  return x === undefined || y === undefined ? undefined : turned(g, x, y, roll)
}

/** The waypoint's mark, from its middle: the corners and their arms, the point, and the texts beside it. */
export const HELD = { half: 17, arm: 8, dot: 2, text: 24, room: 60 }
/** Where the mark is, none once all of its square is off the picture; `side`: its texts are at its left where a scale is at its right. */
export function heldAt(g: ReconGeometry, to: { bearing: number; elevation: number }, d: Attitude): { x: number; y: number; side: 1 | -1 } | undefined {
  const at = project(g, to, d)
  if (!at || at.x < -HELD.half || at.x > g.W + HELD.half || at.y < -HELD.half || at.y > g.H + HELD.half) return undefined
  return { ...at, side: at.x + HELD.text + HELD.room > g.W - SCALE.in - 20 ? -1 : 1 }
}

/** the lines of the ground's grid are gone where they would be nearer to each other than `from` px, and whole from `to` on */
const APART = { from: 3, to: 10 }
/** no nearer to the horizon than this is anything drawn, in px */
const NEAREST = 1
export interface GroundLine { x1: number; y1: number; x2: number; y2: number; /** 0 to 1 */ strength: number }
/**
 * The grid on the ground as a camera sees it, up to the horizon, before the roll and y down from the center. Its squares are some
 * half of the height wide. Of the lines far away only every second, fourth, eighth ... is left, each fading before it would run
 * into the next, and all fade out toward the horizon. Each line is in pieces of one strength.
 */
export function groundLines(g: Pick<ReconGeometry, 'W' | 'H' | 'F'>, d: { pitch: number; heading: number; north: number; east: number; height: number }): GroundLine[] {
  if (!(Math.abs(d.north) <= 1e9 && Math.abs(d.east) <= 1e9 && Math.abs(d.pitch) < BEHIND)) return []
  const height = Math.max(3, Math.min(50_000, d.height || 0))
  const cos = Math.cos(d.pitch * rad), tan = Math.tan(d.pitch * rad), ahead = Math.cos(d.heading * rad), aside = Math.sin(d.heading * rad)
  // `t`: how far under the horizon, from 0 there; `reach`: from the center to a corner
  const reach = Math.hypot(g.W, g.H) / 2, most = reach * cos - g.F * Math.sin(d.pitch * rad)
  if (most <= NEAREST) return []
  const y = (t: number) => t / cos + g.F * tan
  const level = Math.log2(height * 0.8), finest = 2 ** Math.floor(level)
  const levels = Math.ceil(Math.log2((height * g.F * APART.to) / (finest * NEAREST ** 2)))
  const bands = Array.from({ length: 33 }, (_, i) => NEAREST + (most - NEAREST) * (i / 32) ** 2)
  const out: GroundLine[] = []
  // a line is where `along * the way ahead + across * the way to the right` is `at`: on the picture, slope * t - across * x = along * F / cos
  for (const [along, across, position] of [[aside, ahead, d.east], [ahead, -aside, d.north]] as const) {
    const end = (along * g.F) / cos
    for (let k = 0; k <= levels; k++) {
      const spacing = finest * 2 ** k
      const far = height * ((spacing * most) / (height * APART.from) + Math.abs(along * tan))
      for (let n = Math.ceil((position - far) / spacing); n * spacing <= position + far; n++) {
        // the others are drawn with a wider spacing
        if (k < levels && n % 2 === 0) continue
        const slope = (n * spacing - position) / height - along * tan
        // px to the next one, for each px under the horizon
        const apart = spacing / (height * Math.hypot(slope, across))
        const strength = (t: number) => Math.max(0, Math.min(1, (t * apart - APART.from) / (APART.to - APART.from))) * Math.min(1, t / (0.4 * g.H)) ** 0.7 * (k === 0 ? 1 - (level - Math.floor(level)) : 1)
        let [from, to] = [Math.max(NEAREST, APART.from / apart), most]
        if (Math.abs(across) < 1e-6) {
          const t = end / slope
          if (t > from && t < to) out.push({ x1: -reach, y1: y(t), x2: reach, y2: y(t), strength: strength(t) })
          continue
        }
        const x = (t: number) => (slope * t - end) / across
        if (Math.abs(slope) > 1e-9) {
          const a = (end - across * reach) / slope, b = (end + across * reach) / slope
          from = Math.max(from, Math.min(a, b))
          to = Math.min(to, Math.max(a, b))
        } else if (Math.abs(x(0)) > reach) continue
        for (let i = 1; i < bands.length && from < to; i++) {
          if (bands[i]! <= from) continue
          const next = Math.min(to, bands[i]!)
          out.push({ x1: x(from), y1: y(from), x2: x(next), y2: y(next), strength: strength((from + next) / 2) })
          from = next
        }
      }
    }
  }
  return out
}

/** from the center to a line's inner and outer end */
export const RUNG = { from: 62, to: 104, end: 6 }
export interface Rung { deg: number; side: 1 | -1; y: number }
/** Each side's line every 10 degrees but at 0. One that the edge would cut is left out whole. */
export function rungs(g: ReconGeometry, d: Pick<Attitude, 'roll' | 'pitch'>): Rung[] {
  const out: Rung[] = [], { left, right, top, bottom } = g.ladder
  const inside = (p: { x: number; y: number }) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom
  for (let deg = -90; deg <= 90; deg += 10) {
    const y = deg ? elevationY(g, deg, d.pitch) : undefined
    if (y === undefined) continue
    for (const side of [-1, 1] as const) if (inside(turned(g, side * RUNG.from, y, d.roll)) && inside(turned(g, side * RUNG.to, y, d.roll))) out.push({ deg, side, y })
  }
  return out
}

export const TAPE = { px: 4.6, half: 150, y: 33, clear: 24, clearText: 30 }
const cardinals: Readonly<Record<number, string>> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }
export const three = (deg: number): string => String(((Math.trunc(deg) % 360) + 360) % 360).padStart(3, '0')
/** The heading's tape: `x` from the center, `text` at the tens. */
export function headingTicks(heading: number): { x: number; ten: boolean; text: string | undefined }[] {
  const out = [], reach = TAPE.half / TAPE.px
  for (let i = Math.ceil((heading - reach) / 5); i * 5 <= heading + reach; i++) {
    const x = (i * 5 - heading) * TAPE.px, ten = i % 2 === 0, at = ((i * 5) % 360 + 360) % 360
    if (Math.abs(x) >= TAPE.clear) out.push({ x, ten, text: ten && Math.abs(x) >= TAPE.clearText ? cardinals[at] ?? three(at) : undefined })
  }
  return out
}
export const held = (v: number, most: number): number => Math.max(-most, Math.min(most, v))
export const headingBug = (target: number, heading: number): number => held(angleDiff(target, heading) * TAPE.px, TAPE.half)

export const SCALE = { px: 11, reach: 66, in: 94 }
/** The smallest that puts the value under 40 steps. */
export const stepOf = (value: number): number => [1, 5, 10, 50].find((s) => Math.abs(value) / s < 40) ?? 50
/** A scale's ticks, `y` down from the center; none under `least`. */
export function scaleTicks(value: number, step: number, least = -Infinity): { y: number; fifth: boolean }[] {
  const out = [], reach = SCALE.reach / SCALE.px
  for (let i = Math.ceil(value / step - reach); i <= value / step + reach; i++) if (i * step >= least) out.push({ y: (value / step - i) * SCALE.px, fifth: i % 5 === 0 })
  return out
}
export const scaleBug = (target: number, value: number, step: number): number => held(((value - target) / step) * SCALE.px, SCALE.reach)

export const BANK = { y: 8, radius: 112, ticks: [0, 10, 20, 30, 45], most: 50 }
/** What a mark at the foot points at: `deg` from straight down, to the right; from the middle of the frame. */
export const bankAt = (deg: number, radius: number): { x: number; y: number } => ({ x: Math.sin(deg * rad) * radius, y: BANK.y + Math.cos(deg * rad) * radius })

export type Tone = 'plain' | 'caution' | 'warning'
const tone = (l: Level): Tone => (l === 'bad' ? 'warning' : l === 'caution' ? 'caution' : 'plain')
export const linkTone = (quality: number): Tone => (quality < 50 ? 'warning' : quality < 80 ? 'caution' : 'plain')
export const gpsRow = (fix: number, satellites: number): { text: string; tone: Tone } => ({ text: fix < 2 ? gpsText(fix)[0] : `${gpsText(fix)[0]} ${satellites}`, tone: fix < 3 ? 'warning' : 'plain' })
/** The EKF's and the vibration's marks are there only once they are not fine. */
export function health(d: { ekf: number; vibe: readonly number[] }): { id: 'ekf' | 'vibe'; text: string; tone: Tone }[] {
  return [{ id: 'ekf' as const, text: 'EKF', tone: tone(ekfLevel(d.ekf)) }, { id: 'vibe' as const, text: 'VIBE', tone: tone(vibeLevel(d.vibe)) }].filter((r) => r.tone !== 'plain')
}
