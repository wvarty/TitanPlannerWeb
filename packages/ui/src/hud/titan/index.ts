import type { HudData, HudOptions } from '../data.ts'
import { LIGHT_GRAY, type Zone } from '../look.ts'
import { background, bankScale, flightPath, nose, pitchLadder } from './attitude.ts'
import { alerts, batteries, flightMode, homeAndWind, systems, targetAndArming, userItems } from './corners.ts'
import { blinkOn, titanFrame } from './frame.ts'
import { TitanPainter } from './painter.ts'
import { layout } from './rules.ts'
import { altitudeTape, crossTrack, headingTape, speedTape } from './tapes.ts'

const RED = '#FF0000'
/** A color's name as #rrggbb, which an opacity can be put after. */
function hex(ctx: CanvasRenderingContext2D, color: string): string {
  ctx.fillStyle = '#ffffff'
  ctx.fillStyle = color
  return /^#\w{6}$/.test(ctx.fillStyle) ? ctx.fillStyle : '#ffffff'
}

/** Titan, the fighter-style HUD: one frame of it, as drawHud. TP TitanHud/HudPainter.cs Paint, at eb0ba7f0d */
export function drawTitan(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] {
  const f = titanFrame(d, o), l = layout(width, height, o.textSize)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.letterSpacing = '0px'
  ctx.fontKerning = 'none'
  ctx.miterLimit = 4
  const live = (color: string) => (f.live ? color : LIGHT_GRAY)
  const p = new TitanPainter(ctx, l, {
    symbol: live(hex(ctx, o.color)), target: live(hex(ctx, o.target)), good: live('#2ED85A'), trend: live('#3D7BFF'), reference: live(RED), caution: '#FFA500', warning: RED,
  })
  const shows = (part: 'attitude' | 'heading' | 'speed' | 'altitude') => !o.hide.has(part), detailed = l.detail !== 'minimal'
  p.column.bottom = l.H - l.margin
  if (o.background === 'horizon') background(p, f, d, o)
  if (shows('attitude')) {
    pitchLadder(p, f)
    bankScale(p, f)
  }
  // the corners first: the tapes keep clear of them
  if (f.connected) {
    if (detailed) systems(p, f)
    batteries(p, f)
    if (detailed) {
      homeAndWind(p, f, { speed: d.speedUnit, dist: d.distUnit })
      targetAndArming(p, f, d.distUnit)
    }
  }
  if (shows('heading')) headingTape(p, f)
  else if (detailed) crossTrack(p, f, l.margin + l.unit)
  if (shows('speed')) speedTape(p, f, d.speedUnit)
  if (shows('altitude')) altitudeTape(p, f, d.altUnit)
  if (shows('attitude')) {
    nose(p, RED)
    flightPath(p, f)
  }
  if (f.connected) {
    if (detailed) userItems(p, f, shows('speed'))
    flightMode(p, f)
    alerts(p, f, blinkOn(now))
  }
  ctx.restore()
  return p.zones
}
