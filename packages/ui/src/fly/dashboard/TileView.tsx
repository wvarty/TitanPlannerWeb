import { memo, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { formatG } from '@tpn/core/mission/dotnet.ts'
import type { DisplayUnits } from '@tpn/core/util/units.ts'
import { cx, MenuButton } from '../../components/index.ts'
import { useField, useSelectedKey } from '../../stores/index.ts'
import { Icon } from '../../theme/Icon.tsx'
import { fromHtml, LEVELS, onLight, toHex } from './color.ts'
import { tileText } from './format.ts'
import { Gauge } from './Gauge.tsx'
import { decimalsOf } from './trend-line.ts'
import { Trend } from './Trend.tsx'
import { isMenuKey, openMenu } from './menu-key.ts'
import { caption, fieldOf, gaugeOf, isPlain, levelOf, type Tile } from './layout.ts'
import { tileUnit, unitChoices } from './units.ts'
import { isPale, useWarningColor } from '../../windows/warnings/follow.ts'

/** What a press, a key or a drag on the tile at a place does. The same object on every render, so a tile renders only for its own value. */
export interface TileActions {
  edit(at: number): void
  setUnit(at: number, unit: string): void
  menu(e: MouseEvent, at: number): void
  drop(from: number, to: number): void
}
let pen: CanvasRenderingContext2D | null | undefined
/** How wide a text is, in ems: the caption is made as small as it has to be, and no smaller. */
function ems(text: string, weight = 500): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return text.length * 0.6
  pen.font = `${weight} 100px ${getComputedStyle(document.body).fontFamily}`
  return pen.measureText(text).width / 100
}

const onFont = (changed: () => void) => {
  document.fonts.addEventListener('loadingdone', changed)
  return () => document.fonts.removeEventListener('loadingdone', changed)
}
const hasFont = () => document.fonts.check(`500 12px ${getComputedStyle(document.body).fontFamily}`)

const DRAG = 'application/x-tpn-tile'

interface Props { at: number; units: DisplayUnits; customNames: ReadonlyMap<string, string>; live: boolean; locked: boolean; actions: TileActions }

/** What every place in the grid does, a value in it or not. */
function usePlace({ at, locked, actions }: Props) {
  const [over, setOver] = useState(false)
  const ours = (e: DragEvent) => !locked && e.dataTransfer.types.includes(DRAG)
  return {
    over,
    place: {
      tabIndex: 0,
      onContextMenu: (e: MouseEvent) => actions.menu(e, at),
      onDoubleClick: (e: MouseEvent) => {
        // the events of the unit's menu come up through here as well
        const on = e.target as Element
        if (!locked && e.currentTarget.contains(on) && !on.closest('button')) actions.edit(at)
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (e.target !== e.currentTarget) return
        if (isMenuKey(e)) {
          e.preventDefault()
          openMenu(e.currentTarget)
        } else if (e.key === 'Enter' && !locked) {
          e.preventDefault()
          actions.edit(at)
        }
      },
      draggable: !locked,
      onDragStart: (e: DragEvent) => {
        e.dataTransfer.setData(DRAG, String(at))
        e.dataTransfer.effectAllowed = 'move'
      },
      onDragOver: (e: DragEvent) => {
        if (!ours(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false)
        if (!ours(e)) return
        e.preventDefault()
        actions.drop(Number(e.dataTransfer.getData(DRAG)), at)
      },
    },
  }
}

export const EmptyTile = memo(function EmptyTile(props: Props) {
  const { over, place } = usePlace(props)
  return (
    <div {...place} className={cx('tile none', over && 'over')} role="group" aria-label="Nothing chosen">
      {!props.locked && <button type="button" className="t3 s12" onClick={() => props.actions.edit(props.at)}>Choose a Value</button>}
    </div>
  )
})

export const TileView = memo(function TileView({ tile, ...props }: Props & { tile: Tile }) {
  const { at, units, customNames, live, locked, actions } = props
  const { over, place } = usePlace(props)
  const field = fieldOf(tile.source, customNames)
  const raw = useField<unknown>(field ?? '', 0)
  const vehicle = useSelectedKey()
  // a warning's color for the reading
  const warned = useWarningColor(field)
  const { text: name, own } = caption(tile, customNames)
  const plain = isPlain(tile)
  const unit = tileUnit(field ?? '', plain ? tile.unit : '', units)
  const choices = plain && field ? unitChoices(field) : []

  // a flag is 1 or 0, as TP binds it
  const value = Number(raw ?? 0) * unit.multiplier + (unit.offset ?? 0)
  const shown = value * tile.scale + tile.offset
  const text = tileText(shown, tile.unit && unit.swap?.[0] === tile.format ? unit.swap[1] : tile.format)

  // the size follows the longest text so far, so it does not change back and forth between 99.9 and 100.0
  const what = `${tile.source}|${tile.format}|${unit.name}|${tile.gauge}`
  const [longest, setLongest] = useState({ what, length: 4 })
  const length = Math.max(longest.what === what ? longest.length : 4, text.length)
  if (longest.what !== what || longest.length !== length) setLongest({ what, length })

  const hex = tile.colorCoded ? LEVELS[levelOf(tile, shown)] : toHex(fromHtml(tile.color)) ?? '#ffffff'
  const gauge = tile.gauge ? gaugeOf(tile, shown) : undefined
  const suffix = own || !unit.name ? '' : `(${unit.name})`
  // until the app's font is there, the texts are measured in another one
  useSyncExternalStore(onFont, hasFont)
  const pick = choices.length > 0 && !locked
  const wide = ems(name) + (pick ? ems(unit.name, 600) * 0.92 : ems(suffix))
  const said = [name, own && !choices.length ? '' : unit.name].filter(Boolean).join(' ')
  const style = { '--dark': hex, '--light': onLight(hex), '--len': length, '--ems': Math.max(1, wide).toFixed(2), '--beside': pick ? '17px' : suffix ? '4px' : '1px', '--warned': warned } as CSSProperties
  return (
    <div {...place} className={cx('tile', over && 'over', !live && 'dim', warned && 'warned', isPale(warned) && 'pale')} style={style} role="group" aria-label={said}>
      <div className="what">
        <span className="el" data-tip={said}>{name}</span>
        {pick ? (
          <MenuButton
            className="unit" label={`Unit of ${name}`}
            entries={() => {
              const standard = tileUnit(field!, '', units).name
              return choices.map((c) => ({
                label: c.name, end: c.name === unit.name ? <Icon name="check" size={14} /> : undefined,
                // the settings' own unit again: the tile follows them from here on
                onSelect: () => actions.setUnit(at, c.name === standard ? '' : c.name),
              }))
            }}
          >
            {unit.name}<Icon name="down" size={11} />
          </MenuButton>
        ) : suffix && <span className="nw">{suffix}</span>}
      </div>
      {tile.trend && <Trend value={shown} of={`${vehicle ?? ''} ${what}`} decimals={decimalsOf(tile.format)} live={live} />}
      <div className="value" data-tip={said}>
        {gauge
          ? <Gauge text={text} share={gauge.share} widest={length} blink={live && gauge.out} min={formatG(tile.gaugeMin, 6)} max={formatG(tile.gaugeMax, 6)} />
          : <span className="num">{text}</span>}
      </div>
    </div>
  )
})
