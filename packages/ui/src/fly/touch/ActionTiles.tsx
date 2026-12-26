import { useState, type ReactNode } from 'react'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { cx, Dialog, Icon, type IconName } from '../../components/index.ts'
import { clearTrack } from '../../map/index.ts'
import { useField, useItems, useUnits } from '../../stores/index.ts'
import { showWindow } from '../../windows/WindowHost.tsx'
import type { shownFor } from '../actions/actions.ts'
import { Changes, Flight, Mission, More } from '../actions/cards.tsx'
import { Aux, Relays, Servos } from '../actions/outputs.tsx'

type Tile = 'flight' | 'changes' | 'mission' | 'more' | 'servos' | 'relays' | 'aux'
/** The Actions tab on touch: a tile only opens, and what it opens sends. Everything the desktop's cards have is in one of them. */
export function ActionTiles({ v, to, shown }: { v: VehicleInfo | undefined; to: VehicleInfo | undefined; shown: ReturnType<typeof shownFor> }) {
  const [open, setOpen] = useState<Tile>()
  const units = useUnits(), alt = useField('alt', 0), speed = useField('groundspeed', 0), wp = useField('wpno', 0), mode = useField('mode', ''), items = useItems(0).length
  const live = v !== undefined
  const tile = (icon: IconName, name: string, about: string, go: () => void, needs = true) => (
    <button key={name} type="button" className={cx('tcard', 'tact')} disabled={needs && !to} onClick={go}><Icon name={icon} size={22} /><span className="col"><span className="b">{name}</span>{about && <span className="t2 el">{about}</span>}</span></button>
  )
  const card = (icon: IconName, id: Tile, name: string, about = '') => tile(icon, name, about, () => setOpen(id))
  const sheets: Record<Tile, [string, () => ReactNode]> = {
    flight: ['Mode and Arming', () => <Flight v={to} />],
    changes: ['Speed and Altitude', () => <Changes v={to} circles={shown.circles} />],
    mission: ['Mission', () => <Mission v={to} lands={shown.lands} />],
    more: ['Do Action', () => <More v={to} mount={shown.mount} />],
    servos: ['Servos', () => <Servos v={to} />],
    relays: ['Relays', () => <Relays v={to} relays={shown.relays} />],
    aux: ['Aux Functions', () => <Aux v={to} />],
  }
  const sheet = open && sheets[open]
  return (
    <div className="tacts">
      {card('up', 'changes', 'Speed and Altitude', live ? `${(speed * units.speed.multiplier).toFixed(1)} ${units.speed.name}, ${(alt * units.alt.multiplier).toFixed(1)} ${units.alt.name}` : '')}
      {card('tgt', 'mission', 'Mission', live && items > 1 ? `Now flying to ${wp}` : 'Set waypoint, restart, resume')}
      {card('fly', 'flight', 'Mode and Arming', live ? mode : '')}
      {card('bolt', 'more', 'Do Action', shown.mount ? 'Gimbal, message, reboot' : 'Message, reboot')}
      {card('config', 'servos', 'Servos')}
      {card('plug', 'relays', 'Relays')}
      {card('tools', 'aux', 'Aux Functions')}
      {tile('chart', 'Raw Sensors', '', () => showWindow('rawsensors'))}
      {tile('compass', 'Joystick', '', () => showWindow('joystick'), false)}
      {tile('x', 'Clear Track', 'From the map only', clearTrack, false)}
      {sheet && <Dialog title={sheet[0]} onClose={() => setOpen(undefined)}><div className="actions tact-sheet" key={v?.key}>{sheet[1]()}</div></Dialog>}
    </div>
  )
}
