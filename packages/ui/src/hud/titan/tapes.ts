import type { Frame } from './frame.ts'
import { circle, line, shape, type TitanPainter } from './painter.ts'
import { HEADING_RANGE, clamp, headingMarks, headingOff, lineAt, near, rollingDigits, round, signed, tapeMarks, tapeSteps, type Fade } from './rules.ts'

const cardinals = ['N', 'E', 'S', 'W']

/** The heading tape along the top, with the bugs under it. TP HudPainter.cs DrawHeadingTape */
export function headingTape(p: TitanPainter, f: Frame): void {
  const { l, taken } = p, { cx, unit: u, small, large } = l, { symbol } = p.colors
  // clear of the rows in the corners
  const half = Math.max(10 * u, Math.min(0.27 * l.W, l.tapeOffset - 6 * u, taken.leftHead ? cx - taken.leftHead.right - 1.5 * u : Infinity, taken.rightHead ? taken.rightHead.left - cx - 1.5 * u : Infinity))
  const px = half / HEADING_RANGE, fade: Fade = { kind: 'horizontal', x: cx, y: 0, inner: 0.7 * half, outer: half }
  const labelY = l.margin + 0.5 * small + 0.2 * u, baseY = labelY + 0.6 * small + 1.5 * u
  const at = (bearing: number) => {
    const { off, held } = headingOff(bearing, f.heading)
    return { x: cx + clamp(off, -HEADING_RANGE, HEADING_RANGE) * px, held }
  }

  // the readout is on the tape's center, over the marks it would hide
  const text = String(round(f.heading) % 360).padStart(3, '0')
  const boxHalf = (p.measure(large, text) + 1.6 * u) / 2, top = labelY - 0.65 * large, bottom = top + 1.3 * large
  const step = 10 * px >= 2.4 * p.measure(small, '00') ? 10 : 30
  const marks = headingMarks(f.heading).filter((m) => Math.abs(m.off * px) >= boxHalf + 0.4 * u)
  p.stroke((path) => { for (const m of marks) line(path, cx + m.off * px, baseY, cx + m.off * px, baseY - (m.deg % 10 ? 0.7 : 1.4) * u) }, symbol, { fade })
  if (l.detail !== 'minimal') {
    for (const { deg, off } of marks) {
      if (deg % step || Math.abs(off * px) <= boxHalf + 0.8 * small) continue
      p.fadedText(fade, cx + off * px, labelY, deg % 90 ? String(deg / 10).padStart(2, '0') : cardinals[deg / 90]!, 'center')
    }
  }

  // where the heading will be at this rate of turn
  if (Math.abs(f.turn) * px > boxHalf) {
    const end = cx + f.turn * px
    p.stroke((path) => {
      line(path, cx + Math.sign(f.turn) * boxHalf, baseY, end, baseY)
      line(path, end, baseY - 0.7 * u, end, baseY + 0.7 * u)
    }, p.colors.trend, { width: 1.6 * l.line })
  }
  const y = baseY + 0.5 * u
  if (f.track !== undefined && !headingOff(f.track, f.heading).held) {
    const { x } = at(f.track)
    p.fill((path) => shape(path, [[x, y], [x - 0.6 * u, y + u], [x + 0.6 * u, y + u]]), symbol)
  }
  if (f.targetHeading !== undefined) {
    const { x } = at(f.targetHeading)
    p.fill((path) => shape(path, ([[-0.4, 0], [-1, 0], [-1, 1.1], [1, 1.1], [1, 0], [0.4, 0], [0, 0.55]] as const).map(([dx, dy]) => [x + dx * u, y + dy * u])), p.colors.target)
  }
  if (f.home && f.home.distance > 0) {
    // off the tape it is at its end, with a chevron pointing on round
    const { x: end, held } = at(f.home.bearing), x = end - held * 0.75 * small, below = y + 1.8 * u + 0.5 * small, s = 0.3 * small
    p.text(x, below, small, 'H', p.colors.good, { align: 'center' })
    if (held) {
      p.stroke((path) => {
        path.moveTo(end - held * s, below - s)
        path.lineTo(end, below)
        path.lineTo(end - held * s, below + s)
      }, p.colors.good)
    }
  }

  const caret = 0.7 * u, tip = Math.max(bottom + caret, baseY + 0.3 * u)
  const box = (path: Path2D) => shape(path, [[cx - boxHalf, top], [cx + boxHalf, top], [cx + boxHalf, bottom], [cx + caret, bottom], [cx, tip], [cx - caret, bottom], [cx - boxHalf, bottom]])
  p.plate(box)
  p.stroke(box, symbol)
  p.text(cx, (top + bottom) / 2, large, text, symbol, { align: 'center' })
  if (l.detail !== 'minimal') crossTrack(p, f, y + 2 * u + small)
}

