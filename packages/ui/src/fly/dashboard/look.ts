/** A tile's colors. TP Controls/Dashboard.cs DrawTile and DrawTrend, Controls/Look.cs. */
import { useMemo } from 'react'
import { readableOn, type TileLevel } from '@tpn/core/dashboard/tiles.ts'
import { blend, brightness, hex, readColor, type Rgb } from '@tpn/core/theme/color.ts'
import { amount, rgbOf, token, useTokens } from '../../theme/tokens.ts'

export interface Theme {
  card: Rgb; ink: Rgb; accent: Rgb; caution: Rgb; warning: Rgb
  /** a color, or "auto" for one worked out from the ground and the text */
  label: string; unit: string
  /** how far toward the text's color the edge goes, and it under the pointer, and the trend's line: 0 to 1. `area`: how much of the ground under the line there is */
  edge: number; hover: number; trend: number; tinted: number; area: number; dot: boolean
  /** how much of its colors a tile keeps while nothing is connected, 0 to 1; 0 is plain gray */
  offline: number
  /** the least a number of its own color stands out from the tile, as WCAG has it */
  contrast: number
  /** whether a tile's own color is used: 0 has all of them in the text's */
  tint: number
  /** the color of a number about the waypoint being flown to, or "auto" for as any other */
  target: string
}
/** The app's theme, and again when it changes. */
export function useTheme(): Theme {
  const all = useTokens((s) => s.all)
  return useMemo(() => ({
    card: rgbOf('surface.card'), ink: rgbOf('text.primary'), accent: rgbOf('accent.bar'), caution: rgbOf('status.cautionFill'), warning: rgbOf('status.warning'),
    label: token('dashboard.label'), unit: token('dashboard.unit'), edge: amount('dashboard.edge'), hover: amount('dashboard.edgeHover'),
    trend: amount('dashboard.trend'), tinted: amount('dashboard.trendTinted'), area: amount('dashboard.trendArea'), dot: amount('dashboard.trendDot') > 0, offline: amount('dashboard.offline'), contrast: amount('dashboard.contrast'),
    tint: amount('dashboard.tint'), target: token('dashboard.target'),
  }), [all])
}
/** Black or white, whichever reads on it. */
const inkOn = (back: Rgb): Rgb => (brightness(back) > 150 ? [20, 20, 20] : [255, 255, 255])

export interface TileLook {
  back: string; ink: string; quiet: string; number: string; unit: string; edge: string; hover: string
  /** the level's */
  alert: string | undefined; alertInk: string
  trend: string; trendFill: string; dot: string | undefined
  bar: string; track: string; zero: string
}
/** `color`: the tile's own; `mark`: what a warning of the Warning Manager gives it. */
export function lookOf(t: Theme, { color, mark, level, live, only = false, targeted = false }: { color: string; mark: string | undefined; level: TileLevel; live: boolean; /** the level is the number's color alone */ only?: boolean; /** what it shows is about the waypoint being flown to */ targeted?: boolean }): TileLook {
  const marked = mark ? readColor(mark) : undefined, past = level === 'normal' ? undefined : t[level], status = only ? undefined : past
  const back = marked ?? (status ? blend(t.card, status, level === 'warning' ? 0.4 : 0.26) : t.card), ink = marked ? inkOn(back) : t.ink
  const own = marked ? undefined : only && past ? past : t.tint > 0 ? readColor(color) : undefined, tint = own && readableOn(own, back, t.contrast)
  const off = hex(blend(back, t.ink, 0.38)), quiet = hex(blend(back, ink, 0.8)), fill = status ?? tint ?? t.accent
  // TP before its Dashboard.cs drew all of a tile at half strength while nothing was connected
  const faint = (c: string) => (live || !t.offline ? c : hex(blend(back, readColor(c) ?? ink, t.offline)))
  const label = t.label === 'auto' || marked ? quiet : t.label, unit = t.unit === 'auto' || marked ? quiet : t.unit
  const aim = targeted && t.target !== 'auto' && !marked && !past ? readColor(t.target) : undefined
  return {
    // a warning's own ground takes black or white, and nothing of the theme
    back: hex(back), ink: hex(ink), quiet: faint(label), number: live || t.offline ? faint(hex(aim ?? tint ?? ink)) : off, unit: live || t.offline ? faint(unit) : off,
    edge: hex(status ?? blend(back, ink, t.edge)), hover: hex(status ?? blend(back, ink, t.hover)), alert: status && hex(status), alertInk: hex(inkOn(status ?? back)),
    trend: faint(hex(tint ? blend(back, tint, t.tinted) : blend(back, ink, t.trend))), trendFill: hex(tint ? blend(back, tint, 0.14 * t.area) : blend(back, ink, 0.07 * t.area)), dot: t.dot ? hex(fill) : undefined,
    bar: faint(hex(fill)), track: hex(blend(back, fill, 0.22)), zero: hex(blend(back, fill, 0.6)),
  }
}
