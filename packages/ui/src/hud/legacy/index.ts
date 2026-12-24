import { byName, type HudData, type HudOptions, type HudPart } from '../data.ts'
import type { Zone } from '../look.ts'
import { token } from '../../theme/tokens.ts'
import { batteryIcon, ekfIcon, gpsIcon, icon, vibeIcon } from './icons.ts'
import { clamp, courseMark, headingMarks, int, ladder, layout, onBar, rate, slot, target, type Layout } from './rules.ts'
import { LegacyText } from './text.ts'

/** TP has these by .NET's names: Green, Red, Blue, Yellow and Orange */
const c = {
  get ink() { return token('hud.legacy.ink') },
  get mark() { return token('hud.legacy.mark') },
  get good() { return token('hud.legacy.good') },
  get warning() { return token('hud.legacy.warning') },
  get home() { return token('hud.legacy.home') },
  get notice() { return token('hud.legacy.notice') },
  get caution() { return token('hud.legacy.caution') },
  get lowPlate() { return token('hud.legacy.lowPlate') },
  get ground() { return token('hud.legacy.ground') },
}
const plate = () => token('hud.plate'), dark = () => token('hud.readout')
const rad = Math.PI / 180
type Point = readonly [number, number]

class Legacy {
  readonly ctx: CanvasRenderingContext2D
  readonly l: Layout
  readonly d: HudData
  /** the HUD's color, light gray without a link */
  readonly color: string
  readonly text: LegacyText
  readonly zones: Zone[] = []
  constructor(ctx: CanvasRenderingContext2D, l: Layout, d: HudData, color: string) {
    this.ctx = ctx
    this.l = l
    this.d = d
    this.color = color
    this.text = new LegacyText(ctx, l.W)
  }
  line(x1: number, y1: number, x2: number, y2: number, color = this.color, width = 2, alpha = 1): void {
    const { ctx } = this
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  shape(points: readonly Point[], { fill, stroke, width = 2 }: { fill?: string; stroke?: string; width?: number }): void {
    const { ctx } = this
    ctx.beginPath()
    for (const [i, [x, y]] of points.entries()) if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y)
    ctx.closePath()
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (!stroke) return
    ctx.lineJoin = 'miter'
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.stroke()
  }
  rect(x: number, y: number, w: number, h: number, fill: string): void {
    this.ctx.fillStyle = fill
    this.ctx.fillRect(x, y, w, h)
  }
  at(x: number, y: number, turned: number, draw: () => void): void {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(turned * rad)
    draw()
    ctx.restore()
  }
  image(name: string, x: number, y: number, w: number, h: number): void {
    const image = icon(name)
    if (image) this.ctx.drawImage(image, x, y, w, h)
  }
}

/** Legacy, the HUD that TP had before Titan: one frame of it, as drawHud. TP HUD.cs doPaint, at eb0ba7f0d */
export function drawLegacy(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, data: HudData, o: HudOptions, now: number): Zone[] {
  const connected = data.connected && !data.lost, lame = ![data.roll, data.pitch, data.heading].every((v) => !Number.isNaN(v))
  const d = lame ? { ...data, roll: 0, pitch: 0, heading: 0 } : data
  const l = layout(int(width), int(height)), p = new Legacy(ctx, l, d, connected ? o.color : token('hud.lost'))
  const shows = (part: HudPart) => !o.hide.has(part)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.letterSpacing = '0px'
  ctx.fontKerning = 'none'
  ctx.lineCap = 'butt'
  ctx.imageSmoothingQuality = 'high'
  if (o.background === 'horizon') horizon(p, o.sky, o.ground)
  ctx.save()
  // clear of the heading bar
  ctx.beginPath()
  ctx.rect(0, int(l.H / 14), l.W, l.H - int(l.H / 14))
  ctx.clip()
  if (shows('attitude')) attitude(p)
  if (shows('aoa')) flightPath(p)
  ctx.restore()
  if (shows('heading')) headingBar(p, o.target)
  if (shows('xtrack')) track(p)
  if (shows('speed')) speedTape(p, shows)
  if (shows('altitude')) altitudeTape(p)
  if (shows('link')) signal(p)
  if (shows('aoa')) attack(p)
  if (shows('battery')) batteries(p)
  if (shows('gps')) for (const [i, fix] of [d.gps, d.gps2].entries()) if (i === 0 || fix > 0) p.image(gpsIcon(fix), slot(l, i === 0 && d.gps2 > 0 ? 2 : 1), l.icon.y, l.icon.w, l.icon.h)
  if (lame) p.text.draw(`NaN Error ${new Date(now).toLocaleString()}`, int(l.H / 30) + 10, c.warning, 50, 50)
  let y = l.hh + 5
  for (const item of byName(d.items)) {
    p.text.draw(item.label + (item.name === 'string' ? '' : item.value), l.f - 2, p.color, int(l.W / 8) + 20, y)
    y += l.f + 1
  }
  words(p, now)
  marks(p, o, shows)
  mode(p)
  ctx.restore()
  return p.zones
}

