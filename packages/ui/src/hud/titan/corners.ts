import type { Alert, Battery, Frame } from './frame.ts'
import type { TitanPainter } from './painter.ts'
import { ITEM_LINE, ITEM_PAIR, distance, fit, fitItems, join, labelSize, lift, lineAt, messageFit, round, time, type Rect } from './rules.ts'

const DIM = 0.85
const color = (p: TitanPainter, alert: Alert, well: string) => (alert === 2 ? p.colors.warning : alert === 1 ? p.colors.caution : well)

/** The link as its bars and quality, the EKF and the vibration in the color of how they are, and a busy processor. TP HudPainter.cs DrawSystems */
export function systems(p: TitanPainter, f: Frame): void {
  const { l, taken } = p, { unit: u, small: size, margin: left } = l
  let y = left + 0.5 * size + 0.2 * u
  p.column.top = left
  for (const row of f.systems) {
    const own = row.color ?? color(p, row.alert, p.colors.good)
    let x = left
    if (row.signal !== undefined) {
      // three bars, lit past 20, 50 and 80%
      const quality = row.signal, bottom = y + 0.4 * size
      const bars = (lit: boolean) => (path: Path2D) => {
        for (const [i, past] of [20, 50, 80].entries()) {
          const height = (0.4 + 0.3 * i) * 0.8 * size
          if (quality > past === lit) path.rect(left + i * 0.75 * u, bottom - height, 0.45 * u, height)
        }
      }
      p.fill(bars(true), own)
      p.fill(bars(false), p.colors.symbol, 0.35)
      x += 1.95 * u + 0.6 * u
    }
    // the quality in the HUD's own color, as its bars say how it is
    const width = p.text(x, y, size, row.text, row.signal !== undefined && f.live ? p.colors.symbol : own, { bold: row.id !== undefined })
    if (row.id) p.zones.push({ id: row.id, x: left - 0.4 * u, y: y - 0.75 * size, w: x - left + width + 0.8 * u, h: 1.5 * size })
    taken.leftHead = join(taken.leftHead, lineAt(left, y, x - left + Math.max(width, row.widest ? p.measure(size, row.widest) : 0), size))
    p.column.top = y + 0.75 * size + 1.2 * u
    y += 1.8 * size
  }
}

/** TP HudPainter.cs DrawBatteries */
export function batteries(p: TitanPainter, f: Frame): void {
  let y = p.l.margin + 0.5 * p.l.text + 0.2 * p.l.unit
  for (const b of f.batteries) if (b.voltage !== undefined || b.remaining !== undefined) y = battery(p, b, y)
}
function battery(p: TitanPainter, b: Battery, y: number): number {
  const { l, taken } = p, { unit: u, text, small } = l, right = l.W - l.margin
  const own = color(p, b.alert, p.colors.symbol), take = (r: Rect) => { taken.rightHead = join(taken.rightHead, r) }
  // what keeps clear of the corner goes by each value at its widest, so that it doesn't move as they change
  const [head, widest] = b.remaining === undefined ? [`${(b.voltage ?? 0).toFixed(1)}V`, '00.0V'] : [`${round(b.remaining)}%`, '100%']
  const width = Math.max(p.measure(text, widest), p.text(right, y, text, head, own, { align: 'right' }))
  if (l.detail === 'minimal') {
    take(lineAt(right - width, y, width, text))
    return y + 1.6 * text
  }
  const labelRight = right - width - 0.4 * u, labelLeft = labelRight - p.text(labelRight, y, small, b.label, own, { align: 'right', alpha: DIM })
  take(lineAt(labelLeft, y, right - labelLeft, text))
  y += 0.5 * text + 0.7 * u
  if (b.remaining !== undefined) {
    // ten segments, green while the pack is well
    const wide = p.measure(text, '100%') + p.measure(small, `${b.label} `), h = 0.75 * u, gap = 0.3 * u, w = (wide - 9 * gap) / 10, lit = round(b.remaining / 10), top = y
    const segments = (from: number, to: number) => (path: Path2D) => { for (let i = from; i < to; i++) path.rect(right - wide + i * (w + gap), top, w, h) }
    p.fill(segments(0, lit), b.alert ? own : p.colors.good)
    p.stroke(segments(lit, 10), own, { width: 0.5 * l.line, alpha: 0.5 })
    take({ left: right - wide, top, right, bottom: top + h })
    y += h + 0.6 * u
  }
  const details: { now: string; widest: string }[] = []
  if (b.voltage !== undefined) details.push(b.cells ? { now: `${b.cells}S ${(b.voltage / b.cells).toFixed(2)}V`, widest: '0S 0.00V' } : { now: `${b.voltage.toFixed(1)}V`, widest: '00.0V' })
  if (b.current !== undefined && l.detail === 'full') details.push({ now: `${b.current.toFixed(1)}A`, widest: '00.0A' })
  y += 0.5 * small
  if (details.length) {
    const w = Math.max(p.measure(small, details.map((d) => d.widest).join(' ')), p.text(right, y, small, details.map((d) => d.now).join(' '), own, { align: 'right', alpha: DIM }))
    take(lineAt(right - w, y, w, small))
  }
  return y + 0.5 * small + 1.6 * u + 0.5 * text
}

