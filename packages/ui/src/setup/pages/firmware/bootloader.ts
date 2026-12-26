/** Updating the bootloader through the firmware that runs. TP ConfigFirmwareManifest.cs UpdateBootloader, ConfigFirmwareDisabled.cs, temp.cs. */
import { MAV_CMD } from '@tgcs/core/mavlink/index.ts'
import { confirm, showError } from '../../../components/index.ts'
import { link } from '../../../stores/index.ts'
import { chooseBoard, portName, type Target } from './boards.tsx'
import { run } from './job.ts'

/** ArduPilot takes the command only with this number (libraries/GCS_MAVLink/GCS_Common.cpp, handle_command_flash_bootloader) */
const MAGIC = 290876

async function sure(board: string): Promise<boolean> {
  return await confirm({ title: 'Bootloader Upgrade', text: `Upgrade the bootloader of ${board}? If it goes wrong the board can be left unusable.`, action: 'Upgrade', danger: true })
    && await confirm({ title: 'Bootloader Upgrade', text: 'Last chance. It takes up to 5 minutes: leave the board powered and connected until it says it is done.', action: 'Upgrade the bootloader', danger: true })
}
async function flash(vehicle: string): Promise<string> {
  const r = await link.call('vehicle.command', { vehicle, command: MAV_CMD.FLASH_BOOTLOADER, params: [0, 0, 0, 0, MAGIC], requireAck: true })
  if (r.outcome !== 'accepted') throw new Error(`Failed to upgrade bootloader: ${r.outcome === 'timeout' ? 'the board did not answer' : r.text}. The vehicle's messages may say more.`)
  return 'Upgraded bootloader'
}

/** The selected vehicle's. */
export async function updateBootloader(vehicle: { key: string; name: string }): Promise<void> {
  if (await sure(vehicle.name)) await run(vehicle.name, 'Bootloader', (_, progress) => {
    progress({ percent: -1, text: 'Upgrading the bootloader. Leave the board powered and connected.' })
    return flash(vehicle.key)
  }, (text) => text)
}
/** That of a board nothing is connected to: it is connected to for as long as it takes. */
export async function updateBootloaderOnUsb(): Promise<void> {
  const board = await chooseBoard()
  if (board === 'none') return showError('Update bootloader', 'Failed to find device on mavlink. Plug the board in, and wait until it has started.')
  if (!board || !(await sure(`${board.name} on ${portName(board.port)}`))) return
  await run(`${board.name} on ${portName(board.port)}`, 'Bootloader', (signal, progress) => onUsb(board, signal, progress), (text) => text)
}
async function onUsb(board: Target, signal: AbortSignal, progress: (p: { percent: number; text: string }) => void): Promise<string> {
  const vehicle = await link.call('link.connect', { transport: { kind: 'serial', path: board.port, baud: 115200 }, getParams: false, readOnly: false }, { signal, onProgress: progress })
    .catch((e: unknown) => { throw signal.aborted ? e : new Error('Failed to find device on mavlink', { cause: e }) })
  try {
    progress({ percent: -1, text: 'Upgrading the bootloader. Leave the board powered and connected.' })
    return await flash(vehicle.key)
  } finally {
    await link.call('link.disconnect', { linkId: vehicle.linkId }).catch(() => undefined)
  }
}
