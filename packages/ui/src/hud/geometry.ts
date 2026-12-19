/** Where things go, from the HUD's width and height. The constants are the mocks', checked at all four of their sizes. */
export interface HudGeometry {
  W: number
  H: number
  /** everything is drawn this much larger: the mocks' sizes are fixed, and a popped-out HUD would be tiny symbols in a large window */
  scale: number
  cx: number
  cy: number
  /** roll scale radius */
  R: number
  /** pixels per degree of pitch */
  ppd: number
  ladder: { x: number; y: number; w: number; h: number }
  tape: { top: number; height: number; left: number; right: number; width: number }
  /** top of the status strip */
  strip: number
}

export const HEADING_PX = 4.6
export const BAND = 26
export const STRIP = 44

export function geometry(width: number, height: number): HudGeometry {
  let scale = Math.max(1, Math.min(width / 960, height / 540))
  if (width < 400 || height < 225) scale = Math.max(0.25, Math.min(width / 400, height / 225))
  const W = width / scale, H = height / scale
  const cx = W / 2, cy = (H - BAND) / 2
  const R = Math.max(20, Math.min(116, cy - 56))
  const top = cy - R + 30
  return {
    W, H, scale, cx, cy, R,
    ppd: 6 * Math.min(1, Math.max(0.7, R / 100)),
    ladder: { x: cx - 128, y: top, w: 256, h: Math.max(0, Math.min(cy + 112, H - 86) - top) },
    tape: { top: 42, height: Math.max(0, H - 110), left: 14, right: W - 76, width: 62 },
    strip: H - STRIP,
  }
}

/** The signed difference from b to a in degrees, -180 to 180. */
export function angleDiff(a: number, b: number): number {
  const d = (a - b) % 360
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d
}

/** x of a bearing on the heading scale; `off` when it is past an end, where it is held. */
export function headingX(g: HudGeometry, bearing: number, heading: number): { x: number; off: boolean } {
  const x = g.cx + angleDiff(bearing, heading) * HEADING_PX
  const edge = 8
  return x < edge ? { x: edge, off: true } : x > g.W - edge ? { x: g.W - edge, off: true } : { x, off: false }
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

/** the steps the grid on the ground fades in by under the horizon */
export const GRID_STEPS = 24
const deg = (r: number) => (r * 180) / Math.PI
/**
 * The grid on the ground under the vehicle, in the pitch ladder's projection, so it slides by as the vehicle flies: its
 * lines before the roll, y down from the center. TP HudPainter.cs DrawGroundGrid. Its spacing doubles with height;
 * every other line, about to go, is fainter (`odd`, 0 to 1), so that none pops. `path` is asked for the path of each
 * step of the fade: the even lines' 0 to GRID_STEPS, then the odd ones'.
 */
export function groundGrid(g: HudGeometry, d: { pitch: number; heading: number; north: number; east: number; height: number }, path: (step: number) => Pick<Path2D, 'moveTo' | 'lineTo'>): { odd: number } {
  if (!(Math.abs(d.north) <= 1e9 && Math.abs(d.east) <= 1e9)) return { odd: 0 }
  const height = Math.max(3, Math.min(50_000, d.height || 0))
  const level = Math.log2(height * 0.8)
  const spacing = 2 ** Math.floor(level)
  const reach = 14 * height, count = Math.ceil(reach / spacing), samples = 40
  // the lines fade in over the first 0.4 of the HUD's height under the horizon
  const fadeDepth = 0.4 * g.H
  for (const northSouth of [true, false]) {
    const position = northSouth ? d.east : d.north
    const first = Math.floor(position / spacing)
    for (let k = -count; k <= count; k++) {
      const offset = (first + k) * spacing - position
      if (Math.abs(offset) > reach) continue
      const set = (first + k) % 2 === 0 ? 0 : GRID_STEPS + 1
      let on = -1
      let last: { x: number; y: number; depth: number } | undefined
      for (let i = 0; i <= samples; i++) {
        // denser near the vehicle, where the lines sweep fastest
        const t = (2 * i) / samples - 1
        const along = reach * t * Math.abs(t)
        const north = northSouth ? along : offset, east = northSouth ? offset : along
        const relative = angleDiff(deg(Math.atan2(east, north)), d.heading)
        if (Math.abs(relative) >= 100) {
          last = undefined
          on = -1
          continue
        }
        const depth = deg(Math.atan2(height, Math.hypot(north, east))) * g.ppd
        const x = relative * g.ppd, y = d.pitch * g.ppd + depth
        if (last) {
          const step = set + Math.min(GRID_STEPS, Math.floor(((last.depth + depth) / 2 / fadeDepth) * GRID_STEPS))
          const p = path(step)
          if (step !== on) p.moveTo(last.x, last.y)
          p.lineTo(x, y)
          on = step
        }
        last = { x, y, depth }
      }
    }
  }
  return { odd: 1 - (level - Math.floor(level)) }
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
