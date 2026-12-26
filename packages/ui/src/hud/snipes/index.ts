import type { HudData, HudOptions } from '../data.ts'
import { GRID_STEPS, angleDiff, groundGrid } from '../geometry.ts'
import { token } from '../../theme/tokens.ts'
import type { Zone } from '../look.ts'
import { TAPE, BAND, HEADING_PX, distance, geometry, headingX, indicators, ladderBars, tapeMarks, tapeScale, wpLabel, type HudGeometry, type Level } from './geometry.ts'

const c = {
  get text() { return token('hud.snipes.text') },
  get magenta() { return token('hud.snipes.magenta') },
  get cyan() { return token('hud.snipes.target') },
  get red() { return token('hud.snipes.warning') },
  get yellow() { return token('hud.snipes.caution') },
  get good() { return token('hud.snipes.good') },
  get label() { return token('hud.snipes.label') },
  get stripLabel() { return token('hud.snipes.stripLabel') },
  get off() { return token('hud.snipes.off') },
  get accel() { return token('hud.snipes.accel') },
  get ink() { return token('hud.snipes.ink') },
  get casing() { return token('hud.snipes.casing') },
  get lineCasing() { return token('hud.snipes.lineCasing') },
  get band() { return token('hud.snipes.band') },
  get tape() { return token('hud.snipes.tape') },
  get tapeLow() { return token('hud.snipes.tapeLow') },
  get tapeEdge() { return token('hud.snipes.tapeEdge') },
  get ground() { return token('hud.snipes.ground') },
  get held() { return token('hud.snipes.held') },
  get strip() { return token('hud.snipes.strip') },
  get stripEdge() { return token('hud.snipes.stripEdge') },
  get message() { return token('hud.snipes.message') },
  get messageText() { return token('hud.snipes.messageText') },
  get zone() { return token('hud.snipes.zone') },
}
const levels: Record<Level, () => string> = { good: () => c.good, plain: () => c.text, caution: () => c.yellow, bad: () => c.red, off: () => c.off }
const family = '"Open Sans", system-ui, sans-serif'
const compass = ['N', '', '', '', '', '', '', '', '', 'E', '', '', '', '', '', '', '', '', 'S', '', '', '', '', '', '', '', '', 'W']
const rad = Math.PI / 180
/** how large the wings in the middle are, to the mocks' */
const WINGS = 0.75

interface TextOptions { size: number; weight?: number; fill?: string; align?: CanvasTextAlign; casing?: boolean; spacing?: number }