/** How far off its track: a dot each 20 m, the diamond on the track. TP HudPainter.cs DrawCrossTrack */
export function crossTrack(p: TitanPainter, f: Frame, top: number): void {
  if (f.xtrack === undefined) return
  const { cx, unit: u } = p.l, y = top + 0.6 * u, dots = f.xtrack / 20
  p.stroke((path) => {
    for (const k of [-2, -1, 1, 2]) circle(path, cx + k * 5 * u, y, 0.32 * u)
    line(path, cx, y - 0.8 * u, cx, y + 0.8 * u)
  }, p.colors.symbol, { alpha: 0.8 })
  const x = cx + clamp(dots, -2.4, 2.4) * 5 * u, d = 0.75 * u
  const diamond = (path: Path2D) => shape(path, [[x, y - d], [x + d, y], [x, y + d], [x - d, y]])
  // hollow past the last dot
  if (Math.abs(dots) > 2.4) p.stroke(diamond, p.colors.target)
  else p.fill(diamond, p.colors.target)
}

interface Tape {
  /** 1 the right side, -1 the left */
  out: 1 | -1
  value: number
  /** shown each side of the value */
  range: number
  trend: number
  target: number | undefined
  /** hatched below zero */
  ground: boolean
  /** nothing below zero */
  positive: boolean
  alert: boolean
  caption: string
  digits: number
}
/** TP HudPainter.cs DrawTape */
function tape(p: TitanPainter, t: Tape): void {
  const { l, taken } = p, { cy, unit: u, small, large } = l, { symbol, target } = p.colors
  const x = l.cx + t.out * l.tapeOffset, top = cy - l.tapeHalf, bottom = cy + l.tapeHalf
  const px = l.tapeHalf / t.range, at = (v: number) => cy - (v - t.value) * px
  const fade: Fade = { kind: 'vertical', x, y: cy, inner: 0.55 * l.tapeHalf, outer: l.tapeHalf }
  const boxHeight = 1.4 * large, full = l.detail !== 'minimal'
  const marks = tapeMarks(t.value, t.range, tapeSteps(px, l), t.positive), end = t.positive ? Math.min(bottom, at(0)) : bottom
  p.stroke((path) => {
    if (end > top) line(path, x, top, x, end)
    for (const m of marks) line(path, x, at(m.value), x + t.out * (m.major ? 1.6 : 0.8) * u, at(m.value))
  }, symbol, { fade })
  if (full) for (const m of marks) if (m.major && Math.abs(at(m.value) - cy) > boxHeight / 2 + 0.5 * small) p.fadedText(fade, x + t.out * 2.3 * u, at(m.value), String(round(m.value)), t.out > 0 ? 'left' : 'right')

  if (t.ground && t.value - t.range < 0) {
    const ground = Math.max(top, at(0)), width = 1.6 * u, step = 0.9 * u
    p.stroke((path) => {
      line(path, x, ground, x + t.out * width, ground)
      for (let y = ground + step; y < bottom + width; y += step) {
        const from = Math.min(y, bottom), to = Math.max(ground, y - width)
        if (from > to) line(path, x + t.out * (y - from), from, x + t.out * (y - to), to)
      }
    }, symbol, { width: 0.6 * l.line, alpha: 0.75, fade })
  }
  if (t.target !== undefined) {
    // held at the tape's end, with its value, when it is off it
    const y = clamp(at(t.target), top, bottom)
    p.fill((path) => shape(path, [[x - t.out * 0.35 * u, y], [x - t.out * 1.7 * u, y - 0.85 * u], [x - t.out * 1.7 * u, y + 0.85 * u]]), target)
    if (full && at(t.target) !== y) p.text(x - t.out * 2.3 * u, y, small, String(round(t.target)), target, { align: t.out > 0 ? 'right' : 'left' })
  }
  // where the value will be in a few seconds
  const trendY = clamp(at(t.value + t.trend), top, bottom)
  if (Math.abs(trendY - cy) > boxHeight / 2 + 0.5 * u) {
    const tx = x - t.out * 0.55 * u, head = trendY < cy ? 0.7 * u : -0.7 * u
    p.stroke((path) => {
      line(path, tx, cy, tx, trendY)
      path.moveTo(tx - 0.45 * u, trendY + head)
      path.lineTo(tx, trendY)
      path.lineTo(tx + 0.45 * u, trendY + head)
    }, p.colors.trend, { width: 1.3 * l.line })
  }

  // the readout, over the tape's center and pointing at its spine
  const color = t.alert ? p.colors.warning : symbol, advance = p.measure(large, '0'), wide = t.digits * advance
  const neck = x + t.out * 1.4 * u, far = neck + t.out * (wide + 1.4 * u), h = boxHeight / 2
  const box = (path: Path2D) => shape(path, [[x + t.out * 0.3 * u, cy], [neck, cy - 0.32 * boxHeight], [neck, cy - h], [far, cy - h], [far, cy + h], [neck, cy + h], [neck, cy + 0.32 * boxHeight]])
  p.plate(box, true)
  p.stroke(box, color)
  const right = Math.max(neck, far) - 0.7 * u, { ctx } = p
  ctx.save()
  ctx.beginPath()
  ctx.rect(right - wide - 0.3 * u, cy - h + 0.5 * l.line, wide + 0.3 * u, boxHeight - l.line)
  ctx.clip()
  // a row is far enough from the next that a resting digit's neighbors stay outside the box
  for (const d of rollingDigits(t.value)) p.text(right - (d.place + 1) * advance, cy + d.row * 1.2 * large, large, d.text, color)
  ctx.restore()
  if (t.out < 0) p.speedReach = Math.max(2.3 * u + p.measure(small, '000'), Math.abs(far - x)) + l.line

  if (!full) return
  // over the tape, where the rows in its corner leave room
  const width = p.measure(small, t.caption), captionY = top - 2.2 * u
  const caption = lineAt(t.out > 0 ? x : x - width, captionY, width, small)
  if (near(caption, t.out > 0 ? taken.rightHead : taken.leftHead, 0.5 * u)) return
  p.text(x, captionY, small, t.caption, symbol, { align: t.out > 0 ? 'left' : 'right', alpha: 0.85 })
  if (t.out < 0) taken.speedCaption = caption
}

