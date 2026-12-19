import { useState } from 'react'
import type { VehicleInfo } from '@tpn/core/api/link.ts'
import { Chip, Dot } from '../components/Pill.tsx'
import { Tag } from '../components/Tag.tsx'
import { cx } from '../components/cx.ts'
import { useT } from '../components/text.ts'
import { JoystickChip } from '../joystick/JoystickChip.tsx'
import { useField, useLinks, useSelectedVehicle, useVehicleList, vehicleName } from '../stores/vehicles.ts'
import { Icon } from '../theme/Icon.tsx'
import { qualityTone } from '../connection/format.ts'
import { useShellActions } from './actions.ts'
import { armOrDisarm, setMode } from './commands.ts'
import { GpsChip } from './Gps.tsx'
import { ModeMenu } from './ModeMenu.tsx'
import { toolbarModes, useConfiguredModes, useModes, usePins } from './modes.ts'
import { mac, useShortcut } from './shortcuts.ts'

/** The same on every screen. The vehicle's part shows while there is one, as in TP. */
export function TopBar({ panelOpen, onTogglePanel }: { panelOpen: boolean; onTogglePanel(): void }) {
  const vehicle = useSelectedVehicle()
  const search = useShellActions((s) => s.search)
  const key = mac ? '⌘K' : 'Ctrl K'
  useShortcut('Ctrl+K', 'Search everything', () => search?.())
  return (
    <header className="top">
      <span className="mark"><Icon name="td-mark" size={18} /></span>
      {vehicle && <VehicleState key={vehicle.key} vehicle={vehicle} />}
      <JoystickChip />
      <span className="grow" />
      <Chip aria-label={`Search everything, ${key}`} data-tip={`Search everything, ${key}`} style={{ padding: '0 9px' }} disabled={!search} onClick={search}><Icon name="search" /></Chip>
      <ConnectionChip vehicle={vehicle} open={panelOpen} onClick={onTogglePanel} />
    </header>
  )
}

/** A text with the room of the longest it can be, so that what is beside it stays where it is when it changes. */
function Steady({ text, of, middle = false }: { text: string; of: readonly string[]; middle?: boolean }) {
  return <span className={cx('steady', middle && 'middle')}><span>{text}</span>{of.map((w) => <i key={w} data-text={w} aria-hidden />)}</span>
}

function VehicleState({ vehicle }: { vehicle: VehicleInfo }) {
  const t = useT()
  const armed = useField('armed', false, vehicle.key)
  const mode = useField('mode', '', vehicle.key)
  const modes = useModes(vehicle)
  const configured = useConfiguredModes(vehicle, modes)
  const pins = usePins()
  const bar = toolbarModes(configured, pins.pinned, modes, pins.pinAll)
  const [list, setList] = useState<Element>()
  const pin = (m: string) => <button key={m} type="button" className={cx('sg', m === mode && 'sel')} aria-pressed={m === mode} onClick={() => void setMode(vehicle.key, m)}>{m}</button>
  return (
    <>
      <Chip className={armed ? 'armed' : 'disarmed'} data-tip={armed ? 'Disarm' : 'Arm'} onClick={() => void armOrDisarm(vehicle.key)}><Steady text={t(armed ? 'Armed' : 'Disarmed')} of={[t('Armed'), t('Disarmed')]} middle /></Chip>
      <Chip className="mode" aria-label={`Flight mode: ${mode || 'unknown'}`} aria-haspopup="dialog" aria-expanded={list !== undefined} onClick={(e) => setList(list ? undefined : e.currentTarget)}><Steady text={mode || '---'} of={modes.map((m) => m.name)} /><Icon name="down" size={14} /></Chip>
      {list && (
        <ModeMenu anchor={list} modes={modes} configured={configured} current={mode} pins={pins} onClose={() => setList(undefined)} onPick={(m) => {
          setList(undefined)
          void setMode(vehicle.key, m)
        }} />
      )}
      {bar.configured.length + bar.own.length > 0 && (
        <div className="pins" role="group" aria-label="Pinned modes">
          {bar.configured.map(pin)}
          {bar.configured.length > 0 && bar.own.length > 0 && <span className="div" />}
          {bar.own.map(pin)}
        </div>
      )}
      <GpsChip vehicle={vehicle.key} />
    </>
  )
}

function ConnectionChip({ vehicle, open, onClick }: { vehicle: VehicleInfo | undefined; open: boolean; onClick(): void }) {
  const vehicles = useVehicleList()
  // counted without the link's own components, which the Connection panel shows with their link
  const aircraft = vehicles.filter((v) => !v.radio)
  const quality = useField('linkqualitygcs', 0, vehicle?.key)
  const lost = useLinks((s) => vehicle !== undefined && s.links[vehicle.linkId]?.state === 'closed')
  return (
    <Chip className="conn" aria-label={vehicle ? `Connection: ${vehicleName(vehicle)}` : 'Connection'} aria-expanded={open} onClick={onClick}>
      <Dot tone={vehicle ? (lost ? 'bad' : 'good') : vehicles.length ? 'caution' : undefined} />
      {vehicle ? <span className="bb">{vehicleName(vehicle)}</span> : <span className="t2">{vehicles.length ? 'Choose a vehicle' : 'Not connected'}</span>}
      {vehicle && aircraft.length > 1 && aircraft.includes(vehicle) && <Tag>{aircraft.indexOf(vehicle) + 1} of {aircraft.length}</Tag>}
      {vehicle && <span className={`n s14 ${qualityTone(quality)}`}>{quality}%</span>}
      <Icon name={open ? 'right' : 'left'} size={14} style={{ color: 'var(--t3)' }} />
    </Chip>
  )
}