/** Draws one frame of Snipes. The canvas is already sized; `dpr` is its pixels per CSS pixel. The marks that are pressed come back: the EKF's, the vibration's, each GPS and the pre-arm text. */
export function drawSnipes(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] {
  const g = geometry(width, height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.scale(g.scale, g.scale)
  ctx.save()
  // TP HUD.cs 2293: with no vehicle's data coming, what it draws in white or the HUD's color is light gray
  const p = new Painter(ctx, g, d.lost ? token('hud.lost') : o.color, d.lost === true)
  const bad = Number.isNaN(d.roll) || Number.isNaN(d.pitch) || Number.isNaN(d.heading)
  const v = bad ? { ...d, roll: 0, pitch: 0, heading: 0 } : d

  if (o.background === 'horizon') horizon(p, v, o)
  if (!o.hide.has('attitude')) attitude(p, v)
  if (!o.hide.has('aoa')) angles(p, v)
  if (!o.hide.has('heading')) headingScale(p, v)
  if (!o.hide.has('speed')) speedTape(p, v)
  if (!o.hide.has('altitude')) {
    altitudeTape(p, v)
    climbScale(p, v)
  }
  // where what is in the middle at the foot of the picture begins: the strip, or the cross-track's scale and the ball over it
  let foot = g.strip
  if (d.connected) {
    // under the warnings in the middle, where there is room left under them
    const clear = warningsEnd(g, v, o, now) + 2
    if (!o.hide.has('xtrack')) foot = Math.min(foot, crossTrack(p, v, clear) ?? foot)
    if (!o.hide.has('attitude')) foot = Math.min(foot, slipBall(p, v, clear) ?? foot)
    if (!o.hide.has('link')) load(p, v)
    items(p, v)
  }
  const zones = strip(p, v, o)
  const prearm = warnings(p, v, o, now, foot)
  if (bad) p.text(`NaN Error ${new Date(now).toLocaleTimeString()}`, g.cx, g.cy - 30, { size: 14, weight: 700, fill: c.red, align: 'center', casing: true })
  ctx.restore()
  return [...zones, ...prearm].map((z) => ({ id: z.id, x: z.x * g.scale, y: z.y * g.scale, w: z.w * g.scale, h: z.h * g.scale }))
}

class Painter {
  readonly ctx: CanvasRenderingContext2D
  readonly g: HudGeometry
  readonly color: string
  readonly #gray: boolean
  constructor(ctx: CanvasRenderingContext2D, g: HudGeometry, color: string, gray = false) {
    this.ctx = ctx
    this.g = g
    this.color = color
    this.#gray = gray
  }
  /** white as TP's white brush and pen: light gray while the link is lost */
  white(color: string): string {
    return this.#gray && (color === c.text || /^(#fff|#ffffff|white)$/i.test(color)) ? token('hud.lost') : color
  }
  text(s: string, x: number, y: number, { size, weight = 600, fill: given = this.color, align = 'left', casing, spacing = 0 }: TextOptions): number {
    const fill = this.white(given)
    const { ctx } = this
    ctx.font = `${weight} ${size}px ${family}`
    ctx.letterSpacing = `${spacing}px`
    ctx.textAlign = align
    if (casing) {
      ctx.lineJoin = 'round'
      ctx.lineWidth = 2.6
      ctx.strokeStyle = c.casing
      ctx.strokeText(s, x, y)
    }
    ctx.fillStyle = fill
    ctx.fillText(s, x, y)
    return ctx.measureText(s).width
  }
  /** A small gray caption then its value, on one line. Returns where it ends. */
  labeled(label: string, value: string, x: number, y: number, fill: string): number {
    x += this.text(`${label} `, x, y, { size: 9.5, weight: 700, fill: c.stripLabel, spacing: 0.6 })
    return x + this.text(value, x, y, { size: 12.5, weight: 700, fill })
  }
  /** White lines with a dark casing, readable over sky, ground or video. */
  lines(build: (path: Path2D) => void, color = this.color, width = 1.5): void {
    const path = new Path2D()
    build(path)
    const { ctx } = this
    ctx.lineJoin = 'miter'
    ctx.strokeStyle = c.lineCasing
    ctx.lineWidth = width + 2
    ctx.stroke(path)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke(path)
  }
  shape(d: string, fill: string, stroke: string, width: number, x = 0, y = 0): void {
    const { ctx } = this
    ctx.save()
    ctx.translate(x, y)
    const path = new Path2D(d)
    ctx.fillStyle = fill
    ctx.fill(path)
    ctx.strokeStyle = stroke
    ctx.lineWidth = width
    ctx.lineJoin = 'miter'
    ctx.stroke(path)
    ctx.restore()
  }
  rect(x: number, y: number, w: number, h: number, fill: string): void {
    this.ctx.fillStyle = fill
    this.ctx.fillRect(x, y, w, h)
  }
  line(x1: number, y1: number, x2: number, y2: number, color = this.color, width = 1.5): void {
    const { ctx } = this
    ctx.strokeStyle = this.white(color)
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  /** Draws turned by `deg` about the center. */
  turned(deg: number, draw: () => void): void {
    const { ctx, g } = this
    ctx.save()
    ctx.translate(g.cx, g.cy)
    ctx.rotate(deg * rad)
    draw()
    ctx.restore()
  }
}

const line = (path: Path2D, x1: number, y1: number, x2: number, y2: number) => {
  path.moveTo(x1, y1)
  path.lineTo(x2, y2)
}

function horizon(p: Painter, d: HudData, { sky, ground, mesh }: HudOptions) {
  const { ctx, g } = p
  // turned with the roll, the corners can be half the diagonal away in any direction; the center is above the middle
  const reach = Math.hypot(g.W, g.H)
  p.turned(-d.roll, () => {
    const y = Math.max(-reach, Math.min(reach, d.pitch * g.ppd))
    const fill = (from: number, to: number, gradFrom: number, gradTo: number, [a, b]: readonly [string, string]) => {
      const grad = ctx.createLinearGradient(0, gradFrom, 0, gradTo)
      grad.addColorStop(0, a)
      grad.addColorStop(1, b)
      ctx.fillStyle = grad
      ctx.fillRect(-reach, from, reach * 2, to - from)
    }
    fill(-reach - 1, y, y - Math.max(956, reach), y, sky)
    fill(y, reach + 1, y, y + Math.max(800, reach), ground)
    // its grid is there before home is set too: from the nearest whole degrees until then
    if (mesh !== false) grid(p, d.around ? { ...d, ...d.around } : d)
    p.lines((path) => line(path, -reach, y, reach, y))
  })
}

/** The grid on the ground, in the HUD's color. TP HudPainter.cs DrawGroundGrid */
function grid({ ctx, g, color }: Painter, d: HudData) {
  const paths: (Path2D | undefined)[] = []
  const { odd } = groundGrid(g, d, (step) => (paths[step] ??= new Path2D()))
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  paths.forEach((path, i) => {
    if (!path) return
    const step = i % (GRID_STEPS + 1)
    ctx.globalAlpha = 0.3 * (step === GRID_STEPS ? 1 : (step + 0.5) / GRID_STEPS) * (i > GRID_STEPS ? odd : 1)
    ctx.stroke(path)
  })
  ctx.restore()
}

function attitude(p: Painter, d: HudData) {
  const { ctx, g } = p
  const s = g.ppd / 6
  ctx.save()
  ctx.beginPath()
  ctx.rect(g.ladder.x, g.ladder.y, g.ladder.w, g.ladder.h)
  ctx.clip()
  p.turned(-d.roll, () => {
    const bars = ladderBars(g, d.pitch)
    p.lines((path) => {
      for (const { deg, y } of bars) {
        const half = (deg % 10 === 0 ? 46 : deg % 5 === 0 ? 24 : 10) * s
        if (deg % 10 === 0) {
          const tick = deg > 0 ? 6 : -6
          path.moveTo(-half, y + tick)
          path.lineTo(-half, y)
          path.lineTo(half, y)
          path.lineTo(half, y + tick)
        } else line(path, -half, y, half, y)
      }
    })
    for (const { deg, y } of bars) {
      if (deg % 10) continue
      const n = String(Math.abs(deg))
      p.text(n, -46 * s - 7, y + 4.5, { size: 12, align: 'right', casing: true })
      p.text(n, 46 * s + 7, y + 4.5, { size: 12, align: 'left', casing: true })
    }
  })
  ctx.restore()

  const { cx, cy, R } = g
  p.lines((path) => {
    path.arc(cx, cy, R, -150 * rad, -30 * rad)
    for (const a of [10, 20, 30, 45, 60]) {
      const len = a % 30 === 0 ? 12 : 7
      for (const side of [-a, a]) {
        const sin = Math.sin(side * rad), cos = Math.cos(side * rad)
        line(path, cx + R * sin, cy - R * cos, cx + (R + len) * sin, cy - (R + len) * cos)
      }
    }
  })
  p.shape('M 0 -1.5 l -6.5 -11 h 13 z', p.color, c.casing, 1, cx, cy - R)
  // past 45 degrees of bank TP thickens its pointer; here it turns red too
  const steep = Math.abs(d.roll) > 45
  p.turned(-d.roll, () => {
    p.lines((path) => {
      path.moveTo(0, -R + 2)
      path.lineTo(7, -R + 14)
      path.lineTo(-7, -R + 14)
      path.closePath()
      path.rect(-9, -R + 17, 18, 4)
    }, steep ? c.red : p.color, steep ? 3 : 1.5)
  })
  // the wings, three quarters of the mocks' and larger with the ladder, their outline as thin as it was
  const k = g.mid * WINGS
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(k, k)
  for (const wing of ['M -96 -3.5 h 58 v 16 h -7 v -9 h -51 z', 'M 96 -3.5 h -58 v 16 h 7 v -9 h 51 z', 'M -3.5 -3.5 h 7 v 7 h -7 z']) p.shape(wing, c.ink, c.text, 1.5 / k)
  ctx.restore()
}

/** The flight path marker and the angle-of-attack gauge, for vehicles that measure it. */
function angles(p: Painter, d: HudData) {
  if (!d.connected || (d.aoa === 0 && d.ssa === 0)) return
  const { g } = p
  const x = g.cx + d.ssa * g.ppd, y = g.cy + d.aoa * g.ppd
  p.lines((path) => {
    path.arc(x, y, 6, 0, Math.PI * 2)
    line(path, x - 14, y, x - 6, y)
    line(path, x + 6, y, x + 14, y)
    line(path, x, y - 13, x, y - 6)
  }, c.good)

  const left = g.tape.right - 34, h = Math.min(90, g.tape.height * 0.4), top = g.cy - h / 2
  p.text('AOA', left + 4, top - 5, { size: 9.5, weight: 700, fill: c.label, align: 'center', casing: true, spacing: 0.6 })
  p.rect(left, top, 8, h * 0.15, c.red)
  p.rect(left, top + h * 0.15, 8, h * 0.25, c.yellow)
  p.rect(left, top + h * 0.4, 8, h * 0.6, c.good)
  p.ctx.strokeStyle = c.ink
  p.ctx.lineWidth = 1
  p.ctx.strokeRect(left - 0.5, top - 0.5, 9, h + 1)
  const ratio = Math.max(0, Math.min(1, d.aoa / (d.critAoa || 25)))
  p.shape('M 0 0 l -9 -5 v 10 z', c.ink, c.text, 1.5, left - 1, top + h * (1 - ratio))
}

function headingScale(p: Painter, d: HudData) {
  const { ctx, g } = p
  // between the tapes, and nothing of it over them
  const left = g.tape.left + g.tape.width, right = g.tape.right
  p.rect(left, 0, right - left, BAND, c.band)
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, 0, right - left, BAND + 24)
  ctx.clip()
  const half = (right - left) / 2 / HEADING_PX
  for (let i = Math.ceil((d.heading - half) / 5); i * 5 <= d.heading + half; i++) {
    const x = g.cx + (i * 5 - d.heading) * HEADING_PX
    if (Math.abs(x - g.cx) < 36) continue
    const ten = i % 2 === 0
    p.line(x, ten ? 18 : 22, x, BAND)
    if (!ten) continue
    const deg = ((i * 5) % 360 + 360) % 360
    if (x > left + 14 && x < right - 14) p.text(compass[deg / 10] || String(deg), x, 14, { size: 12, align: 'center' })
  }
  if (d.connected) marks()
  ctx.restore()
  box()

  function marks() {
    // the track over the ground, which TP marks with a thick line across the scale
    const track = headingX(g, d.groundcourse, d.heading)
    if (!track.off && d.groundspeed > 0) p.shape('M 0 0 l 4.5 6 h -9 z', p.color, c.ink, 1, track.x, BAND - 6)
    if (d.distToHome > 0) {
      const home = headingX(g, d.azToMav + 180, d.heading)
      if (!home.off) {
        p.shape('M 0 0 l 7 5 v 11 h -14 v -11 z', c.ink, c.text, 1.5, home.x, BAND)
        p.text('H', home.x, BAND + 13.5, { size: 10, weight: 800, align: 'center', fill: c.text })
      }
    }
    p.shape('M 0 -6 l 6 6 -6 6 -6 -6 z', c.magenta, c.ink, 1, headingX(g, d.targetHeading, d.heading).x, BAND)
  }

  function box() {
    p.shape('M -29 0 h 58 v 27 h -23 l -6 6 -6 -6 h -23 z', c.ink, c.text, 1.5, g.cx, 0)
    p.text(`${Math.trunc(((d.heading % 360) + 360) % 360)}°`, g.cx, 19, { size: 16, weight: 700, align: 'center', fill: c.text })
  }
}

/** The digits in a tape's window get smaller so that they fit. */
const digits = (s: string) => (s.length <= 3 ? 22 : s.length === 4 ? 20 : 16.5)
/** the windows the two tapes' readings are in, each with its point at the tape's scale */
const WINDOW = TAPE - 10
const speedWindow = `M -1 -15 h ${WINDOW} v 9 l 9 6 -9 6 v 9 h ${-WINDOW} z`, altWindow = `M ${TAPE + 1} -15 h ${-WINDOW} v 9 l -9 6 9 6 v 9 h ${WINDOW} z`
/** A box at an end of a tape, over it or under it. */
function corner(p: Painter, side: 'left' | 'right', end: 'top' | 'bottom'): { x: number; y: number; w: number; h: number } {
  const { g } = p
  // the right one over the altitude's tape and the scale of the climb beside it
  const box = { x: g.tape[side], y: end === 'top' ? 0 : g.strip, w: g.tape.width + (side === 'right' ? g.climb.width : 0), h: end === 'top' ? BAND : g.H - g.strip }
  p.rect(box.x, box.y, box.w, box.h, c.ink)
  p.ctx.strokeStyle = c.tapeEdge
  p.ctx.lineWidth = 1
  p.ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1)
  return box
}