function horizon(p: Legacy, sky: readonly [string, string], ground: readonly [string, string]): void {
  const { ctx, l, d } = p, y = d.pitch * l.ppd
  // the turned corners are half the diagonal away
  const reach = Math.hypot(l.hw, l.hh) + 2, X = Math.max(l.hw * 2, reach), Y = Math.max(l.hh * 2, reach)
  p.at(int(l.W / 2), int(l.H / 2), -d.roll, () => {
    const fill = (from: number, to: number, [a, b]: readonly [string, string]) => {
      if (to <= from) return
      const shade = ctx.createLinearGradient(0, from, 0, to)
      shade.addColorStop(0, a)
      shade.addColorStop(1, b)
      ctx.fillStyle = shade
      ctx.fillRect(-X, from, 2 * X, to - from)
    }
    fill(-Y, y, sky)
    fill(y, Y, ground)
    p.line(-X, y, X, y)
  })
}

function attitude(p: Legacy): void {
  const { ctx, l, d, text } = p, { W, H, f, hw, hh, ppd } = l, x = int(W / 2), y = int(H / 2)
  p.at(x, y, -d.roll, () => {
    const short = int(W / 14), long = int(W / 10)
    for (const a of ladder(d.pitch)) {
      const at = (d.pitch - a) * ppd, half = a % 10 ? short : long
      p.line(-half, at, half, at, a === 0 ? c.good : p.color)
      if (a % 10 === 0) text.draw(String(a), f + 2, p.color, -long - f, at - f / 1.5, true)
    }
  })
  // the bank: its needle stays, the scale turns
  const u = int(H / 66), out = int((H / 15) * 4.9), n = u + 2
  p.at(x, y, 0, () => { p.shape([[0, -n * 2 - out], [-n, -n - out], [n, -n - out]], { stroke: c.warning, width: Math.abs(d.roll) > 45 ? 4 : 2 }) })
  for (const a of [-60, -45, -30, -15, 0, 15, 30, 45, 60]) {
    p.at(x, y, a - d.roll, () => {
      p.line(0, -u * 3 - out, 0, -u * 4 - out)
      const label = String(Math.abs(a))
      text.draw(label, f, p.color, (-f * label.length) / 4, -u * 4 - out - f - 4)
    })
  }
  p.at(x, y, 0, () => {
    ctx.strokeStyle = p.color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(0, 0, out + u * 3, (210 - d.roll) * rad, (330 - d.roll) * rad)
    ctx.stroke()
    // the nose
    const left = -int(hw / 2), right = left + hw, wing = int(hw / 5), down = int(hh / 10)
    for (const [x1, y1, x2, y2] of [[left - wing, 0, left, 0], [right, 0, right + wing, 0], [-1, 0, right - int(hw / 3), down], [1, 0, left + int(hw / 3), down]] as const) p.line(x1, y1, x2, y2, c.warning, 4, 200 / 255)
  })
}

/** Where it goes through the air: down by the angle of attack, right by the sideslip. */
function flightPath(p: Legacy): void {
  const { ctx, l, d } = p, x = d.ssa * l.ppd, y = d.aoa * l.ppd, far = int(l.hw / 20), near = int(l.hw / 40)
  p.at(int(l.W / 2), int(l.H / 2), 0, () => {
    ctx.strokeStyle = c.warning
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(int(x - near) + far / 2, int(y - near) + far / 2, far / 2, 0, 2 * Math.PI)
    ctx.stroke()
    p.line(x - far, y, x - near, y, c.warning)
    p.line(x + far, y, x + near, y, c.warning)
    p.line(x, y - far, x, y - near, c.warning)
  })
}

