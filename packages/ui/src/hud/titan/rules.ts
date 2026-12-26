/** Titan's sizes and rules, from the HUD's own size: what TP's HudPainter.cs works out before it paints. No canvas. */
import { angleDiff } from '../geometry.ts'
import type { HudTextSize } from '../data.ts'

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v)
/** Halves away from zero. */
export const round = (v: number): number => Math.sign(v) * Math.round(Math.abs(v)) || 0
/** A value the vehicle has reported, held in range; undefined for none. */
export const known = (v: number | undefined): number | undefined => (v !== undefined && Number.isFinite(v) ? clamp(v, -1e9, 1e9) : undefined)

/** How long a flashing warning is on, and then off, ms. */
export const BLINK_MS = 400
/** The trend marks say where a value will be after this many seconds. */
export const TREND_SECONDS = 6

/** Text keeps a readable size, so a smaller HUD shows less. Minimal, a picture in a picture: attitude, the readouts and alerts. */
export type Detail = 'minimal' | 'compact' | 'full'
export interface Layout {
  W: number
  H: number
  cx: number
  cy: number
  detail: Detail
  /** 1% of the HUD's height, or of its 4:3 width where that is less: every size is some of these */
  unit: number
  line: number
  outline: number
  /** text sizes: the battery's percentage and the message; labels and rows; the readouts and the mode */
  text: number
  small: number
  large: number
  /** pixels per degree of pitch */
  ppd: number
  /** from the center to each tape's spine, and to its ends */
  tapeOffset: number
  tapeHalf: number
  /** where the pitch ladder has faded out; the bank scale's radius */
  field: number
  margin: number
  /** the foot of a message over the flight mode */
  messageBottom: number
}

const textScale: Record<HudTextSize, number> = { large: 1, medium: 0.85, small: 0.7 }

/** TP HudPainter.cs Layout. `touch`: on a phone no text is smaller than can be read at arm's length. */
export function layout(W: number, H: number, textSize: HudTextSize, touch = false): Layout {
  const unit = Math.min(H, W * 0.75) / 100
  const detail: Detail = unit >= 4.4 ? 'full' : unit >= 2.2 ? 'compact' : 'minimal'
  const minimal = detail === 'minimal', of = textScale[textSize] * unit
  const text = Math.max(touch ? 13 : minimal ? 7.5 : 8.5, 4.1 * of), small = Math.max(touch ? 12 : minimal ? 7 : 7.5, 3.57 * of), large = Math.max(touch ? 15.5 : minimal ? 9 : 10, 4.6 * of)
  const cy = H / 2, margin = Math.max(3, 1.6 * unit), tapeOffset = Math.min(0.31 * W, 44 * unit)
  // at the foot, the flight mode and a message over it, which the bank scale and the mark under it keep clear of
  const messageBottom = H - margin - 1.44 * (minimal ? text : large) - 0.5 * unit
  const underCenter = messageBottom - 1.6 * text - 2 * unit - cy
  return {
    W, H, cx: W / 2, cy, detail, unit, text, small, large, margin, tapeOffset, messageBottom,
    line: Math.max(1.25, 0.24 * unit), outline: Math.max(1, 0.2 * unit), ppd: 1.75 * unit, tapeHalf: Math.min(0.27 * H, 27 * unit),
    field: Math.max(10 * unit, Math.min(0.36 * H, tapeOffset - 5 * unit, underCenter)),
  }
}

/** Marks fade out toward the edge of their area: opaque within `inner` of the center, gone from `outer`. */
export interface Fade { kind: 'radial' | 'vertical' | 'horizontal'; x: number; y: number; inner: number; outer: number }
export function fadeAt(f: Fade, x: number, y: number): number {
  const far = f.kind === 'radial' ? Math.hypot(x - f.x, y - f.y) : Math.abs(f.kind === 'vertical' ? y - f.y : x - f.x)
  return clamp((f.outer - far) / (f.outer - f.inner), 0, 1)
}

// ---- what keeps clear of what

export interface Rect { left: number; top: number; right: number; bottom: number }
/** Where a line of text from `left`, centered on `y`, is. */
export const lineAt = (left: number, y: number, width: number, size: number): Rect => ({ left, top: y - size / 2, right: left + width, bottom: y + size / 2 })
export const join = (a: Rect | undefined, b: Rect): Rect =>
  a ? { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) } : b
/** Whether one would cover the other, or come within `gap` of it. */
export const near = (a: Rect, b: Rect | undefined, gap: number): boolean =>
  b !== undefined && a.left < b.right + gap && a.right > b.left - gap && a.top < b.bottom + gap && a.bottom > b.top - gap