/** A line under a tape, where the rows in its corner leave room; `widest` holds what keeps clear of it still. */
function foot(p: TitanPainter, out: 1 | -1, text: string, widest: string, color: string): void {
  const { l, taken } = p, x = l.cx + out * l.tapeOffset, y = l.cy + l.tapeHalf + 1.4 * l.unit
  const width = Math.max(p.measure(l.small, text), p.measure(l.small, widest)), at = lineAt(out > 0 ? x : x - width, y, width, l.small)
  if (near(at, out > 0 ? taken.rightFoot : taken.leftFoot, 0.5 * l.unit)) return
  p.text(x, y, l.small, text, color, { align: out > 0 ? 'left' : 'right' })
  if (out > 0) taken.altitudeFoot = at
  else taken.speedFoot = at
}

export function speedTape(p: TitanPainter, { speed, groundspeed }: Frame, unit: string): void {
  tape(p, { ...speed, out: -1, ground: false, positive: true, alert: speed.low, caption: `${speed.air ? 'AS' : 'GS'} ${unit}`, digits: 3 })
  if (speed.air && p.l.detail !== 'minimal') foot(p, -1, `GS ${round(groundspeed.value)}`, 'GS 000', groundspeed.low ? p.colors.caution : p.colors.symbol)
}
export function altitudeTape(p: TitanPainter, { alt, climb }: Frame, unit: string): void {
  tape(p, { ...alt, out: 1, positive: false, alert: false, caption: `ALT ${unit}`, digits: 4 })
  if (p.l.detail !== 'minimal') foot(p, 1, `VS ${signed(climb)}`, 'VS +00.0', p.colors.symbol)
}
