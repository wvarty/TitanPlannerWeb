import type { CommandResult, VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { confirm, showError, showMessage, toast } from '../../components/index.ts'
import { fastRef, link, readField, useVehicles } from '../../stores/index.ts'
import { actionLabel, altitudeChange, answerText, isGrave, type Action, type Sends } from './actions.ts'
import { sendSystemTime } from './host.ts'

/** Sends a command once, and says what came of it: a refusal in a window, as TP does, and the rest in passing. `why`: what a refusal comes of, where that is known. */
export async function report(title: string, command: () => Promise<CommandResult | void>, why?: () => string | undefined): Promise<boolean> {
  try {
    const r = await command()
    const answer = r ? answerText(r) : { ok: true, text: 'Sent' }
    if (answer.ok) toast({ key: 'fly-action', tone: r?.outcome === 'accepted' ? 'success' : 'info', title, text: answer.text })
    else await showMessage(title, [answer.text, r?.outcome === 'rejected' && why?.()].filter(Boolean).join('\n'))
    return answer.ok
  } catch (e) {
    await showError(title, e)
    return false
  }
}
export const commandLong = (vehicle: string, command: number, params: number[]) => link.call('vehicle.command', { vehicle, command, params, requireAck: true })

function send(vehicle: string, s: Sends): Promise<CommandResult | void> {
  if (s.by === 'long') return commandLong(vehicle, s.command, s.params)
  if (s.by === 'int') return link.call('vehicle.commandInt', { vehicle, command: s.command, frame: MAV_FRAME.GLOBAL, params: [0, 1, 2, 3].map((i) => s.params[i] ?? 0), x: 0, y: 0, z: 0 })
  if (s.by === 'camera') return link.call('vehicle.triggerCamera', { vehicle })
  if (s.by === 'reboot') return link.call('vehicle.reboot', { vehicle, bootloader: false })
  return sendSystemTime(vehicle)
}
/** TP FlightData.BUTactiondo_Click */
export async function doAction(v: VehicleInfo, a: Action): Promise<void> {
  const name = actionLabel(a.id)
  if (a.asks && !(await confirm({ title: 'Action', text: `Are you sure you want to do ${name}?`, action: name, danger: isGrave(a.id) }))) return
  // as it is now, not as it was when the question was asked
  const enabled = readField<{ motor_control?: boolean; seen?: boolean }>('sensors_enabled', v.key)
  const sends = a.sends({ firmware: useVehicles.getState().vehicles[v.key]?.firmware ?? v.firmware, outputsLive: enabled?.seen ? enabled.motor_control === true : undefined })
  if ('refuse' in sends) await showMessage(name, sends.refuse)
  else await report(name, () => send(v.key, sends))
}
/** TP FlightData.modifyandSetAlt_Click. `alt` is in meters above home. */
export async function changeAltitude(v: VehicleInfo, alt: number): Promise<void> {
  const at = fastRef(v.key).current
  const how = altitudeChange({ firmware: v.firmware, mode: readField<string>('mode', v.key) ?? '', lat: at?.lat ?? readField('lat', v.key) ?? 0, lng: at?.lng ?? readField('lng', v.key) ?? 0 })
  if ('refuse' in how) await showMessage('Set Altitude', how.refuse)
  else await report('Set Altitude', () => (how.by === 'alt' ? link.call('vehicle.setAlt', { vehicle: v.key, alt })
    : link.call('vehicle.guided', { vehicle: v.key, lat: how.lat, lng: how.lng, alt, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT })))
}
