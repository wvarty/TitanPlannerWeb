import { amount, token } from '../../theme/tokens.ts'
import { byName, type HudData, type HudOptions } from '../data.ts'
import type { Zone } from '../look.ts'
import { distance } from '../snipes/geometry.ts'
import { titanFrame } from '../titan/frame.ts'
import { itemLabel, time } from '../titan/rules.ts'
import { BANK, HELD, RUNG, SCALE, TAPE, bankAt, elevationY, geometry, gpsRow, groundLines, headingBug, headingTicks, health, heldAt, linkTone, rungs, scaleBug, scaleTicks, stepOf, three, turned, type ReconGeometry, type Tone } from './geometry.ts'

export { project } from './geometry.ts'

const rad = Math.PI / 180
/** the corners' texts from the edges, and one row from the next */
const MARGIN = 16, ROW = 17
const tones: Record<Exclude<Tone, 'plain'>, () => string> = { caution: () => token('hud.recon.caution'), warning: () => token('hud.recon.warning') }
type Point = readonly [number, number]
interface TextOptions { size: number; weight?: number; color?: string; align?: CanvasTextAlign }

/** Recon, an instrument in white with what is commanded in one color: one frame of it, as drawHud. spec/docs/12-recon-theme.md */
export function drawRecon(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] {
  const g = geometry(width, height)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.scale(g.scale, g.scale)
  ctx.letterSpacing = '0px'
  const p = new Painter(ctx, g, o, d.lost === true)
  const bad = [d.roll, d.pitch, d.heading].some((v) => !Number.isFinite(v))
  const v = bad ? { ...d, roll: 0, pitch: 0, heading: 0 } : d
  if (o.background === 'horizon') ground(p, v, o)
  if (!o.hide.has('attitude')) attitude(p, v)
  if (!bad && !o.hide.has('wp')) held(p, v)
  if (!o.hide.has('heading')) heading(p, v)
  if (!o.hide.has('speed')) speed(p, v)
  if (!o.hide.has('altitude')) altitude(p, v)
  const zones = d.connected ? corners(p, v, o) : []
  if (d.mode) p.text(d.mode.toUpperCase(), g.cx, g.H - MARGIN, { size: 18, weight: 700, align: 'center' })
  zones.push(...middle(p, v, o, now, bad))
  ctx.restore()
  return zones.map((z) => ({ id: z.id, x: z.x * g.scale, y: z.y * g.scale, w: z.w * g.scale, h: z.h * g.scale }))
}

class Painter {
  readonly ctx: CanvasRenderingContext2D
  readonly g: ReconGeometry
  readonly color: string
  readonly target: string
  readonly #lost: string | undefined
  readonly #family = token('font.figures')
  readonly #casing = token('hud.recon.casing')
  readonly #textCasing = token('hud.recon.textCasing')
  constructor(ctx: CanvasRenderingContext2D, g: ReconGeometry, o: Pick<HudOptions, 'color' | 'target'>, lost: boolean) {
    this.ctx = ctx
    this.g = g
    this.color = o.color
    this.target = o.target
    this.#lost = lost ? token('hud.lost') : undefined
  }
  tone(t: Tone, plain = this.color): string { return t === 'plain' ? plain : tones[t]() }
  /** Returns its width. */
  text(s: string, x: number, y: number, { size, weight = 600, color = this.color, align = 'left' }: TextOptions): number {
    const { ctx } = this
    ctx.font = `${weight} ${size}px ${this.#family}`
    ctx.textAlign = align
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.6
    ctx.strokeStyle = this.#textCasing
    ctx.strokeText(s, x, y)
    ctx.fillStyle = this.#lost ?? color
    ctx.fillText(s, x, y)
    return ctx.measureText(s).width
  }
  /** The size at which it is no wider than `room`. */
  fit(s: string, size: number, weight: number, room: number): number {
    this.ctx.font = `${weight} ${size}px ${this.#family}`
    return Math.min(size, (size * room) / Math.max(1, this.ctx.measureText(s).width))
  }
  /** Lines over their casing; `dash` is the lines' alone. */
  lines(paths: readonly (readonly Point[])[], { width = 1.5, dash = [], color = this.color }: { width?: number; dash?: number[]; color?: string } = {}): void {
    const { ctx } = this, path = new Path2D()
    for (const points of paths) points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    ctx.lineJoin = 'miter'
    ctx.strokeStyle = this.#casing
    ctx.lineWidth = width + 1.6
    ctx.stroke(path)
    ctx.strokeStyle = this.#lost ?? color
    ctx.lineWidth = width
    ctx.setLineDash(dash)
    ctx.stroke(path)
    ctx.setLineDash([])
  }
  dot(x: number, y: number, radius: number, color: string): void {
    const { ctx } = this
    for (const [r, fill] of [[radius + 0.8, this.#casing], [radius, this.#lost ?? color]] as const) {
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.arc(x, y, r, 0, 2 * Math.PI)
      ctx.fill()
    }
  }
  /** A filled mark over its casing. */
  shape(points: readonly Point[], color: string, width: number): void {
    const { ctx } = this, path = new Path2D()
    points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)))
    path.closePath()
    ctx.lineJoin = 'miter'
    ctx.strokeStyle = this.#casing
    ctx.lineWidth = width + 1.6
    ctx.stroke(path)
    ctx.strokeStyle = ctx.fillStyle = this.#lost ?? color
    ctx.lineWidth = width
    ctx.fill(path)
    ctx.stroke(path)
  }
}

