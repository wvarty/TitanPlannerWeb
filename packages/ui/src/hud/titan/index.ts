import type { HudData, HudOptions } from '../data.ts'
import { isTouch } from '../../stores/form.ts'
import { token } from '../../theme/tokens.ts'
import type { Zone } from '../look.ts'
import { background, bankScale, flightPath, nose, pitchLadder } from './attitude.ts'
import { alerts, batteries, flightMode, homeAndWind, systems, targetAndArming, userItems } from './corners.ts'
import { blinkOn, titanFrame } from './frame.ts'
import { TitanPainter } from './painter.ts'
import { layout } from './rules.ts'
import { altitudeTape, crossTrack, headingTape, speedTape } from './tapes.ts'

/** Titan, the fighter-style HUD: one frame of it, as drawHud. TP TitanHud/HudPainter.cs Paint, at eb0ba7f0d */
export function drawTitan(ctx: CanvasRenderingContext2D, width: number, height: number, dpr: number, d: HudData, o: HudOptions, now: number): Zone[] {
  const f = titanFrame(d, o), l = layout(width, height, o.textSize, isTouch())
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.letterSpacing = '0px'
  ctx.fontKerning = 'none'
  ctx.miterLimit = 4
  const live = (color: string) => (f.live ? color : token('hud.lost'))
  const p = new TitanPainter(ctx, l, {
    symbol: live(o.color), target: live(o.target), good: live(token('hud.titan.good')), trend: live(token('hud.titan.trend')), reference: live(token('hud.titan.reference')), caution: token('hud.titan.caution'), warning: token('hud.titan.warning'),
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
    nose(p, token('hud.titan.reference'))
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