function headingBar(p: Legacy, targetColor: string): void {
  const { l, d, text } = p, { W, f, heading: h } = l, space = W / 120, top = int(f / 5)
  p.rect(0, 0, W, h, plate())
  p.line(0, h, W, h, c.ink)
  const course = courseMark(d.heading, d.groundcourse)
  if (course !== undefined) p.line(space * course, h, space * course, 0, c.ink, 6)
  for (const m of headingMarks(d.heading)) {
    p.line(space * m.at, h - 5, space * m.at, h - 10)
    if (m.label) text.draw(m.label, m.named ? f : f - 2, p.color, space * m.at, top, true)
  }
  p.rect(int(W / 2) - (f * 3) / 2, 0, f * 3, h, plate())
  const to = onBar(d.targetHeading, d.heading), x = to.past < 0 ? 3 : to.past > 0 ? W - 3 : 2 + space * to.at
  p.line(x, h, x, 0, targetColor, 6)
  const home = onBar(d.azToMav + 180, d.heading)
  if (d.distToHome > 0 && !home.past) text.draw('H', f, c.good, 5 + space * home.at, top, true)
  text.draw(String(int(d.heading % 360)).padStart(3), f, p.color, int(W / 2), top, true)
}

/** The cross-track error, a line each 20 m, and the rate of turn under it. */
function track(p: Legacy): void {
  const { l, d } = p, x = int(l.W / 10), space = l.W / 30, top = l.heading + 10, bottom = l.heading + int(l.H / 10) + 5
  const error = clamp(d.xtrackError, 40), at = x + (error / 20) * space
  p.line(at, top, at, bottom, c.good, 2, Math.abs(error) === 40 ? 128 / 255 : 1)
  p.line(x, top, x, bottom)
  for (const n of [-2, -1, 1, 2]) p.line(x + n * space, top + 10, x + n * space, bottom - 10)
  const y = bottom + 10
  for (const n of [-2, 0, 2]) p.line(x + (n - 0.5) * space, y, x + (n + 0.5) * space, y, p.color, 4)
  const turn = clamp(d.turnRate, 6), t = x + (turn / 12) * 4 * space, alpha = Math.abs(turn) === 6 ? 128 / 255 : 1
  p.line(t - space / 2, y + 3, t + space / 2, y + 3, c.good, 4, alpha)
  p.line(t, y + 3, t, y + 10, c.good, 4, alpha)
}

/** A tape's box, its marks each 5 and the target's line, 26 units from end to end. `side`: 1 the left one. */
function tape(p: Legacy, side: 1 | -1, value: number, start: number, aim: number, isAim: (a: number) => boolean, plate: string, label: (a: number, y: number) => void, ground = false): void {
  const { ctx, l } = p, { w, h, top, bottom } = l.tape, left = side > 0 ? 0 : l.tape.right, inner = side > 0 ? w : left, space = h / 26
  ctx.strokeStyle = p.color
  ctx.lineWidth = 2
  ctx.strokeRect(left, top, w, h)
  p.rect(left, top, w, h, plate)
  // held at the end it is past
  if (start > aim) p.line(left, bottom, left + w, bottom, c.good, 6, 128 / 255)
  if (value + 13 < aim) p.line(left, bottom - space * 26, left + w, bottom - space * 26, c.good, 6, 128 / 255)
  for (let a = start; a <= (side > 0 ? int(value + 13) : value + 13); a++) {
    const y = bottom - space * (a - start)
    if (aim !== 0 && isAim(a)) p.line(left, y, left + w, y, c.good, 6)
    if (ground && a === 0) p.rect(left, y, w, bottom - y, c.ground)
    if (a % 5) continue
    p.line(inner, y, inner - side * int(w / 5), y)
    label(a, y)
  }
}
/** The bar for how fast a tape changes, on its inner side, in a slanted box with a mark each unit. */
function rateBar(p: Legacy, side: 1 | -1, value: number, shown: boolean): void {
  const { w, h, top, bottom, right, wedge } = p.l.tape, x = side > 0 ? w : right, out = x + side * wedge, middle = top + int(h / 2)
  const { to, peak } = rate(value, h, wedge)
  if (shown) p.shape([[x, middle], [out, middle], [out, middle + to + peak], [x, middle + to]], { fill: c.home })
  p.shape([[x, top], [out, top + wedge], [out, bottom - wedge], [x, bottom]], { stroke: p.color })
  for (let a = 1; a < 12; a++) p.line(out, top + (a / 12) * h, x + side * int(w / 8), top + (a / 12) * h)
}

