import { faded } from '../../theme/tokens.ts'
import type { HudData, HudOptions } from '../data.ts'
import { grid } from '../look.ts'
import type { Frame } from './frame.ts'
import { circle, line, shape, type TitanPainter } from './painter.ts'
import { clamp, type Fade } from './rules.ts'

/** The sky and the ground. TP HudPainter.cs DrawBackground; its bands of one color each are Skia's to be quick, and look the same. */
export function background(p: TitanPainter, f: Frame, d: HudData, { sky, ground }: Pick<HudOptions, 'sky' | 'ground'>): void {
  const { ctx, l } = p, reach = Math.hypot(l.W, l.H), half = reach / 2 + 2
  const y = f.pitch * l.ppd, extent = Math.max(l.H, half)
  p.turned(f.roll, () => {
    const fill = (from: number, to: number, [a, b]: readonly [string, string], seen: number, until: number) => {
      const shade = ctx.createLinearGradient(0, from, 0, Math.max(from + 1, to))
      shade.addColorStop(0, a)
      shade.addColorStop(1, b)
      ctx.fillStyle = shade
      ctx.fillRect(-half, seen, 2 * half, until - seen)
    }
    const horizon = clamp(y, -half, half)
    // the sky reaches under the ground's smoothed edge
    fill(-extent, y, sky, -half, horizon + 1)
    fill(y, extent, ground, horizon, half)
    grid(ctx, { H: l.H, ppd: l.ppd }, p.colors.symbol, { ...d, pitch: f.pitch, heading: f.heading }, clamp(0.12 * l.unit, 1, 2))
    // a thin band of light along the horizon
    const band = 2.5 * l.unit, glow = ctx.createLinearGradient(0, y - band, 0, y + band)
    // The color may be one the person chose by its name (OSD Color): its opacity was written after it as two digits,
    // which is no color for a name, and nothing after the ground was drawn
    for (const [at, alpha] of [[0, 0], [0.5, 0.3], [1, 0]] as const) glow.addColorStop(at, faded(p.colors.symbol, alpha))
    ctx.fillStyle = glow
    ctx.fillRect(-reach, y - band, 2 * reach, 2 * band)
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = p.colors.symbol
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(-reach, y)
    ctx.lineTo(reach, y)
    ctx.stroke()
    ctx.globalAlpha = 1
  })
}

/** Climb lines are solid; dive lines are dashed and bent by half their angle, their ends toward the horizon. TP HudPainter.cs DrawPitchLadder */
export function pitchLadder(p: TitanPainter, f: Frame): void {
  const { l } = p, u = l.unit, { symbol } = p.colors
  const fade: Fade = { kind: 'radial', x: 0, y: 0, inner: 0.68 * l.field, outer: l.field }
  const gap = 4.2 * u, tick = 0.9 * u
  p.turned(f.roll, () => {
    const at = (deg: number) => (f.pitch - deg) * l.ppd
    const seen = Array.from({ length: 37 }, (_, i) => i * 5 - 90).filter((deg) => Math.abs(at(deg)) <= l.field)
    const labels: { x: number; y: number; text: string; align: 'left' | 'right' }[] = []
    if (seen.includes(0)) p.stroke((path) => { for (const s of [-1, 1]) line(path, s * l.field, at(0), s * gap, at(0)) }, symbol, { width: 1.25 * l.line, fade })
    p.stroke((path) => {
      for (const deg of seen) {
        const y = at(deg)
        if (deg === 0) continue
        if (Math.abs(deg) === 90) {
          // zenith and nadir
          const r = 1.2 * u, d = (deg > 0 ? 0.35 : 0.7) * r
          circle(path, 0, y, r)
          line(path, -d, y - d, d, y + d)
          line(path, d, y - d, -d, y + d)
          continue
        }
        for (const s of [-1, 1]) {
          if (deg % 10) {
            // short and plain, and only with room for them
            if (l.detail !== 'full') continue
            const long = 2.2 * u
            if (deg > 0) line(path, s * gap, y, s * (gap + long), y)
            else for (const [from, to] of [[0, 0.4], [0.6, 1]] as const) line(path, s * (gap + from * long), y, s * (gap + to * long), y)
            continue
          }
          const long = 7 * u, bend = deg < 0 ? (-deg / 2) * (Math.PI / 180) : 0, toward = deg > 0 ? 1 : -1
          const dx = s * Math.cos(bend), dy = -Math.sin(bend), x = s * gap, outX = x + dx * long, outY = y + dy * long
          if (deg > 0) line(path, x, y, outX, outY)
          else {
            const dash = long / 4.2
            for (let i = 0; i < 3; i++) line(path, x + dx * i * 1.6 * dash, y + dy * i * 1.6 * dash, x + dx * (i * 1.6 + 1) * dash, y + dy * (i * 1.6 + 1) * dash)
          }
          path.lineTo(outX, outY + toward * tick)
          labels.push({ x: outX + dx * 0.8 * u, y: outY + dy * 0.8 * u + toward * tick * 0.5, text: String(deg), align: s < 0 ? 'right' : 'left' })
        }
      }
    }, symbol, { fade })
    if (l.detail !== 'minimal') for (const t of labels) p.fadedText(fade, t.x, t.y, t.text, t.align)
  })
}