function tape(p: Painter, side: 'left' | 'right', value: number, unit: string, fill = c.tape) {
  const { g } = p
  const { top, height, width } = g.tape
  const x = g.tape[side], edge = side === 'left' ? x + width : x, dir = side === 'left' ? -1 : 1
  const scale = tapeScale(unit)
  p.rect(x, top, width, height, fill)
  p.line(edge, top, edge, top + height, c.tapeEdge)
  for (const m of tapeMarks(value, scale, height)) {
    if (side === 'left' && m.value < 0) continue
    p.line(edge, g.cy + m.dy, edge + dir * (m.major ? 11 : 6), g.cy + m.dy)
    if (m.major && Math.abs(m.dy) > 24) p.text(String(m.value), edge + dir * 16, g.cy + m.dy + 5, { size: 14, align: side === 'left' ? 'right' : 'left' })
  }
  return { edge, scale }
}
/** What a tape is of, in the box over it. */
function caption(p: Painter, side: 'left' | 'right', text: string) {
  const box = corner(p, side, 'top')
  p.text(text.toUpperCase(), box.x + box.w / 2, box.y + 17, { size: 9.5, weight: 700, fill: c.label, align: 'center', spacing: 0.6 })
}

/** y of a target on a tape, held at the ends. */
const bugY = (g: HudGeometry, target: number, value: number, px: number) =>
  Math.max(g.tape.top, Math.min(g.tape.top + g.tape.height, g.cy + (value - target) * px))