/** The wind and, over it, home, from the bottom right corner up; the arrows are as seen from the nose. TP HudPainter.cs DrawNavigation */
export function homeAndWind(p: TitanPainter, f: Frame, units: { speed: string; dist: string }): void {
  const { l, taken } = p, { unit: u, small } = l, { symbol } = p.colors, arrow = 1.1 * small
  let y = l.H - l.margin - 0.5 * small
  const row = (label: string, bearing: number | undefined, own: string, value: string) => {
    const right = l.W - l.margin
    let x = right - p.text(right, y, small, value, symbol, { align: 'right' })
    if (bearing !== undefined) {
      p.arrow(x - 0.5 * u - arrow / 2, y, arrow, bearing - f.heading, own)
      x -= 0.5 * u + arrow
    }
    x -= 0.6 * u
    x -= p.text(x, y, small, label, symbol, { align: 'right', alpha: DIM })
    taken.rightFoot = join(taken.rightFoot, lineAt(x, y, right - x, arrow))
    y -= 1.9 * small
  }
  // the arrow shows where the wind blows to
  if (f.wind) row('WIND', f.wind.speed >= 0.05 ? f.wind.from + 180 : undefined, symbol, `${f.wind.speed.toFixed(1)}${units.speed}`)
  // TP writes HOME; by the maintainer, H (F-79)
  if (f.home && l.detail === 'full') row('H', f.home.distance > 0 ? f.home.bearing : undefined, p.colors.good, distance(f.home.distance, units.dist))
}

/**
 * The bottom left corner, from its foot up: the ETA, where the autopilot is going, whether a disarmed vehicle is ready
 * to arm, and the safety switch. Armed or not is in the top bar. TP HudPainter.cs DrawTarget, DrawArming
 */
export function targetAndArming(p: TitanPainter, f: Frame, dist: string): void {
  const { l, taken } = p, { unit: u, small, margin: left } = l, { symbol } = p.colors
  let y = l.H - left - 0.5 * small, top: number | undefined
  const took = (width: number, height = small) => {
    taken.leftFoot = join(taken.leftFoot, lineAt(left, y, width, height))
    top = y - 0.5 * small
  }
  if (f.target) {
    const { eta, label, bearing } = f.target
    if (eta !== undefined) {
      const x = left + p.text(left, y, small, 'ETA', symbol, { alpha: DIM }) + 0.6 * u
      took(x + p.text(x, y, small, time(eta), symbol) - left)
      y -= 1.9 * small
    }
    const arrow = 1.1 * small
    let x = left + p.text(left, y, small, label, symbol, { alpha: DIM }) + 0.6 * u
    if (f.target.distance > 0) {
      p.arrow(x + arrow / 2, y, arrow, bearing - f.heading, p.colors.target)
      x += arrow + 0.5 * u
    }
    took(x + p.text(x, y, small, distance(f.target.distance, dist), symbol) - left, arrow)
    y -= 1.7 * small
  }
  if (f.prearm) {
    const ready = f.prearm === 'ready'
    const width = p.text(left, y, small, ready ? 'READY TO ARM' : 'NOT READY', ready ? p.colors.good : p.colors.caution, { bold: true })
    p.zones.push({ id: 'prearm', x: left - 0.4 * u, y: y - 0.75 * small, w: width + 0.8 * u, h: 1.5 * small })
    took(width)
    y -= 1.7 * small
  }
  if (f.safety) took(p.text(left, y, small, 'SAFETY ON', p.colors.caution))
  p.column.bottom = top === undefined ? l.H - left : top - 1.2 * u
}