/** The plain picture: sky and ground, and the grid on it. Nothing else asks what is behind the marks. */
function ground({ ctx, g, color }: Painter, d: HudData, { sky, ground: earth, mesh }: HudOptions) {
  const reach = Math.hypot(g.W, g.H)
  const y = Math.max(-reach, Math.min(reach, elevationY(g, 0, d.pitch) ?? Math.sign(d.pitch) * reach))
  ctx.save()
  ctx.translate(g.cx, g.cy)
  ctx.rotate(-d.roll * rad)
  const fill = (from: number, to: number, away: number, [near, far]: readonly [string, string]) => {
    const shade = ctx.createLinearGradient(0, y, 0, y + away)
    shade.addColorStop(0, near)
    shade.addColorStop(1, far)
    ctx.fillStyle = shade
    ctx.fillRect(-reach, from, reach * 2, to - from)
  }
  fill(-reach * 2, y, -g.H / 2, [sky[1], sky[0]])
  fill(y, reach * 2, g.H / 2, earth)
  if (mesh !== false) {
    const steps = 32, paths: Path2D[] = []
    for (const l of groundLines(g, d.around ? { ...d, ...d.around } : d)) {
      const path = (paths[Math.ceil(l.strength * steps)] ??= new Path2D())
      path.moveTo(l.x1, l.y1)
      path.lineTo(l.x2, l.y2)
    }
    ctx.strokeStyle = color
    ctx.lineWidth = 1
    paths.forEach((path, i) => {
      ctx.globalAlpha = amount('hud.recon.grid') * (i / steps)
      ctx.stroke(path)
    })
  }
  ctx.restore()
}

function attitude(p: Painter, d: HudData) {
  const { ctx, g } = p, { cx, cy, ladder } = g
  const at = (x: number, y: number): Point => { const q = turned(g, x, y, d.roll); return [q.x, q.y] }
  const y = elevationY(g, 0, d.pitch)
  if (y !== undefined) {
    ctx.save()
    ctx.beginPath()
    ctx.rect(ladder.left, ladder.top, ladder.right - ladder.left, ladder.bottom - ladder.top)
    ctx.clip()
    p.lines([[at(-196, y), at(-54, y)], [at(54, y), at(196, y)]])
    ctx.restore()
  }
  for (const r of rungs(g, d)) {
    p.lines([[at(r.side * RUNG.from, r.y), at(r.side * RUNG.to, r.y)]], r.deg < 0 ? { dash: [8, 4] } : {})
    p.lines([[at(r.side * RUNG.to, r.y), at(r.side * RUNG.to, r.y + Math.sign(r.deg) * RUNG.end)]])
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(-d.roll * rad)
    p.text(String(Math.abs(r.deg)), r.side * (RUNG.to + 7), r.y + 4, { size: 12, align: r.side < 0 ? 'right' : 'left' })
    ctx.restore()
  }
  p.lines([[[cx - 34, cy], [cx - 12, cy], [cx - 6, cy + 7], [cx, cy], [cx + 6, cy + 7], [cx + 12, cy], [cx + 34, cy]]], { width: 2 })

  const about = (deg: number, radius: number): Point => { const q = bankAt(deg, radius); return [cx + q.x, cy + q.y] }
  p.lines(BANK.ticks.flatMap((deg) => (deg ? [-deg, deg] : [0]).map((a) => [about(a, BANK.radius), about(a, BANK.radius + (deg % 30 ? 5 : 9))])))
  const roll = Math.max(-BANK.most, Math.min(BANK.most, d.roll))
  p.shape([about(roll, 109), about(roll - 3.2, 100), about(roll + 3.2, 100)], p.color, 1)
}