/** The bar beside a tape: how fast the value is changing. It is full at 6 units. */
function trend(p: Painter, x: number, rate: number, color: string) {
  const { g } = p
  const length = (Math.max(-6, Math.min(6, rate)) / 12) * g.tape.height
  if (Math.abs(length) < 1) return
  p.rect(x - 0.5, Math.min(g.cy, g.cy - length) - 0.5, 5, Math.abs(length) + 1, c.band)
  p.rect(x, Math.min(g.cy, g.cy - length), 4, Math.abs(length), color)
}

function speedTape(p: Painter, d: HudData) {
  const { ctx, g } = p
  const low = d.lowAirspeed && d.armed
  // as TP: the ground speed when there is no airspeed, and the caption says which
  const air = d.airspeed !== 0
  const speed = air ? d.airspeed : d.groundspeed
  const { edge, scale } = tape(p, 'left', speed, d.speedUnit, low ? c.tapeLow : undefined)
  const bottom = g.tape.top + g.tape.height
  if (d.minSpeed && d.armed) {
    const y = Math.max(g.tape.top, g.cy + (speed - d.minSpeed) * scale.px)
    if (y < bottom) p.rect(edge - 4, y, 4, bottom - y, c.red)
  }
  trend(p, edge + 3, d.accelAir, c.accel)
  if (d.targetSpeed !== 0) p.shape('M 1 -8 h 8 v 5 l -5 3 5 3 v 5 h -8 z', c.cyan, c.ink, 1, edge, bugY(g, d.targetSpeed, speed, scale.px))
  p.shape(speedWindow, c.ink, low ? c.red : c.text, 1.5, g.tape.left, g.cy)
  const s = speed.toFixed(0)
  p.text(s, g.tape.left + WINDOW / 2, g.cy + 7.5, { size: digits(s), weight: 700, align: 'center', fill: low ? c.red : c.text })
  // over it what it is of, under it the speed over the ground
  caption(p, 'left', `${air || !d.connected ? 'IAS' : 'GS'} ${d.speedUnit}`)
  const under = corner(p, 'left', 'bottom')
  if (d.connected) readout(ctx, p, under.x + under.w / 2, under.y + under.h / 2 + 5.5, 'GS ', d.groundspeed.toFixed(0), d.lowGroundspeed ? c.red : c.text, 16)
}

