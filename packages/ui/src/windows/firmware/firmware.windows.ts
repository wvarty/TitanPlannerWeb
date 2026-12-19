import { lazy } from '../../components/lazy.ts'
import type { AppWindow } from '../registry.ts'

const group = 'Firmware & Hardware' as const
/** What has no window of its own. */
const none = () => null
/** TP temp.cs and temp.Layout.cs */
export const windows: AppWindow[] = [
  { id: 'bootloader-upgrade', title: 'Bootloader Upgrade', View: none, needsVehicle: true, tool: { group, text: 'Update the bootloader (can brick it)' }, keywords: 'flash bootloader', run: async () => (await import('./tools.ts')).bootloaderUpgrade() },
  { id: 'dfu-mode', title: 'DFU Mode', View: none, needsVehicle: true, tool: { group, text: 'Reboot into DFU mode for USB flashing' }, keywords: 'reboot usb', run: async () => (await import('./tools.ts')).dfuMode() },
  { id: 'apj-tool', title: 'APJ Tool', View: none, tool: { group, text: 'Put default parameters in an .apj file' }, keywords: 'defaults firmware param', run: async () => (await import('./tools.ts')).apjTool() },
  { id: 'download-all-firmware', title: 'Download All Firmware', View: none, tool: { group, text: 'Keep all current firmware in History', press: 'Download' }, keywords: 'offline history', run: async () => (await import('./tools.ts')).downloadAllFirmware() },
  { id: 'decode-device-ids', title: 'Decode Device IDs', View: lazy(() => import('./DeviceIds.tsx')), width: 620, tool: { group, text: 'What a sensor ID such as COMPASS_DEV_ID is' }, keywords: 'devid sensor bus address' },
]
