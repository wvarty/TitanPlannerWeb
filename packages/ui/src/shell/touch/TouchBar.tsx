import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { Chip, cx, Icon } from '../../components/index.ts'
import { useT } from '../../components/text.ts'
import { JoystickChip } from '../../joystick/JoystickChip.tsx'
import { useLaptop } from '../../connection/laptop.ts'
import { useForm } from '../../stores/form.ts'
import { useField, useLinks, useSelectedVehicle, useVehicleList, vehicleName } from '../../stores/vehicles.ts'
import { useShellActions } from '../actions.ts'
import { GpsChip } from '../Gps.tsx'
import { useTouchState } from './state.ts'

/** The state of the vehicle, on every screen. A press on it opens its modes, with Arm or Disarm under them. */
export function TouchBar() {
  const v = useSelectedVehicle(), several = useVehicleList().length
  const search = useShellActions((s) => s.search)
  const phone = useForm((s) => s.form === 'phone')
  const away = useLaptop((s) => s.status === 'lost')
  const lost = useLinks((s) => v !== undefined && s.links[v.linkId]?.state === 'closed') || away
  const link = () => useTouchState.setState((s) => ({ page: s.page === 'link' ? undefined : 'link' }))
  return (
    <header className={cx('tbar', lost && 'lost')} data-part="topbar">
      {v ? <>
        <State v={v} />
        <JoystickChip />
        {phone && <span className="grow" />}
        <LinkChip v={v} lost={lost} onClick={link} />
        <GpsChip vehicle={v.key} />
        {!phone && <Battery vehicle={v.key} />}
        {!phone && <><span className="grow" /><Chip className="tname" aria-label={`Connection: ${vehicleName(v)}`} onClick={link}><Icon name="radio" size={18} /><span className="el">{vehicleName(v)}</span></Chip></>}
      </> : <>
        <Chip className="tconnect" onClick={link}><Icon name="link" size={18} />{several ? 'Choose a vehicle' : 'Not connected'}</Chip>
        <span className="grow" />
      </>}
      <Chip className="tsearch" aria-label="Search everything" disabled={!search} onClick={search}><Icon name="search" size={20} />{!phone && <span className="t2">Search everything</span>}</Chip>
    </header>
  )
}

function State({ v }: { v: VehicleInfo }) {
  const t = useT()
  const armed = useField('armed', false, v.key), mode = useField('mode', '', v.key)
  return (
    <button type="button" className="tstate" data-armed={armed || undefined} data-part="vehicle-state" aria-haspopup="dialog" aria-label={`${t(armed ? 'Armed' : 'Disarmed')}, flight mode: ${mode || 'unknown'}`} onClick={() => useTouchState.setState({ sheet: 'modes' })}>
      <span>{t(armed ? 'Armed' : 'Disarmed')}</span><span className="el">{mode || '---'}</span>
    </button>
  )
}

const STEPS = [20, 40, 60, 80] as const
function LinkChip({ v, lost, onClick }: { v: VehicleInfo; lost: boolean; onClick(): void }) {
  const quality = useField('linkqualitygcs', 0, v.key)
  const tone = lost || quality < 40 ? 'rd' : quality < 70 ? 'yl' : 'gn'
  return (
    <Chip className="tlink" aria-label={lost ? 'Link closed' : `Link: ${Math.round(quality)}%`} onClick={onClick}>
      <span className={cx('bars', tone)} aria-hidden>{STEPS.map((s) => <i key={s} data-on={(!lost && quality > s - 20) || undefined} />)}</span>
      <span className="n">{lost ? 'Off' : <>{Math.round(quality)}<small>%</small></>}</span>
    </Chip>
  )
}
function Battery({ vehicle }: { vehicle: string }) {
  const left = useField('battery_remaining', 0, vehicle)
  return <span className="chip" role="img" aria-label={`Battery: ${left}%`}><Icon name="batt" size={20} /><span className="n">{left}<small>%</small></span></span>
}