function speedTape(p: Legacy, shows: (part: HudPart) => boolean): void {
  const { l, d, text } = p, { f } = l, { w, notch, tip, arrow } = l.tape, low = d.lowAirspeed && d.armed, y = int(l.H / 2)
  const speed = d.airspeed || d.groundspeed
  tape(p, 1, speed, int(speed - 13), d.targetSpeed, (a) => a === int(d.targetSpeed), low ? c.lowPlate : plate(),
    (a, at) => { text.draw(String(a).padStart(5), f, p.color, w - int(w / 5) - f * 2.25, at - f / 1.5) })
  const more = arrow + int(f * 1.25), box = (foot: number): Point[] => [[0, y - arrow], [w - notch, y - arrow], [w - tip, y], [w - notch, y + foot], [0, y + foot]]
  p.shape(box(arrow), { fill: c.ink, stroke: c.ink })
  p.shape(box(more), { fill: dark(), stroke: c.ink })
  const own = low ? c.warning : c.mark, at = notch / 3
  text.draw(`A:${speed.toFixed(0)}${d.speedUnit}`, f * 0.75, own, at, y - f * 0.4 - 2)
  text.draw(`G:${d.groundspeed.toFixed(0)}${d.speedUnit}`, f * 0.75, own, at, y + arrow + f * 0.125)
  rateBar(p, 1, d.accelAir, d.armed)

  const size = f * 0.85
  let below = l.tape.bottom + f / 2
  if (shows('wp')) {
    const to = target(d)
    readout(p, to.label, to.distance > 0 ? d.targetBearing : undefined, to.text, f / 2, below, size)
    below += size * 1.5
  }
  // the arrow goes where the wind does: up is a tailwind
  if (shows('wind')) readout(p, 'Wind', d.windSpeed < 0.05 ? undefined : d.windDir + 180, `${d.windSpeed.toFixed(1)}${d.speedUnit}`, f / 2, below, size)
}

function altitudeTape(p: Legacy): void {
  const { l, d, text } = p, { f } = l, { w, right, notch, tip, arrow } = l.tape, y = int(l.H / 2)
  tape(p, -1, d.alt, int(d.alt) - 13, d.targetAlt, (a) => a === Math.round(d.targetAlt), plate(),
    (a, at) => { text.draw(String(a), f, p.color, right + int(w / 5) * 1.75, at - f / 1.5) }, d.homeAlt !== 0)
  rateBar(p, -1, d.climb * d.speedPerMeter, true)
  p.shape([[l.W, y - arrow], [right + notch, y - arrow], [right + tip, y], [right + notch, y + arrow], [l.W, y + arrow]], { fill: c.ink, stroke: c.ink })
  text.draw(`${int(d.alt)}${d.altUnit}`, f * 0.75, c.mark, right + notch * 1.25, y - f * 0.4 - 2)
}

/** A label, an arrow for a bearing as seen from the nose, and a value. TP DrawArrowReadout */
function readout(p: Legacy, label: string, bearing: number | undefined, value: string, x: number, y: number, size: number): void {
  const { text, ctx } = p, gap = size * 0.35, s = size * 0.9
  text.draw(label, size, p.color, x, y)
  const end = x + text.width(label, size)
  if (bearing === undefined) return text.draw(value, size, p.color, end + gap, y)
  p.at(end + gap + s / 2, y + size * 0.65, bearing - p.d.heading, () => {
    const width = Math.max(2, size / 9)
    ctx.lineCap = 'round'
    for (const [color, w] of [[token('hud.outline'), width + 2], [c.mark, width]] as const) for (const [fx, fy] of [[0, s / 2], [-s * 0.32, -s * 0.12], [s * 0.32, -s * 0.12]] as const) p.line(fx, fy, 0, -s / 2, color, w)
  })
  text.draw(value, size, p.color, end + 2 * gap + s, y)
}

/** The link's bars and quality over the altitude tape, crossed out at none. */
function signal(p: Legacy): void {
  const { l, d } = p, { f } = l, q = Number.isFinite(d.linkQuality) ? d.linkQuality : 0, x = l.tape.right + f * 0.2, y = l.tape.top - f * 0.3
  for (const [i, past] of [20, 50, 80].entries()) p.line(x + i * f * 0.35, y, x + i * f * 0.35, y - f * [0.4, 0.7, 1][i]!, q > past ? c.good : c.warning, f * 0.2)
  p.text.draw(`${q.toFixed(0)}%`, f - 2, p.color, x + f * 1.25, y - f)
  if (q !== 0) return
  p.line(x, y - f, x + f * 0.7, y - f * 0.3, c.warning)
  p.line(x, y - f * 0.3, x + f * 0.7, y - f, c.warning)
}

/** The angle of attack, from none at the foot to the critical one at the top. */
function attack(p: Legacy): void {
  const { l, d } = p, x = int((l.W * 6) / 7) - int(l.tape.w / 8), y = l.hh + int(l.hh / 10) - l.tape.wedge, w = int(l.W / 50), h = int(l.H / 5)
  p.rect(x, y, w, h * 0.15, c.warning)
  p.rect(x, y + h * 0.15, w, h * 0.25, c.notice)
  p.rect(x, y + h * 0.4, w, h * 0.6, c.good)
  p.ctx.strokeStyle = p.color
  p.ctx.lineWidth = 2
  p.ctx.strokeRect(x, y, w, h)
  const at = y + h * (1 - Math.max(0, Math.min(1, d.aoa / (d.critAoa || 25)))), left = x - w * 0.75
  p.shape([[left + w, at], [left, at - w / 2], [left, at + w / 2]], { fill: c.ink, stroke: p.color })
}