/** The lower third of a circle, its pointer turning with the horizon. TP HudPainter.cs DrawBankScale */
export function bankScale(p: TitanPainter, f: Frame): void {
  const { cx, cy, unit: u, field: r } = p.l
  // from straight down, toward the right for a positive angle
  const along = (deg: number) => [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)] as const
  p.stroke((path) => {
    const [x, y] = along(60)
    path.moveTo(cx + x * r, cy + y * r)
    path.arc(cx, cy, r, Math.PI / 6, (5 * Math.PI) / 6)
    for (const deg of [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60]) {
      const [x, y] = along(deg), out = r + (deg % 30 ? 0.9 : 1.7) * u
      line(path, cx + x * r, cy + y * r, cx + x * out, cy + y * out)
    }
    shape(path, [[cx, cy + r + 0.25 * u], [cx - 0.7 * u, cy + r + 1.5 * u], [cx + 0.7 * u, cy + r + 1.5 * u]])
  }, p.colors.symbol)
  // bigger past 45 degrees, as the legacy one is bolder
  const [x, y] = along(f.roll), size = Math.abs(f.roll) > 45 ? 1.3 : 1
  const tip = r - 0.25 * u, back = r - size * 1.7 * u, across = size * 0.8 * u
  p.fill((path) => shape(path, [[cx + x * tip, cy + y * tip], [cx + x * back + y * across, cy + y * back - x * across], [cx + x * back - y * across, cy + y * back + x * across]]), p.colors.reference)
}

/** The nose, where the airframe points. It never moves, and is red with a link or without: it is no value. */
export function nose(p: TitanPainter, color: string): void {
  const { cx, cy, unit: u, line: width } = p.l
  p.stroke((path) => {
    path.moveTo(cx - 3.8 * u, cy)
    for (const [x, y] of [[-1.9, 0], [-0.95, 1.4], [0, 0], [0.95, 1.4], [1.9, 0], [3.8, 0]] as const) path.lineTo(cx + x * u, cy + y * u)
  }, color, { width: 1.5 * width })
}

/** Where it goes through the air, held at the edge of the field and crossed out past it. TP HudPainter.cs DrawFlightPathMarker */
export function flightPath(p: TitanPainter, f: Frame): void {
  if (!f.path) return
  const { cx, cy, unit: u, ppd, field, line: width } = p.l
  const far = Math.hypot(f.path.ssa, f.path.aoa) * ppd, limit = field - 3 * u, held = far > limit ? limit / far : 1
  const x = cx + f.path.ssa * ppd * held, y = cy + f.path.aoa * ppd * held, r = 1.5 * u
  p.stroke((path) => {
    circle(path, x, y, r)
    line(path, x - 2 * r, y, x - r, y)
    line(path, x + r, y, x + 2 * r, y)
    line(path, x, y - r, x, y - 2 * r)
    if (held === 1) return
    const d = 0.7 * r
    line(path, x - d, y - d, x + d, y + d)
    line(path, x + d, y - d, x - d, y + d)
  }, p.colors.reference, { width: 1.15 * width })
}
