// What the Actions tab asks of the link host and of other windows.
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { link } from '../../stores/index.ts'

/** STATUSTEXT to the vehicle, which keeps it in its log. TP MAVLinkInterface.send_text. */
export const sendText = (vehicle: VehicleKey, severity: number, text: string): Promise<void> => link.call('vehicle.sendText', { vehicle, severity, text })
/** SYSTEM_TIME with the computer's clock, in UTC, and time_boot_ms 0. */
export const sendSystemTime = (vehicle: VehicleKey): Promise<void> => link.call('vehicle.sendSystemTime', { vehicle })
/** Takes this many meters off every altitude shown: TP's cs.altoffsethome. */
export const setAltOffset = (vehicle: VehicleKey, offset: number): Promise<void> => link.call('vehicle.setAltOffset', { vehicle, offset })