/** A plate raised over whatever of `below` it would cover, and over what that brings it to. TP HudPainter.cs Lift */
export function lift(plate: Rect, below: readonly (Rect | undefined)[], gap: number): Rect {
  let at = plate
  for (let again = 0, moved = true; moved && again < 4; again++) {
    moved = false
    for (const b of below) {
      if (!b || !near(at, b, gap)) continue
      const bottom = b.top - gap
      at = { ...at, top: bottom - (at.bottom - at.top), bottom }
      moved = true
    }
  }
  return at
}

// ---- the tapes

/** The smallest of 1, 2 and 5 times a power of ten that is at least `least`. */
export function niceStep(least: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(least, 1e-6)))
  return ([1, 2, 5].find((f) => f * magnitude >= least) ?? 10) * magnitude
}
/** The steps of a tape's marks: labels at least two and a half text heights apart, marks one and a half units. */
export function tapeSteps(pxPerUnit: number, l: Pick<Layout, 'small' | 'unit'>): { major: number; minor: number } {
  const major = niceStep((2.5 * l.small) / pxPerUnit)
  const parts = [5, 2].find((n) => (major / n) * pxPerUnit >= 1.5 * l.unit) ?? 1
  return { major, minor: major / parts }
}
/** The marks within `range` of the value, lowest first; none below zero where the value can't be. */
export function tapeMarks(value: number, range: number, { major, minor }: { major: number; minor: number }, positive: boolean): { value: number; major: boolean }[] {
  const marks = []
  const lowest = positive ? Math.max(0, value - range) : value - range
  for (let i = Math.ceil(lowest / minor); i * minor <= value + range; i++) {
    const v = i * minor, of = v / major
    marks.push({ value: v, major: Math.abs(of - Math.round(of)) < 1e-6 })
  }
  return marks
}

/** the share of a unit over which a digit turns to the next, centered on the half */
const ROLL = 0.2
/**
 * An odometer that rests on the rounded value and turns over quickly round each half, the higher digits along with it
 * while every digit below shows 9: changes roll in, and the readout does not sit between two numbers. `place` counts
 * from the right, `row` down from the middle, in rows. TP HudPainter.cs RollingNumber
 */
export function rollingDigits(value: number): { text: string; place: number; row: number }[] {
  const magnitude = Math.min(Math.abs(value), 1e9), whole = Math.floor(magnitude)
  let turn = clamp((magnitude - whole - 0.5) / ROLL + 0.5, 0, 1)
  if (turn < 0.001) turn = 0
  const out: { text: string; place: number; row: number }[] = []
  let place = 0
  for (let rest = whole, nines = true; ; place++, rest = Math.floor(rest / 10)) {
    const beyond = place > 0 && rest === 0, digit = rest % 10, own = nines ? turn : 0
    if (beyond && !own) break
    if (!beyond && own < 1) out.push({ text: String(digit), place, row: -own || 0 })
    if (own) out.push({ text: String(beyond ? 1 : (digit + 1) % 10), place, row: 1 - own })
    if (beyond) {
      place++
      break
    }
    nines &&= digit === 9
  }
  if (value <= -0.5) out.push({ text: '-', place, row: 0 })
  return out
}

// ---- the target

/**
 * Whether where the autopilot is going, and its ETA, show: gone once about there, and back only clear of it, so that
 * they don't come and go on the edge. TP HUD.Titan.cs FillTitanFrame
 */
export const targetShown = (was: boolean, meters: number, radius: number): boolean =>
  meters <= Math.abs(radius) * 1.25 ? false : meters >= Math.abs(radius) * 1.5 ? true : was

export function targetLabel(mode: string, wpno: number): string {
  switch (mode.toLowerCase()) {
    case 'auto': return wpno > 0 ? `WP ${wpno}` : 'WP'
    case 'loiter': return 'LOITER'
    case 'rtl': return 'RTL'
    case 'guided': return 'GUIDED'
    default: return 'WP'
  }
}

// ---- texts