function altitudeTape(p: Painter, d: HudData) {
  const { ctx, g } = p
  const { edge, scale } = tape(p, 'right', d.alt, d.altUnit)
  const bottom = g.tape.top + g.tape.height
  // the ground: 0 is home's height, and shows only once home is set
  const groundY = Math.max(g.tape.top, g.cy + d.alt * scale.px)
  if (d.homeAlt !== 0 && groundY < bottom) p.rect(edge + 1, groundY, g.tape.width - 1, bottom - groundY, c.ground)
  if (d.targetAlt !== 0) p.shape('M -1 -8 h -8 v 5 l 5 3 -5 3 v 5 h 8 z', c.cyan, c.ink, 1, edge, bugY(g, d.targetAlt, d.alt, scale.px))
  p.shape(altWindow, c.ink, c.text, 1.5, edge, g.cy)
  const s = String(Math.trunc(d.alt) || 0)
  p.text(s, edge + TAPE + 1 - WINDOW / 2, g.cy + 7.5, { size: digits(s), weight: 700, align: 'center', fill: c.text })
  // over it the height that is flown to, in the color of its mark on the tape, or what the tape is of; under it the climb
  if (d.connected && d.targetAlt !== 0) {
    const over = corner(p, 'right', 'top')
    readout(ctx, p, over.x + over.w / 2, over.y + 18.5, '', `${Math.round(d.targetAlt)} ${d.altUnit}`, c.cyan, 14)
  } else caption(p, 'right', `ALT ${d.altUnit}`)
  const under = corner(p, 'right', 'bottom')
  const vs = Math.abs(d.verticalSpeed) < 10 && d.altUnit === 'm' ? d.verticalSpeed.toFixed(1) : d.verticalSpeed.toFixed(0)
  if (d.connected) readout(ctx, p, under.x + under.w / 2, under.y + under.h / 2 + 5.5, 'VS ', (Number(vs) >= 0 ? '+' : '') + vs.replace(/^-(0(\.0)?)$/, '$1'), c.text, 16)
}

