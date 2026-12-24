import { memo, useMemo, type CSSProperties } from 'react'
import { barPart, levelOf, type DashboardTile } from '@tpn/core/dashboard/tiles.ts'
import { NONE, type PlannerUnits } from '@tpn/core/dashboard/units.ts'
import { baseOf, decimalsIn, fieldOf, isMeasure, symbolIn, unitFor, valueOf, valueText } from '@tpn/core/dashboard/values.ts'
import { cx } from '../../components/index.ts'
import { useField, useSelectedKey } from '../../stores/index.ts'
import { useWarningColor } from '../../windows/warnings/follow.ts'
import { FOOT, SIDE, TOP, fitNumber, unitGap, unitPx, widthOf, type Sizes } from './arrange.ts'
import { lookOf, type Theme } from './look.ts'
import { Trend } from './Trend.tsx'
import { leastSpan } from './trend-line.ts'

const BAR = 4
interface Props {
  at: number; tile: DashboardTile; left: number; top: number; width: number; height: number; sizes: Sizes; theme: Theme; planner: PlannerUnits
  customNames: ReadonlyMap<string, string>; live: boolean; locked: boolean; lifted: boolean
}
/**
 * A tile: its label, its number as large as the tile has room for with its unit after it, and behind and under them the last minute's
 * trend and a bar. Past a level it has the level's color and a triangle. TP Dashboard.cs DrawTile.
 */
export const Tile = memo(function Tile({ at, tile, left, top, width, height, sizes, theme, planner, customNames, live, locked, lifted }: Props) {
  const value = valueOf(tile.value), field = value && fieldOf(value.name, customNames)
  const raw = useField<unknown>(field ?? '', 0), vehicle = useSelectedKey()
  const mark = useWarningColor(field)
  const unit = value && unitFor(value, tile.unit, planner), measure = value !== undefined && isMeasure(value)
  const reading = value && field !== undefined ? baseOf(value, raw, planner) : NaN
  const text = !value || field === undefined ? NONE : value.text ? (typeof raw === 'string' && raw) || NONE : valueText(value, reading, unit, tile.decimals >= 0 ? tile.decimals : decimalsIn(value, unit))
  const symbol = value ? symbolIn(value, unit) : '', label = tile.label || (value?.label ?? tile.value)
  const level = live && measure ? levelOf(tile, reading) : 'normal', marked = live ? mark : undefined
  const look = useMemo(() => lookOf(theme, { color: tile.color, mark: marked, level, live }), [theme, tile.color, marked, level, live])

  const bar = tile.bar && measure ? barPart(tile, reading) : -1, foot = FOOT + (bar >= 0 ? BAR : 0)
  // from zero where its ends are either side of it, as for a climb rate
  const zero = Math.min(tile.barFrom, tile.barTo) < 0 && Math.max(tile.barFrom, tile.barTo) > 0 ? barPart(tile, 0) : 0
  const room = { width: width - SIDE * 2, height: height - TOP - sizes.line - foot }
  const px = fitNumber(text, symbol, sizes.number, room.width, widthOf)
  const cut = !sizes.labeled || widthOf(label, 'label', sizes.label) > room.width - (look.alert ? sizes.line : 0)
  const tip = value && value.label !== label ? `${label} (${value.label})` : cut ? label : undefined
  const trendTop = TOP + sizes.line + Math.floor(room.height / 3)
  const style = {
    ...(!lifted && { translate: `${left}px ${top}px` }), width, height, color: look.ink, background: look.back, '--edge': lifted ? 'var(--cy)' : look.edge, '--hover': locked ? look.edge : look.hover,
  } as CSSProperties
  const alert = look.alert && (
    <svg className="alert" viewBox="0 0 14 14" width={sizes.labeled ? sizes.line - 2 : 14} aria-hidden><path d="M7 0 14 14H0z" fill={look.alert} /><path d="M7 5.4V9.2M7 11.5v.1" stroke={look.alertInk} strokeWidth={1.75} strokeLinecap="round" /></svg>
  )
  return (
    <div
      className={cx('tile', !live && 'dim', marked && 'warned', level !== 'normal' && level, lifted && 'lifted')} style={style} data-at={at} data-tip={tip} role="group" tabIndex={0}
      aria-label={`${label} ${text}${symbol && ` ${symbol}`}${level === 'normal' ? '' : `, ${level}`}`}
    >
      {tile.trend && measure && width > 10 && (
        <div className="behind" style={{ top: trendTop, bottom: foot }}>
          <Trend value={reading} of={`${vehicle ?? ''}|${tile.value}`} least={leastSpan(decimalsIn(value, unit), unit?.perBase)} live={live} width={width - 2} height={height - trendTop - foot} look={look} />
        </div>
      )}
      {sizes.labeled ? <div className="what" style={{ height: sizes.line, fontSize: sizes.label, color: look.quiet }}><span className="el">{label}</span>{alert}</div> : alert}
      <div className="value" style={{ top: TOP + sizes.line, bottom: foot, fontSize: px, color: look.number }}>
        <span className="num">{symbol === '°' ? text + symbol : text}{symbol && symbol !== '°' && <span className="unit" style={{ fontSize: unitPx(px), color: look.unit, marginLeft: unitGap(px) }}>{symbol}</span>}</span>
      </div>
      {bar >= 0 && (
        <div className="bar" style={{ background: look.track }}>
          {zero > 0 && <i className="zero" style={{ left: `${zero * 100}%`, background: look.zero }} />}
          {Math.abs(bar - zero) * room.width >= 1 && <i style={{ left: `${Math.min(bar, zero) * 100}%`, width: `${Math.abs(bar - zero) * 100}%`, background: look.bar }} />}
        </div>
      )}
    </div>
  )
})
