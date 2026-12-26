import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { confirm, showError, showMessage } from '../components/dialogs.tsx'
import { useShortcut } from '../shell/shortcuts.ts'
import { link } from '../stores/clients.ts'
import { connectLast, leave, useConnects } from '../stores/connect.ts'
import { useLinks, useSelectedVehicle } from '../stores/vehicles.ts'

/** TP's keys for the connection, on every screen. MainV2.cs ShortcutConnect, ShortcutOpenConnection, ShortcutReboot */
export function useConnectKeys(): void {
  const vehicle = useSelectedVehicle()
  useShortcut('F12', 'Connect or disconnect', () => {
    const open = vehicle ?? Object.values(useLinks.getState().links).find((l) => l.state === 'open')
    if (open) return void leave('linkId' in open ? open.linkId : open.id)
    if (!useConnects.getState().list.length) void connectLast()
  })
  useShortcut('Ctrl+T', 'Open the connection without downloading the parameters', () => {
    if (!vehicle && !useConnects.getState().list.length) void connectLast({ getParams: false })
  })
  useShortcut('Ctrl+R', 'Reboot the autopilot', () => void reboot(vehicle))
}
async function reboot(vehicle: VehicleInfo | undefined): Promise<void> {
  if (!vehicle || !(await confirm({ title: 'Reboot', text: 'Are you sure you want to reboot the autopilot?', action: 'Reboot', danger: true }))) return
  try {
    const r = await link.call('vehicle.reboot', { vehicle: vehicle.key, bootloader: false })
    if (r.outcome === 'rejected' || r.outcome === 'timeout') await showMessage('Reboot', `The vehicle did not reboot: ${r.text}`)
  } catch (e) {
    await showError('Reboot', e)
  }
}