/** "GS 51", centered as a whole. */
/** A name and its value, about x. */
function readout(ctx: CanvasRenderingContext2D, p: Painter, x: number, y: number, label: string, value: string, fill: string, size = 12.5) {
  ctx.letterSpacing = '0.6px'
  ctx.font = `700 9.5px ${family}`
  const a = ctx.measureText(label).width
  ctx.letterSpacing = '0px'
  ctx.font = `700 ${size}px ${family}`
  const left = x - (a + ctx.measureText(value).width) / 2
  p.text(label, left, y, { size: 9.5, weight: 700, fill: c.label, casing: true, spacing: 0.6 })
  p.text(value, left + a, y, { size, weight: 700, fill, casing: true })
}

/**
 * Cross-track error (a mark each 20) and, under it, the rate of turn: in the middle at the foot of the picture, where a flight
 * display has how far off the course it is, just over the ball, on a ground of its own with round corners. Not where the
 * warnings are: `clear` is where they end. Its top comes back, where it is drawn.
 */
function crossTrack(p: Painter, d: HudData, clear: number): number | undefined {
  const { ctx, g } = p
  // twice as wide as the mocks' where the tapes leave it the room
  const cx = g.cx, y = g.strip - 50, step = Math.max(13, Math.min(26, (g.tape.right - g.tape.left - g.tape.width - 40) / 6))
  if (y - 13 < clear) return undefined
  ctx.beginPath()
  ctx.roundRect(cx - 3 * step - 6, y - 13, 6 * step + 12, 37, 8)
  ctx.fillStyle = c.zone
  ctx.fill()
  p.lines((path) => {
    for (const i of [-2, -1, 1, 2]) line(path, cx + i * step, y - 4, cx + i * step, y + 4)
    line(path, cx, y - 8, cx, y + 8)
    for (const i of [-2, 0, 2]) line(path, cx + i * step - 5, y + 14, cx + i * step + 5, y + 14)
  })
  const error = Math.max(-40, Math.min(40, d.xtrackError)), rate = Math.max(-6, Math.min(6, d.turnRate))
  const held = (full: boolean) => (full ? c.held : c.magenta)
  p.line(cx + (error / 20) * step, y - 8, cx + (error / 20) * step, y + 8, held(Math.abs(error) === 40), 3)
  p.line(cx + (rate / 6) * 2 * step - 5, y + 18, cx + (rate / 6) * 2 * step + 5, y + 18, held(Math.abs(rate) === 6), 3)
  return y - 13
}

/**
 * The ball of a turn indicator, just over the strip and under the cross-track's scale: in its cage while the turn is clean, and
 * out to the side the vehicle slips or skids to, all the way at 12 degrees. Not where the warnings are. Its top comes back.
 */
function slipBall(p: Painter, d: HudData, clear: number): number | undefined {
  const { ctx, g } = p
  const y = g.strip - 13, r = 7, reach = 30
  if (y - r - 1 < clear) return undefined
  const x = g.cx + Math.max(-1, Math.min(1, d.slip / 12)) * reach
  p.lines((path) => {
    for (const side of [-1, 1]) line(path, g.cx + side * (r + 3), y - r - 1, g.cx + side * (r + 3), y + r + 1)
  })
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = c.text
  ctx.fill()
  ctx.strokeStyle = c.ink
  ctx.lineWidth = 1.5
  ctx.stroke()
  return y - r - 1
}

/**
 * How fast it climbs, on a scale of its own at the right of the altitude's tape: level in the middle, a bar from there to
 * where it is. To 6 m/s each way, or 2000 feet a minute, where it is held.
 */
