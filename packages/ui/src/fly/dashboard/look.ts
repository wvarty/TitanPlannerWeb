/** A tile's colors. TP Controls/Dashboard.cs DrawTile and DrawTrend, Controls/Look.cs. */
import { useMemo } from 'react'
import { readableOn, type TileLevel } from '@tpn/core/dashboard/tiles.ts'
import { blend, brightness, hex, readColor, type Rgb } from '@tpn/core/theme/color.ts'
import { useColors } from '../../theme/colors.ts'

export interface Theme { card: Rgb; ink: Rgb; accent: Rgb; caution: Rgb; warning: Rgb }
/** The app's theme, and again when it changes. */
export function useTheme(): Theme {
  const colors = useColors()
  return useMemo(() => {
    const of = (color: string): Rgb => readColor(color) ?? [128, 128, 128]
    return { card: of(colors.card), ink: of(colors.ink), accent: of(colors.accent), caution: of(colors.caution), warning: of(colors.warning) }
  }, [colors])
}
/** Black or white, whichever reads on it. */
const inkOn = (back: Rgb): Rgb => (brightness(back) > 150 ? [20, 20, 20] : [255, 255, 255])

export interface TileLook {
  back: string; ink: string; quiet: string; number: string; unit: string; edge: string; hover: string
  /** the level's */
  alert: string | undefined; alertInk: string
  trend: string; trendFill: string; dot: string
  bar: string; track: string; zero: string
}
/** `color`: the tile's own; `mark`: what a warning of the Warning Manager gives it. */
export function lookOf(t: Theme, { color, mark, level, live }: { color: string; mark: string | undefined; level: TileLevel; live: boolean }): TileLook {
  const marked = mark ? readColor(mark) : undefined, status = level === 'normal' ? undefined : t[level]
  const back = marked ?? (status ? blend(t.card, status, level === 'warning' ? 0.4 : 0.26) : t.card), ink = marked ? inkOn(back) : t.ink
  const own = marked ? undefined : readColor(color), tint = own && readableOn(own, back)
  const off = hex(blend(back, t.ink, 0.38)), quiet = hex(blend(back, ink, 0.8)), fill = status ?? tint ?? t.accent
  return {
    back: hex(back), ink: hex(ink), quiet, number: live ? hex(tint ?? ink) : off, unit: live ? quiet : off,
    edge: hex(status ?? blend(back, ink, 0.12)), hover: hex(status ?? blend(back, ink, 0.3)), alert: status && hex(status), alertInk: hex(inkOn(status ?? back)),
    trend: hex(tint ? blend(back, tint, 0.75) : blend(back, ink, 0.34)), trendFill: hex(tint ? blend(back, tint, 0.14) : blend(back, ink, 0.07)), dot: hex(fill),
    bar: hex(fill), track: hex(blend(back, fill, 0.22)), zero: hex(blend(back, fill, 0.6)),
  }
}
