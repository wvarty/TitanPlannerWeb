/** Tools that ask and do, with no window of their own. TP temp.cs. */
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import { confirm, showError, showMessage } from '../../components/index.ts'
import { updateBootloader } from '../../setup/pages/firmware/bootloader.ts'
import { useJob } from '../../setup/pages/firmware/job.ts'
import { working } from '../../setup/pages/working.ts'
import { desktop, link, services, useVehicles } from '../../stores/index.ts'

const selectedVehicle = () => {
  const { selected, vehicles } = useVehicles.getState()
  return selected === undefined ? undefined : vehicles[selected]
}
const base = (path: string) => path.split(/[\\/]/).at(-1)!

export async function bootloaderUpgrade(): Promise<void> {
  const v = selectedVehicle()
  if (!v) return showError('Bootloader Upgrade', 'Connect to the vehicle first.')
  await updateBootloader({ key: v.key, name: 'the connected vehicle' })
  // the Install Firmware page shows it too, when that is open
  const { job } = useJob.getState()
  if (job?.state === 'done') await showMessage('Bootloader Upgrade', job.result ?? '')
  else if (job?.state === 'failed') await showError('Bootloader Upgrade', job.result)
}
/** TP MAVLinkInterface.doDFUBoot; ArduPilot libraries/GCS_MAVLink/GCS_Common.cpp, handle_preflight_reboot: 42, 24, 71 and 99 start the ROM's bootloader. */
export async function dfuMode(): Promise<void> {
  const v = selectedVehicle()
  if (!v) return showError('DFU Mode', 'Connect to the vehicle first.')
  if (!(await confirm({ title: 'DFU Mode', text: 'Restart the board in DFU mode? Its firmware stops at once, and it stays in DFU mode until it is powered off and on, or new firmware is written over USB.', action: 'Restart in DFU mode', danger: true }))) return
  const r = await link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN, params: [42, 24, 71, 99], requireAck: true })
  if (r.outcome === 'rejected') await showError('DFU Mode', `The vehicle refused: ${r.text}`)
  else await showMessage('DFU Mode', r.outcome === 'accepted' ? 'The board restarts in DFU mode. Write a .hex, .bin or .dfu to it on the Install Firmware page.' : 'The command was sent, and the board went without an answer. If it is in DFU mode, the Install Firmware page finds it.')
}
export async function apjTool(): Promise<void> {
  const firmware = await desktop.call('file.choosePath', { title: 'APJ File', directory: false, filters: [{ name: 'Firmware', extensions: ['apj'] }] })
  const params = firmware && await desktop.call('file.choosePath', { title: 'Param file', directory: false, filters: [{ name: 'Parameters', extensions: ['param', 'parm'] }] })
  if (!params) return
  const { file, unsigned } = await services.call('firmware.setDefaults', { firmware, params })
  await showMessage('APJ Tool', `The new APJ has been saved with the source APJ, as ${base(file)}.${unsigned ? '\n\nThe source was signed, and the new one is not: sign it on the Security page before you install it.' : ''}`)
}
export async function downloadAllFirmware(): Promise<void> {
  const r = await working('Download All Firmware', (o) => services.call('firmware.history', {}, o))
  if (!r) return
  const text = `${r.files} files are in ${r.folder}.`
  if (r.failed.length === 0) await showMessage('Download All Firmware', text)
  else await showMessage('Download All Firmware', `${text}\n\n${r.failed.length} couldn't be downloaded:\n${r.failed.slice(0, 10).join('\n')}${r.failed.length > 10 ? '\n...' : ''}`)
}