/** What the vehicle flies to, held where it is in the picture: upright, whatever the roll, for as long as it is flown to: not gone about there, as Titan's target is. */
function held(p: Painter, d: HudData) {
  const at = d.connected && d.destination ? heldAt(p.g, d.destination, d) : undefined
  if (!at || !d.destination) return
  const { x, y, side } = at, { half, arm, dot, text } = HELD, color = p.target
  p.lines([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([h, v]) => [[x + h! * half, y + v! * (half - arm)], [x + h! * half, y + v! * half], [x + h! * (half - arm), y + v! * half]]), { width: 2, color })
  p.dot(x, y, dot, color)
  const align = side < 0 ? 'right' : 'left'
  p.text(d.destination.label, x + side * text, y - 3, { size: 14, weight: 700, color, align })
  p.text(distance(d.wpDist, d.distUnit), x + side * text, y + 13, { size: 14, color, align })
}

function heading(p: Painter, d: HudData) {
  const { cx } = p.g, { y } = TAPE, ticks = headingTicks(d.heading)
  if (d.connected) p.lines(ticks.map((t) => [[cx + t.x, y], [cx + t.x, y - (t.ten ? 8 : 5)]]))
  if (d.connected) for (const t of ticks) if (t.text) p.text(t.text, cx + t.x, 20, { size: 12, align: 'center' })
  p.text(three(d.heading), cx, 29, { size: 24, align: 'center', color: d.connected ? p.target : p.color })
  if (!d.connected) return
  const x = cx + headingBug(d.targetHeading, d.heading)
  p.shape([[x - 5, 43], [x, 36], [x + 5, 43]], p.target, 1.5)
}

/** A figure at its margin with a line over and one under it, and its scale. `out`: 1 where the margin is at the right. */
function side(p: Painter, out: 1 | -1, d: HudData, f: { caption: string; value: number; text: string; tone: Tone; under: string; underTone: Tone; target: number; least?: number }) {
  const { W, cy } = p.g, x = out < 0 ? MARGIN : W - MARGIN, align = out < 0 ? 'left' : 'right'
  p.text(f.caption, x, cy - 24, { size: 12, align })
  p.text(f.text, x, cy + 10, { size: p.fit(f.text, 32, 600, 64), align, color: p.tone(f.tone) })
  if (!d.connected) return
  p.text(f.under, x, cy + 30, { size: 13, align, color: p.tone(f.underTone) })
  const at = out < 0 ? SCALE.in : W - SCALE.in, step = stepOf(f.value)
  p.lines(scaleTicks(f.value, step, f.least).map((t) => [[at, cy + t.y], [at - out * (t.fifth ? 10 : 5), cy + t.y]]))
  if (f.target !== 0) {
    const y = cy + scaleBug(f.target, f.value, step)
    p.shape([[at - out * 13, y], [at - out * 20, y - 5], [at - out * 20, y + 5]], p.target, 1.2)
  }
  p.shape([[at + out * 3, cy], [at + out * 9, cy - 4.5], [at + out * 9, cy + 4.5]], p.color, 1)
}
/** One decimal while there is room for it. */
const tenths = (v: number): string => (Math.abs(v) < 99.95 ? v.toFixed(1) : v.toFixed(0))
const zero = (s: string): string => s.replace(/^-(0(\.0)?)$/, '$1')
const speed = (p: Painter, d: HudData) => side(p, -1, d, {
  caption: `IAS ${d.speedUnit}`, value: d.airspeed, text: zero(tenths(d.airspeed)), tone: d.armed && d.lowAirspeed ? 'warning' : 'plain',
  under: `GS ${zero(tenths(d.groundspeed))}`, underTone: d.armed && d.lowGroundspeed ? 'warning' : 'plain', target: d.targetSpeed, least: 0,
})
const altitude = (p: Painter, d: HudData) => {
  const vs = zero(d.altUnit === 'm' ? tenths(d.verticalSpeed) : d.verticalSpeed.toFixed(0))
  side(p, 1, d, { caption: `ALT ${d.altUnit}`, value: d.alt, text: zero(d.alt.toFixed(0)), tone: 'plain', under: `VS ${vs.startsWith('-') ? '' : '+'}${vs}`, underTone: 'plain', target: d.targetAlt })
}

