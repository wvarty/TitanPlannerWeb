/** What the Legacy HUD works out before it draws: TP HUD.cs doPaint. No canvas. */
import type { HudData } from '../data.ts'
import { angleDiff } from '../geometry.ts'

/** C#'s division of whole numbers */
export const int = (v: number): number => Math.trunc(v) || 0
export const clamp = (v: number, most: number): number => Math.max(-most, Math.min(most, v))

/** Every size of it, in whole pixels as TP has them. */
export function layout(W: number, H: number) {
  const hh = int(H / 2), tape = { w: int(W / 10), h: int(H / 2), top: hh - int(hh / 2) }
  const f = int(H / 28), arrow = int(f * 0.625)
  return {
    W, H, hw: int(W / 2), hh, f,
    /** pixels a degree of pitch */
    ppd: int(H / 65),
    heading: int(f * 1.75),
    tape: { ...tape, bottom: tape.top + tape.h, right: W - tape.w, notch: int(tape.w / 6), tip: int(tape.w / 10), arrow, wedge: int(tape.w / 4) },
    /** the pictures at the foot */
    battery: { w: int(((f + 2) * 3) / 2), h: (f + 2) * 3 }, icon: { w: int(f * 2.5), h: f, y: H - (f + 5) },
  }
}
export type Layout = ReturnType<typeof layout>
/** The place of a picture at the foot, counted from the right. */
export const slot = (l: Layout, n: number): number => l.W - 3 - n * l.icon.w - (n - 1) * 5

/** The pitch ladder's bars in sight. */
export function ladder(pitch: number): number[] {
  const bars = []
  for (let a = -90; a <= 90; a += 5) if (a >= pitch - 29 && a <= pitch + 20) bars.push(a)
  return bars
}
const names: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }
/** The heading bar's 120 degrees from its left end: marks each 5, a label each 15. */
export function headingMarks(heading: number): { at: number; label?: string; named?: boolean }[] {
  const start = int(Math.round((heading - 60) * 10) / 10), marks = []
  for (let a = start; a <= start + 120; a++) {
    if (a % 5) continue
    const deg = ((a % 360) + 360) % 360
    marks.push({ at: a - start, ...(a % 15 === 0 && { label: names[deg] ?? String(deg), named: deg in names }) })
  }
  return marks
}
/** Where on the bar the ground course is, or nothing. */
export function courseMark(heading: number, course: number): number | undefined {
  const start = int(Math.round((heading - 60) * 10) / 10), at = ((((int(course) % 360) - start) % 360) + 360) % 360
  return at <= 120 ? at : undefined
}
/** A bearing on the bar: degrees from its left end, or the end that it is past. */
export function onBar(bearing: number, heading: number): { at: number; past: -1 | 0 | 1 } {
  const off = angleDiff(bearing, heading)
  return { at: clamp(off, 60) + 60, past: off < -60 ? -1 : off > 60 ? 1 : 0 }
}

/** The bar beside a tape for how fast it changes: down from the middle, its slanted end `peak` nearer. */
export function rate(value: number, height: number, wedge: number): { to: number; peak: number } {
  const to = -(clamp(value, 6) / 12) * height || 0
  return { to, peak: Math.abs(to) < wedge ? -to || 0 : -Math.sign(to) * wedge || 0 }
}
/** The readout under the speed tape. */
export function target(d: Pick<HudData, 'mode' | 'wpno' | 'wpDist' | 'distUnit'>): { label: string; distance: number; text: string } {
  const mode = d.mode.toLowerCase(), far = d.wpDist >= 1000, meters = d.distUnit === 'm'
  const distance = far ? Math.round((d.wpDist / (meters ? 1000 : 5280)) * 10) / 10 : int(d.wpDist)
  return { label: mode === 'auto' && d.wpno > 0 ? `WP ${d.wpno}` : mode === 'loiter' ? '↻' : mode === 'rtl' ? 'H' : mode === 'guided' ? 'G' : 'WP', distance, text: `${distance}${far ? (meters ? 'km' : 'mi') : d.distUnit}` }
}