const two = (n: number) => String(n).padStart(2, '0')
/** m:ss, or h:mm:ss from an hour */
export function time(seconds: number): string {
  const s = Math.round(clamp(seconds, 0, 359_999)), minutes = Math.floor(s / 60)
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(s % 60)}` : `${minutes}:${two(s % 60)}`
}
export function distance(d: number, unit: string): string {
  if (unit === 'm' && d >= 1000) return `${(d / 1000).toFixed(1)}km`
  if (unit === 'ft' && d >= 5280) return `${(d / 5280).toFixed(1)}mi`
  return `${round(d)}${unit}`
}
/** One decimal and always a sign, but no minus on a zero. */
export const signed = (v: number): string => {
  const s = v.toFixed(1).replace(/^-(0\.0)$/, '$1')
  return s.startsWith('-') ? s : `+${s}`
}
/** A user item's label: its prefix without the colon, or its field's name, in capitals and words: TIME IN AIR. TP HUD.Titan.cs TitanLabel */
export function itemLabel(prefix: string, name = ''): string {
  const text = prefix.trim().replace(/:$/, '').trimEnd() || name
  return text.replace(/_/g, ' ').replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 ').replace(/ +/g, ' ').trim().toUpperCase()
}

/** The text's width in a size: the canvas' own, or a test's. */
export type Measure = (size: number, text: string, bold?: boolean) => number

/** The text, cut short with an ellipsis where it is wider than `room`. */
export function fit(size: number, text: string, room: number, measure: Measure): string {
  // a room worked out from this text's own width can come out a rounding short of it
  if (measure(size, text) <= room + 0.01) return text
  let kept = [...text]
  while (kept.length && measure(size, `${kept.join('').trimEnd()}…`) > room) kept = kept.slice(0, -1)
  return kept.length ? `${kept.join('').trimEnd()}…` : ''
}

/** Its size and its words: shrunk only past `room`, to four fifths of the small text, and cut short past that. TP HudPainter.cs DrawAlerts */
export function messageFit(text: string, room: number, l: Pick<Layout, 'text' | 'small'>, measure: Measure): { text: string; size: number; width: number } {
  const wide = (size: number, s = text) => measure(size, s) + 1.6 * size
  let size = l.text
  if (wide(size) > room) {
    // to the whole pixels that text is drawn in, which a size worked out from the width can round up past
    const least = 0.8 * l.small
    size = Math.floor((size * room) / wide(size))
    while (size > least && wide(size) > room) size--
    size = Math.max(least, size)
  }
  const words = fit(size, text, room - 1.6 * size, measure)
  return { text: words, size, width: wide(size, words) }
}

// ---- the user's own readouts

export interface Item { label: string; value: string | undefined }
/** in the values' size: a text alone is a line; a label and its value are two, the value nearer its label than the next one */
export const ITEM_LINE = 1.3
export const ITEM_PAIR = 2.35
const LEAST = 7
/** A label is a little smaller than its value, and never under the least. */
export const labelSize = (size: number): number => Math.max(6, 0.85 * size)
/**
 * The values' size at which all the items fit the column, up to the HUD's small text; past the least that can be read,
 * how many fit, with a last line for the count of the rest. Undefined where there is no room for any. `wide` is as wide
 * as the widest of them. TP HudPainter.cs DrawUserItems
 */
export function fitItems(items: readonly Item[], width: number, height: number, small: number, measure: Measure): { size: number; shown: number; more: string | undefined; wide: number } | undefined {
  if (!items.length || width < 2 * LEAST || height < ITEM_LINE * LEAST) return undefined
  const lines = (i: Item) => (i.value === undefined ? ITEM_LINE : ITEM_PAIR)
  const widest = (size: number, list: readonly Item[]) => Math.max(0, ...list.flatMap((i) => [measure(labelSize(size), i.label), i.value === undefined ? 0 : measure(size, i.value, true)]))
  // a hair under the height, so that the sum of the lines comes out within it
  let size = Math.min(small, (0.999 * height) / items.reduce((sum, i) => sum + lines(i), 0))
  size = Math.max(LEAST, size * Math.min(1, width / (widest(size, items) || 1)))
  // whole pixels can come out a little wider
  while (size > LEAST && widest(size, items) > width) size = Math.max(LEAST, size - 0.5)
  let used = 0, shown = 0
  for (const item of items) {
    // the last one needs no line for the rest under it
    if (used + lines(item) * size + (shown + 1 < items.length ? ITEM_LINE * size : 0) > height) break
    used += lines(item) * size
    shown++
  }
  const more = shown < items.length ? `+${items.length - shown} MORE` : undefined
  if (more && used + ITEM_LINE * size > height) return undefined
  return { size, shown, more, wide: Math.min(width, Math.max(more ? measure(labelSize(size), more) : 0, widest(size, items.slice(0, shown)))) }
}

/** The heading's marks each 5 degrees within 30 of it, with how far they are from it. */
export const HEADING_RANGE = 30
export function headingMarks(heading: number): { deg: number; off: number }[] {
  const marks = []
  for (let i = Math.ceil((heading - HEADING_RANGE) / 5); i * 5 <= heading + HEADING_RANGE; i++) marks.push({ deg: (((i * 5) % 360) + 360) % 360, off: i * 5 - heading })
  return marks
}
/** Where a bearing is from the heading, held at the tape's ends. */
export function headingOff(bearing: number, heading: number): { off: number; held: number } {
  const off = angleDiff(bearing, heading)
  return { off, held: Math.abs(off) <= HEADING_RANGE ? 0 : Math.sign(off) }
}