function climbScale(p: Painter, d: HudData) {
  const { g } = p
  const { x, width } = g.climb, { top, height } = g.tape
  const feet = d.altUnit !== 'm'
  const full = feet ? 2000 : 6, major = feet ? 1000 : 2, minor = feet ? 500 : 1
  const px = Math.max(0, Math.min(height / 2 - 12, 110)) / full
  p.rect(x, top, width, height, c.tape)
  p.line(x, top, x, top + height, c.tapeEdge)
  for (let v = -full; v <= full; v += minor) {
    const y = g.cy - v * px, big = v % major === 0
    p.line(x, y, x + (v === 0 ? 8 : big ? 5 : 3), y)
    if (big && v !== 0) p.text(String(Math.abs(feet ? v / 1000 : v)), x + width - 2, y + 3.5, { size: 9, align: 'right' })
  }
  if (!d.connected) return
  const at = Math.max(-full, Math.min(full, d.verticalSpeed)) * px
  if (Math.abs(at) >= 1) p.rect(x + 1, Math.min(g.cy, g.cy - at), 4, Math.abs(at), c.accel)
  p.shape('M 0 0 l 7 -4.5 v 9 z', c.text, c.ink, 1, x + 1, g.cy - at)
}

/** TP has the link's bars and quality over this: here the top bar has them. */
function load(p: Painter, d: HudData) {
  if (d.load >= 90) p.text('CPU > 90%', p.g.tape.right - 8, BAND + 20, { size: 10.5, weight: 700, fill: c.red, align: 'right', casing: true })
}

function items(p: Painter, d: HudData) {
  const { g } = p
  let y = g.cy + 22
  for (const item of d.items) {
    if (y > g.strip - 8) return
    const w = p.text(item.label, g.tape.left + g.tape.width + 16, y, { size: 10.5, weight: 600, fill: c.label, casing: true })
    p.text(item.value, g.tape.left + g.tape.width + 20 + w, y, { size: 11, weight: 700, casing: true })
    y += 14
  }
}

/** An arrow pointing at a compass direction as seen from the nose: up is straight ahead. */
function arrow(p: Painter, x: number, y: number, direction: number, heading: number, color: string) {
  const { ctx } = p
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angleDiff(direction, heading) * rad)
  ctx.strokeStyle = color
  ctx.lineWidth = 1.8
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(0, 5.5)
  ctx.lineTo(0, -5.5)
  ctx.moveTo(-3.6, -1.6)
  ctx.lineTo(0, -5.5)
  ctx.lineTo(3.6, -1.6)
  ctx.stroke()
  ctx.restore()
}

function strip(p: Painter, d: HudData, o: HudOptions): Zone[] {
  const { ctx, g } = p
  // between the boxes under the tapes, which have their own ground
  const left = g.tape.left + g.tape.width
  p.rect(left, g.strip, g.tape.right - left, 44, c.strip)
  p.line(left, g.strip, g.tape.right, g.strip, c.stripEdge, 1)
  const rows = [g.strip + 18, g.strip + 35] as const

  // the right side first: it keeps its place, and the left side stops short of it
  const zones: Zone[] = []
  const from = left + 12
  const ends: [number, number] = [g.tape.right - 12, g.tape.right - 12]
  ctx.letterSpacing = '0px'
  for (const i of indicators(d, o.hide)) {
    const own = i.id === 'ekf' || i.id === 'vibe' ? o.icons?.[i.id] : undefined
    const w = p.text(own?.text ?? i.text, ends[i.row], rows[i.row], { size: 12.5, weight: 700, fill: own?.color ?? levels[i.level](), align: 'right' })
    zones.push({ id: i.id, x: ends[i.row] - w - 4, y: rows[i.row] - 13, w: w + 8, h: 17 })
    ends[i.row] -= w + 14
  }
  if (!d.connected) return zones

  const fits = (row: 0 | 1, x: number, label: string, value: string, extra = 0) => {
    ctx.font = `700 12.5px ${family}`
    return x + extra + label.length * 8 + ctx.measureText(value).width < ends[row] - 8
  }
  let x = from
  if (!o.hide.has('wp')) {
    const n = wpLabel(d.mode, d.wpno), far = distance(d.wpDist, d.distUnit)
    x = p.labeled('WP', n ? `${n} › ${far}` : far, x, rows[0], c.magenta)
    if (d.wpDist > 0 && fits(0, x, '', '', 16)) {
      arrow(p, x + 11, rows[0] - 4.5, d.targetBearing, d.heading, c.magenta)
      x += 18
    }
    x += 14
  }
  const wind = `${d.windSpeed.toFixed(d.windSpeed < 10 ? 1 : 0)} ${d.speedUnit}`
  if (!o.hide.has('wind') && fits(0, x, 'WIND ', wind)) {
    x = p.labeled('WIND', wind, x, rows[0], c.text)
    // the wind's direction is where it comes from; the arrow shows where it blows
    if (d.windSpeed >= 0.05 && fits(0, x, '', '', 16)) arrow(p, x + 11, rows[0] - 4.5, d.windDir + 180, d.heading, c.text)
  }
  if (o.hide.has('battery')) return zones
  x = from
  const fill = d.batteryLevel === 'critical' ? c.red : d.batteryLevel === 'low' ? c.yellow : c.text
  for (const [i, b] of d.batteries.entries()) {
    const volts = b.cells ? `${(b.voltage / b.cells).toFixed(2)} V/cell` : `${b.voltage.toFixed(1)} V`
    const value = `${volts}  ${b.current.toFixed(1)} A  ${b.remaining.toFixed(0)}%`
    const label = i === 0 ? 'BAT' : `BAT${i + 1}`
    if (i > 0 && !fits(1, x, label, value)) break
    x = p.labeled(label, value, x, rows[1], fill) + 14
  }
  return zones
}