/** The user's readouts as text alone, in the column between the left corners and clear of the speed tape. TP HudPainter.cs DrawUserItems */
export function userItems(p: TitanPainter, f: Frame, speedShown: boolean): void {
  const { l, taken } = p, { unit: u, small } = l, { symbol } = p.colors
  const pad = 0.6 * u, left = Math.max(1, l.margin - pad) + pad
  let { top, bottom } = p.column
  // or of the pitch ladder, without the tape
  const right = speedShown ? l.cx - l.tapeOffset - p.speedReach - pad : l.cx - l.field - 2 * u
  // under its caption and over the line under it, where those reach as far
  if (speedShown && taken.speedCaption && taken.speedCaption.left < right + pad) top = Math.max(top, taken.speedCaption.bottom + pad)
  if (speedShown && taken.speedFoot && taken.speedFoot.left < right + pad) bottom = Math.min(bottom, taken.speedFoot.top - pad)
  const fits = fitItems(f.items, right - left - pad, bottom - top - 2 * pad, small, p.measure)
  if (!fits) return
  const { size, shown, more, wide } = fits, label = labelSize(size)
  let y = top + pad
  for (const item of f.items.slice(0, shown)) {
    p.text(left, y + 0.65 * size, label, fit(label, item.label, wide, p.measure), symbol)
    if (item.value !== undefined) {
      // smaller where it is wider than the column: a number cut short would read as another
      p.text(left, y + 1.65 * size, size * Math.min(1, wide / (p.measure(size, item.value, true) || 1)), item.value, symbol, { bold: true })
    }
    y += (item.value === undefined ? ITEM_LINE : ITEM_PAIR) * size
  }
  if (more) p.text(left, y + 0.65 * size, label, more, symbol)
}

/** TP HudPainter.cs DrawFlightMode */
export function flightMode(p: TitanPainter, f: Frame): void {
  const { l } = p, { cx, unit: u } = l, size = l.detail === 'minimal' ? l.text : l.large
  const half = p.measure(size, f.mode, true) / 2 + 1.2 * u, h = 0.72 * size, y = l.H - l.margin - h, arm = 0.9 * u
  p.plate((path) => { path.rect(cx - half, y - h, 2 * half, 2 * h) })
  p.stroke((path) => {
    for (const s of [-1, 1]) {
      const x = cx + s * half
      path.moveTo(x - s * arm, y - h)
      path.lineTo(x, y - h)
      path.lineTo(x, y + h)
      path.lineTo(x - s * arm, y + h)
    }
  }, p.colors.symbol)
  p.text(cx, y, size, f.mode, p.colors.symbol, { align: 'center', bold: true })
}

/** Callouts over the middle, one over the other, their frames flashing; a message over the flight mode. TP HudPainter.cs DrawAlerts */
export function alerts(p: TitanPainter, f: Frame, framed: boolean): void {
  const { l, taken } = p, { cx, unit: u, large } = l, h = 1.6 * large
  for (const [i, text] of f.callouts.entries()) {
    const w = p.measure(large, text) + 2 * large, y = l.cy - 0.42 * l.field - i * (h + 0.8 * u)
    const box = (path: Path2D) => { path.rect(cx - w / 2, y - h / 2, w, h) }
    p.plate(box)
    if (framed) p.stroke(box, p.colors.warning)
    p.text(cx, y, large, text, p.colors.warning, { align: 'center' })
  }
  if (!f.message) return
  // as wide as it needs up to the HUD's width; raised over the corners' rows and the lines under the tapes where it would cover them
  const { text, size, width } = messageFit(f.message.text, l.W - 2 * (l.margin + u), l, p.measure)
  const at = lift({ left: cx - width / 2, top: l.messageBottom - 1.6 * size, right: cx + width / 2, bottom: l.messageBottom }, [taken.leftFoot, taken.rightFoot, taken.speedFoot, taken.altitudeFoot], 0.5 * u)
  p.plate((path) => { path.rect(at.left, at.top, width, at.bottom - at.top) })
  p.text(cx, (at.top + at.bottom) / 2, size, text, color(p, f.message.alert, p.colors.symbol), { align: 'center' })
}