/** The top row, the link, the heading and the battery, is in the accent while nothing is wrong with it. */
function corners(p: Painter, d: HudData, o: HudOptions): Zone[] {
  const { W, H } = p.g, zones: Zone[] = []
  const row = (text: string, right: boolean, y: number, color = p.color, id?: Zone['id']) => {
    const x = right ? W - MARGIN : MARGIN, w = p.text(text, x, y, { size: 13, align: right ? 'right' : 'left', color })
    if (id) zones.push({ id, x: (right ? x - w : x) - 4, y: y - 12, w: w + 8, h: ROW - 1 })
  }
  let y = 29
  const next = () => (y += ROW) - ROW
  if (!o.hide.has('link')) row(`LINK ${Math.round(d.linkQuality)}%`, false, next(), p.tone(linkTone(d.linkQuality), p.target))
  if (!o.hide.has('gps')) { const gps = gpsRow(d.gps, d.satellites); row(gps.text, false, next(), p.tone(gps.tone), 'gps1') }
  const unwell = health(d)
  for (const id of ['ekf', 'vibe'] as const) {
    if (o.hide.has(id)) continue
    // a plugin's own words in its place are always there
    const own = o.icons?.[id], mark = unwell.find((u) => u.id === id)
    if (own) row(own.text, false, next(), own.color, id)
    else if (mark) row(mark.text, false, next(), p.tone(mark.tone), id)
  }
  const [battery] = d.batteries
  if (battery && !o.hide.has('battery')) {
    const tone: Tone = d.batteryLevel === 'critical' ? 'warning' : d.batteryLevel === 'low' ? 'caution' : 'plain'
    y = 29
    row(battery.cells ? `${(battery.voltage / battery.cells).toFixed(2)} V/cell` : `${battery.voltage.toFixed(1)} V`, true, next(), p.tone(tone, p.target))
    // what is not measured is sent as -1
    if (battery.remaining >= 0) row(`${battery.remaining.toFixed(0)}%`, true, next(), p.tone(tone))
  }

  const foot = [H - 14, H - 14 - ROW] as const
  if (!o.hide.has('xtrack')) row(`XTE ${zero(d.xtrackError.toFixed(1))} m`, false, foot[0])
  const { target, home } = titanFrame(d, o)
  if (target?.eta !== undefined) row(`ETA ${time(target.eta)}`, false, foot[1])
  byName(d.items).slice(0, 3).forEach((i, n) => row(i.name === 'string' ? i.label.trim() : `${itemLabel(i.label, i.name)} ${i.value}`, false, foot[1] - (n + 1) * ROW))
  if (!o.hide.has('wind')) row(`WIND ${three(Math.round(d.windDir))} / ${tenths(d.windSpeed)}`, true, foot[0])
  if (home || d.homeAlt !== 0 || d.distToHome > 0) row(`HOME ${distance(d.distToHome, d.distUnit)}`, true, foot[1])
  return zones
}

/** Over the vehicle's mark, from the lowest up. */
function middle(p: Painter, d: HudData, o: HudOptions, now: number, bad: boolean): Zone[] {
  const { ctx, g } = p, zones: Zone[] = []
  let y = g.cy - 58
  const say = (text: string, color: string, id?: Zone['id']) => {
    const size = Math.max(11, p.fit(text, 18, 700, g.W - 2 * (SCALE.in + 26))), w = p.text(text, g.cx, y, { size, weight: 700, color, align: 'center' })
    if (id) zones.push({ id, x: g.cx - w / 2 - 6, y: y - 17, w: w + 12, h: 22 })
    y -= 22
  }
  if (bad) say('ATTITUDE INVALID', p.tone('warning'))
  if (!d.connected) {
    ctx.save()
    ctx.globalAlpha = 0.7
    say('NO LINK', p.color)
    ctx.restore()
    return zones
  }
  if (d.failsafe) say('FAILSAFE', p.tone('warning'))
  if (!d.armed || d.safety) say(d.safety ? 'SAFE' : 'DISARMED', p.color, !d.armed && !d.prearmOk && !o.hide.has('prearm') ? 'prearm' : undefined)
  else if (d.armedAt !== undefined && now - d.armedAt < 8000) say('ARMED', p.target)
  if (d.message && d.severity <= 4) say(d.message.toUpperCase(), p.tone(d.severity <= 3 ? 'warning' : 'caution'))
  return zones
}