/** How far down the warnings in the middle go, as `warnings` stacks them: a box is as high as its letters and 13 more. */
function warningsEnd(g: HudGeometry, d: HudData, o: HudOptions, now: number): number {
  let y = g.cy + 21
  if (d.failsafe) y += 33
  if (!d.armed) y += 27.5
  else if (d.armedAt !== undefined && now - d.armedAt < 8000) y += 33
  if (d.safety) y += 27.5
  if (d.connected && !d.armed && !o.hide.has('prearm')) y += 18
  return y
}

/** `foot`: where the cross-track's scale and the ball begin, or the strip: a message is over them. */
function warnings(p: Painter, d: HudData, o: HudOptions, now: number, foot: number): Zone[] {
  const { ctx, g } = p
  const zones: Zone[] = []
  const boxed = (text: string, y: number, size: number) => {
    ctx.font = `800 ${size}px ${family}`
    ctx.letterSpacing = `${size * 0.12}px`
    const w = Math.max(132, ctx.measureText(text).width + 26)
    p.rect(g.cx - w / 2, y, w, size + 9.5, c.message)
    ctx.strokeStyle = c.red
    ctx.lineWidth = 1.5
    ctx.strokeRect(g.cx - w / 2, y, w, size + 9.5)
    p.text(text, g.cx + 1, y + size + 2.7, { size, weight: 800, fill: c.red, align: 'center', spacing: size * 0.12 })
    return y + size + 13
  }
  let y = g.cy + 21
  if (d.failsafe) y = boxed('FAILSAFE', y, 20)
  if (!d.armed) y = boxed('DISARMED', y, 14.5)
  else if (d.armedAt !== undefined && now - d.armedAt < 8000) y = boxed('ARMED', y, 20)
  if (d.safety) y = boxed('SAFE', y, 14.5)
  if (d.connected && !d.armed && !o.hide.has('prearm')) {
    const text = d.prearmOk ? 'Ready to Arm' : 'Not Ready to Arm'
    ctx.font = `700 12px ${family}`
    ctx.letterSpacing = '0px'
    const w = ctx.measureText(text).width
    const zone: Zone = { id: 'prearm', x: g.cx - w / 2 - 8, y: y - 2, w: w + 16, h: 18 }
    p.rect(zone.x, zone.y, zone.w, zone.h, c.zone)
    p.text(text, g.cx, y + 11, { size: 12, weight: 700, fill: d.prearmOk ? c.good : c.red, align: 'center' })
    zones.push(zone)
  }
  if (d.message) {
    const color = d.severity <= 3 ? c.red : d.severity <= 4 ? c.yellow : c.messageText
    const text = d.message.toUpperCase()
    ctx.letterSpacing = '0.26px'
    let size = 13
    ctx.font = `700 ${size}px ${family}`
    const room = g.W - 2 * (g.tape.left + g.tape.width) - 16
    let w = ctx.measureText(text).width
    if (w + 24 > room) {
      size = Math.max(9.5, (size * (room - 24)) / w)
      ctx.font = `700 ${size}px ${family}`
      w = ctx.measureText(text).width
    }
    const bar = Math.min(room, Math.max(Math.min(260, room), w + 24))
    // 10 over the strip, or 5 over what is in the middle there
    const top = Math.min(g.strip - 34, foot - 29)
    p.rect(g.cx - bar / 2, top, bar, 24, color)
    ctx.strokeStyle = c.ink
    ctx.lineWidth = 1
    ctx.strokeRect(g.cx - bar / 2, top, bar, 24)
    ctx.save()
    ctx.beginPath()
    ctx.rect(g.cx - bar / 2 + 4, top, bar - 8, 24)
    ctx.clip()
    p.text(text, g.cx, top + 17, { size, weight: 700, fill: c.ink, align: 'center', spacing: 0.26 })
    ctx.restore()
  }
  return zones
}