function batteries(p: Legacy): void {
  const { l, d, text } = p, { f } = l, { w, h } = l.battery, color = d.batteryLevel === 'critical' ? c.warning : d.batteryLevel === 'low' ? c.caution : p.color
  let x = 3
  for (const [i, b] of (d.batteries.length ? d.batteries : [{ voltage: 0, current: 0, remaining: 0, cells: undefined }]).entries()) {
    // Battery Cell Voltage: TP leaves it out of its HUD with pictures, where its menu then does nothing
    const rows = [b.cells ? `Cell ${(b.voltage / b.cells).toFixed(2)}v` : `${b.voltage.toFixed(2)}v`, `${b.current.toFixed(1)}A`, `${b.remaining}%`]
    p.image(i === 0 && d.batteryLevel !== 'ok' ? (d.batteryLevel === 'critical' ? 'batt_red' : 'batt_yellow') : batteryIcon(b.remaining), int(x), l.H - h, w, h)
    const left = x + w + 3
    for (const [n, row] of rows.entries()) text.draw(row, f, color, left, l.H - 6 - f * (3 - n))
    x = left + Math.max(...rows.map((r) => text.width(r, f))) + int(l.W / 64)
  }
}

/** Over the middle, and the message under it. */
function words(p: Legacy, now: number): void {
  const { l, d, text } = p, { f, hh } = l
  p.at(int(l.W / 2), int(l.H / 2), 0, () => {
    if (!d.armed) text.draw('DISARMED', f + 10, c.warning, 0, -int(hh / 3), true)
    else if (d.armedAt !== undefined && now < d.armedAt + 8000) text.draw('ARMED', f + 20, c.warning, 0, -int(hh / 3), true)
    if (d.safety) text.draw('SAFE', f + 10, c.warning, 0, -int(hh / 2), true)
    if (d.failsafe) text.draw('FAILSAFE', f + 20, c.warning, 0, -int(hh / 5), true)
    if (d.message) text.draw(d.message, f * 1.25, d.severity <= 3 ? c.warning : d.severity === 4 ? c.notice : p.color, 0, int(hh / 3), true)
  })
}

/** The vibration's and the EKF's pictures, left of the GPS', and whether a disarmed vehicle is ready to arm. */
function marks(p: Legacy, o: HudOptions, shows: (part: HudPart) => boolean): void {
  const { l, d, text } = p, { f } = l, { w, h, y } = l.icon
  let n = (shows('gps') ? (d.gps2 > 0 ? 2 : 1) : 0) + 1
  for (const [id, name] of [['vibe', vibeIcon(d.vibe)], ['ekf', ekfIcon(d.ekf)]] as const) {
    if (!shows(id)) continue
    const x = slot(l, n++), own = o.icons?.[id]
    if (own) text.draw(own.text, Math.min(f, (f * w) / Math.max(1, text.width(own.text, f))), own.color, x + w / 2, y, true)
    else p.image(name, x, y, w, h)
    p.zones.push({ id, x, y, w, h })
  }
  // TP shows it at 90 exactly, though it says more
  if (d.load >= 90) text.draw('CPU > 90%', f - 2, c.warning, shows('vibe') ? slot(l, (shows('gps') ? (d.gps2 > 0 ? 2 : 1) : 0) + 1) + w : l.W - 3 - w, y - f * 2, true)
  if (d.armed || !shows('prearm')) return
  const words = d.prearmOk ? 'Ready to Arm' : 'Not Ready to Arm', wide = text.width(words, f)
  text.draw(words, f, d.prearmOk ? p.color : c.warning, int(l.W / 2), l.H - f * 4, true)
  p.zones.push({ id: 'prearm', x: int(l.W / 2) - wide / 2, y: l.H - f * 4, w: wide, h: f * 1.2 })
}

function mode(p: Legacy): void {
  const { l, d } = p, { f, H } = l, x = int(l.W / 2), half = (d.mode.length * f * 0.35) / 2, h = f * 2
  p.shape([[x - half - h, H], [x - half - h / 2, H - h], [x + half + h / 2, H - h], [x + half + h, H]], { fill: plate(), stroke: p.color })
  p.text.draw(d.mode, f, p.color, x, H - f * 1.5, true)
}
